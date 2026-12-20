// The phone app's state: one store, plain data in, plain data out, so the
// screens are functions of it and the logic is testable without a phone.
import { getDeviceName } from "react-native-device-info";
import { ALLOW_LOCAL_WS } from "../config";
import { fromBase64, toBase64 } from "../link/bytes";
import { LinkClient, type Answer, type ClientConfig, type ClientEvents, type ConnState } from "../link/client";
import {
  forgetPairing,
  loadPairing,
  savePairing,
  staticKeyOf,
  type Level,
  type PairingRecord,
} from "../link/keystore";
import { DemoComputer, DEMO_NAME } from "../demo/computer";
import { cleanName, pair } from "../link/pairing";
import type { Ev, Hello, PendingQuestion, Request, Res, SessionPhase, Status } from "../link/protocol";
import { parseQr, relayUrl, type QrError, type QrLink } from "../link/qrlink";
import { LinkError } from "../link/room";
import { randomSecret, rawStaticKey, type StaticKey } from "../noise/noise";
import { answerMessage, approvalKey, ApprovalKeyError, type ApprovalKey } from "../native/approvalKey";

/** "lost": it ended, or may have, while nobody could tell this phone how. */
export type TaskStatus = "working" | "waiting" | "done" | "stopped" | "failed" | "lost";

export interface Step {
  n: number;
  text: string;
  done: boolean;
}

export interface Task {
  id: string;
  text: string;
  at: number;
  /** "ask" sends words and has no steps; "do" uses the screen; "computer" is a screen job this phone didn't start. */
  mode: "ask" | "do" | "computer";
  status: TaskStatus;
  steps: Step[];
  result?: string;
  /** When it ended. */
  endedAt?: number;
  /** The question this job waits for. */
  question?: string;
  /** Ended and put away: no longer on Home, still in Earlier. */
  away?: boolean;
}

/** Something that changed on the computer, as its own list has it. */
export interface Change {
  at: number;
  text: string;
  /** The phone that asked, or null for the person at the computer. */
  by: string | null;
}

export interface Question {
  id: string;
  summary: string;
  details: string[];
  approveLabel: string;
  where: "device" | "cloud" | null;
  /** Local time, in ms, when it stops being open. */
  deadline: number;
  busy?: "approve" | "decline";
  error?: string;
  /** The approval key can never sign again: the only way on is to pair again. */
  pairAgain?: boolean;
  /** Only the computer itself takes a yes to this one. A no is fine from here. */
  onComputer?: boolean;
}

export type Shot =
  | { status: "none" }
  | { status: "loading"; url?: string; at?: number }
  | { status: "ready"; url: string; at: number; width: number; height: number }
  | { status: "error"; message: string; url?: string; at?: number };

export type Boot =
  | { name: "loading" }
  | { name: "welcome"; problem?: QrError | "unpaired" }
  | { name: "invite"; replaces?: string }
  | { name: "pairing"; stage: "connecting" | "code"; code?: string; computer?: string }
  | { name: "pair-failed"; reason: string; again: boolean }
  | { name: "main" }
  | { name: "demo" };

export interface AppState {
  boot: Boot;
  conn: ConnState;
  online: boolean;
  computerName: string;
  level: Level;
  protocol: number;
  tasks: Task[];
  questions: Question[];
  shot: Shot;
  /** What changed on the computer, newest first. */
  earlier: Change[];
  /** When this phone was paired, and the name it gave. Null in the demo. */
  paired: { at: number; as?: string } | null;
  phoneName: string;
  pushEnabled: boolean;
  demo: boolean;
}

/** How long to wait for the fingerprint or face prompt before giving up. */
const SIGN_MS = 120_000;

type Signed = Awaited<ReturnType<ApprovalKey["sign"]>>;

/** The prompt can hang forever if Android destroys the activity under it. */
function signWithin(p: Promise<Signed>, ms: number): Promise<Signed> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Signed>((res) => {
    timer = setTimeout(() => res({ ok: false, error: "unavailable" }), ms);
  });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

/** What the app needs from a connection; LinkClient is one, and demo mode can stand in. */
export interface Connection {
  start(): void;
  stop(): void;
  /** Try now; `awayMs` is how long the app was in the background. */
  nudge(awayMs?: number): void;
  request(req: Request): Promise<Answer>;
  state: ConnState;
}

export interface Deps {
  load: () => Promise<PairingRecord | null>;
  save: (r: PairingRecord) => Promise<void>;
  forget: () => Promise<void>;
  WS?: typeof WebSocket;
  now: () => number;
  online: () => boolean;
  deviceName: () => Promise<string>;
  /** Makes the connection; demo mode can stand in. Defaults to a LinkClient. */
  connection?: (cfg: ClientConfig, ev: ClientEvents) => Connection;
  approvalKey: ApprovalKey;
  /** Test seams for the connection's timings. */
  clientTimings?: { replyMs?: number; backoff?: number[]; unreachableAfter?: number };
}

export function rnDeps(): Deps {
  return {
    load: loadPairing,
    save: savePairing,
    forget: forgetPairing,
    now: () => Date.now(),
    online: () => true,
    deviceName: () => getDeviceName(),
    approvalKey,
  };
}

const QUESTION_LIFE_MS = 10 * 60_000;
/** The computer's own line on a question that only it takes a yes to. */
const APPROVE_ON_COMPUTER = "Approve this on your computer.";
const RAN_OUT = "That request ran out of time, so nothing was changed. Please ask again.";
/** Back after this long, Home starts at rest. */
const REST_AFTER_MS = 5 * 60_000;
/** The computer takes 20 requests a minute; pictures may use half, so Stop always gets through. */
const PICTURE_EVERY_MS = 6_000;
/** A picture this fresh is fine when the connection comes back. */
const PICTURE_FRESH_MS = 60_000;
/** How long the computer gets to send its open questions again. */
const RESEND_MS = 3_000;
/** Plutos from before this protocol never says whether something is using the screen. */
const SAYS_SESSION = 6;
/** With those, a job with no word for this long after reconnecting is lost. */
const QUIET_MS = 60_000;

export const going = (t: Task) => t.status === "working" || t.status === "waiting";

function initial(deps: Deps): AppState {
  return {
    boot: { name: "loading" },
    conn: "connecting",
    online: deps.online(),
    computerName: "",
    level: "view_and_approve",
    protocol: 1,
    tasks: [],
    questions: [],
    shot: { status: "none" },
    earlier: [],
    paired: null,
    phoneName: "My phone",
    pushEnabled: false,
    demo: false,
  };
}

export class App {
  private state: AppState;
  private listeners = new Set<() => void>();
  private client: Connection | null = null;
  private rec: PairingRecord | null = null;
  private invite: QrLink | null = null;
  private abort: AbortController | null = null;
  /** True once a new approval key has replaced the old one while a computer was already paired. */
  private oldKeyReplaced = false;
  /** True once the computer has accepted this phone: too late to cancel. */
  private pairDone = false;
  private seq = 0;
  private lastShotAt = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** When the app went to the background, or null while it is in front. */
  private awayAt: number | null = null;
  /** The person said the codes differ: whatever the computer says now, nothing is paired. */
  private differ = false;
  /** The pairing that runs now, or the last one: done when nothing of it is left to happen. */
  private settled: Promise<void> = Promise.resolve();
  /** The picture is open: each step takes a new one. */
  private watching = false;
  /** Runs while a screen job may have ended without this phone hearing it. */
  private doubt: ReturnType<typeof setTimeout> | null = null;
  /** Questions the computer hasn't sent again yet since the connection came back. */
  private unsure = new Set<string>();
  private unsureTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(readonly deps: Deps) {
    this.state = initial(deps);
  }

  // ------------------------------------------------------------- the store

  get = (): AppState => this.state;

  subscribe = (f: () => void): (() => void) => {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  };

  private set(patch: Partial<AppState>) {
    this.state = { ...this.state, ...patch };
    for (const f of this.listeners) f();
  }

  // -------------------------------------------------------------- starting

  async init() {
    let rec: PairingRecord | null = null;
    try {
      rec = await this.deps.load();
    } catch {
      rec = null;
    }
    this.rec = rec;
    try {
      const name = (await this.deps.deviceName()).trim();
      if (name) this.set({ phoneName: cleanName(name) });
    } catch {
      // keep the default name
    }
    if (rec) {
      this.connect(rec);
    } else {
      this.set({ boot: { name: "welcome" } });
    }
  }

  /** The person scanned a pairing QR (or pasted its link): the whole text, URL and all. */
  useScannedLink(text: string) {
    const q = parseQr(text.trim(), { allowLocalWs: ALLOW_LOCAL_WS });
    if (q.ok) {
      this.invite = q.link;
      this.set({ boot: { name: "invite", replaces: this.rec?.computerName } });
    } else {
      this.set({ boot: { name: "welcome", problem: q.error === "none" ? "unreadable" : q.error } });
    }
  }

  setPhoneName(name: string) {
    this.set({ phoneName: name });
  }

  private connect(rec: PairingRecord) {
    this.client?.stop();
    this.rec = rec;
    const computerKey = fromBase64(rec.computerKey);
    let key: StaticKey | null = null;
    try {
      key = staticKeyOf(rec);
    } catch {
      key = null;
    }
    const roomOk = /^[0-9a-f]{32}$/i.test(rec.room);
    const relayOk = relayUrl(rec.relay, { allowLocalWs: ALLOW_LOCAL_WS }) !== null;
    if (!computerKey || computerKey.length !== 32 || !key || !roomOk || !relayOk) {
      // A damaged record can't connect: forget it so the next launch doesn't repeat this.
      this.rec = null;
      this.deps.forget().catch(() => {});
      this.set({ boot: { name: "welcome" } });
      return;
    }
    const make = this.deps.connection ?? ((cfg: ClientConfig, ev: ClientEvents): Connection => new LinkClient(cfg, ev));
    const client: Connection = make(
      {
        relay: rec.relay,
        room: rec.room,
        computerKey,
        key,
        WS: this.deps.WS,
        ...this.deps.clientTimings,
      },
      {
        onState: (s) => {
          if (client !== this.client) return;
          this.set({ conn: s });
          if (s === "removed") this.set({ questions: [] });
        },
        onHello: (h) => client === this.client && this.onHello(h),
        onEvent: (e) => client === this.client && this.onEvent(e),
        onStatus: (s) => client === this.client && this.onStatus(s),
      },
    );
    this.client = client;
    this.set({
      boot: this.invite && this.state.boot.name === "invite" ? this.state.boot : { name: "main" },
      conn: "connecting",
      computerName: rec.computerName,
      level: rec.level,
      paired: { at: rec.pairedAt, as: rec.phoneName },
    });
    client.start();
    this.startTicks();
  }

  /** The app went to the background. */
  sleep() {
    if (this.awayAt === null) this.awayAt = this.deps.now();
  }

  /** The page came to the front or the network came back. */
  wake() {
    const left = this.awayAt;
    const away = left === null ? 0 : this.deps.now() - left;
    this.awayAt = null;
    // What ended before the person left, they have seen. What ended meanwhile, they haven't.
    const seen = (t: Task) => left !== null && away >= REST_AFTER_MS && !going(t) && (t.endedAt ?? 0) <= left;
    this.set({ online: this.deps.online(), tasks: this.state.tasks.map((t) => (seen(t) ? { ...t, away: true } : t)) });
    this.client?.nudge(away);
  }

  setOnline(online: boolean) {
    this.set({ online });
    if (online) this.client?.nudge();
  }

  private startTicks() {
    if (this.timer) return;
    this.timer = setInterval(() => this.prune(), 1000);
  }

  private prune() {
    const now = this.deps.now();
    for (const q of this.state.questions.filter((x) => x.deadline <= now)) this.closeQuestion(q.id, "expired");
  }

  dispose() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.calm();
    this.abort?.abort();
    this.client?.stop();
  }

  // --------------------------------------------------------------- pairing

  startPairing(): Promise<void> {
    this.settled = this.runPairing();
    return this.settled;
  }

  private async runPairing() {
    const qr = this.invite;
    if (!qr) return;
    const name = cleanName(this.state.phoneName);
    this.set({ phoneName: name, boot: { name: "pairing", stage: "connecting" } });
    this.abort = new AbortController();
    try {
      const secret = randomSecret();
      const linkKey = toBase64(secret);
      // The hardware key comes first: the computer needs its public half at pairing.
      // Making the key deletes any old one first, even if making it then fails,
      // so from here the old pairing can't answer any more.
      this.oldKeyReplaced = this.rec !== null;
      const approvalPublic = await this.deps.approvalKey.create();
      if (this.abort.signal.aborted) {
        // Cancelled while the key was being made.
        if (this.oldKeyReplaced) await this.dropOldPairing();
        else await this.deps.approvalKey.remove().catch(() => {});
        return;
      }
      const paired = await pair(
        qr,
        name,
        rawStaticKey(secret),
        approvalPublic,
        { onCode: (code, computer) => this.set({ boot: { name: "pairing", stage: "code", code, computer } }), signal: this.abort.signal },
        { WS: this.deps.WS },
      );
      this.pairDone = true;
      const rec: PairingRecord = {
        version: 2,
        linkKey,
        approvalKey: approvalPublic,
        computerKey: toBase64(qr.computerKey),
        room: paired.room,
        relay: qr.relay,
        computerName: paired.name || "Your computer",
        level: paired.level,
        pairedAt: this.deps.now(),
        phoneName: name,
      };
      if (!/^[0-9a-f]{32}$/.test(paired.room)) throw new LinkError("protocol", "The computer sent a room this phone can't use.");
      await this.deps.save(rec);
      if (this.differ) {
        await this.forget();
        return;
      }
      this.invite = null;
      this.tasksReset();
      this.connect(rec);
      this.set({ boot: { name: "main" } });
    } catch (e) {
      const err = e instanceof LinkError ? e : null;
      if (err?.reason === "closed" && this.abort?.signal.aborted) return;
      if (this.oldKeyReplaced) {
        await this.dropOldPairing();
        return;
      }
      const message =
        err?.reason === "no-reply"
          ? "The computer didn't answer. The QR may have expired (it lasts 5 minutes) or already been used. Make a new one in Plutos settings."
          : err?.reason === "denied"
            ? "The computer didn't allow this phone. If you meant to, make a new QR and try again."
            : err?.reason === "network"
              ? "Couldn't reach the relay. Check this phone's connection and try again."
              : err?.reason === "wrong-computer"
                ? "This isn't the computer in the QR. Nothing was paired."
                : err?.reason === "older"
                  ? "Update Plutos on your computer"
                  : e instanceof ApprovalKeyError
                    ? "This phone couldn't make its approval key. Check that a screen lock, fingerprint or face is set up, then try again."
                    : err?.reason === "newer"
                      ? "This computer needs a newer version of this app."
                      : "Pairing didn't work. Make a new QR in Plutos settings and try again.";
      this.set({ boot: { name: "pair-failed", reason: message, again: err?.reason === "network" } });
    } finally {
      this.abort = null;
      this.oldKeyReplaced = false;
      this.pairDone = false;
    }
  }

  /** The new approval key replaced the old one, so the old pairing is dead: forget it. */
  private async dropOldPairing() {
    this.oldKeyReplaced = false;
    this.client?.stop();
    this.client = null;
    this.rec = null;
    this.invite = null;
    // The new key was never given to a computer.
    await this.deps.approvalKey.remove().catch(() => {});
    await this.deps.forget().catch(() => {});
    this.tasksReset();
    this.set({ boot: { name: "welcome", problem: "unpaired" }, conn: "connecting", computerName: "" });
  }

  cancelPairing() {
    // Once the computer has allowed this phone, only the save is left; let it finish.
    if (this.pairDone) return;
    this.abort?.abort();
    if (this.oldKeyReplaced) {
      this.dropOldPairing().catch(() => {});
      return;
    }
    this.set({ boot: this.rec ? { name: "main" } : { name: "welcome" } });
    if (this.rec && !this.client) this.connect(this.rec);
  }

  /** The numbers on the two screens aren't the same: something may sit in between. */
  async codesDiffer() {
    // If the computer said yes at the same moment, the pairing forgets itself (`differ`).
    this.differ = true;
    if (!this.pairDone) this.abort?.abort();
    await this.settled;
    if (this.oldKeyReplaced) await this.dropOldPairing();
    this.differ = false;
    this.invite = null;
    const reason = "The codes were different, so nothing was paired. Make a new code on your computer and try again.";
    this.set({ boot: { name: "pair-failed", reason, again: false } });
  }

  retryPairing() {
    this.set({ boot: { name: "invite", replaces: this.rec?.computerName } });
  }

  dismissPairFailure() {
    this.invite = null;
    this.set({ boot: this.rec ? { name: "main" } : { name: "welcome" } });
  }

  /** Try every screen with a pretend computer. Nothing is stored and nothing touches the network. */
  startDemo() {
    this.client?.stop();
    const client: Connection = new DemoComputer({
      onState: (s) => client === this.client && this.set({ conn: s }),
      onHello: (h) => client === this.client && this.onHello(h),
      onEvent: (e) => client === this.client && this.onEvent(e),
    });
    this.client = client;
    this.tasksReset();
    this.set({ demo: true, boot: { name: "main" }, conn: "connecting", computerName: DEMO_NAME, level: "view_and_approve", paired: null });
    client.start();
    this.startTicks();
  }

  /** Leave the demo for the welcome screen. Stores nothing. */
  leaveDemo() {
    this.client?.stop();
    this.client = null;
    this.tasksReset();
    this.set({ demo: false, boot: { name: "welcome" }, conn: "connecting", computerName: "" });
  }

  /** Forget this computer: remove the key and the record from this phone. */
  async forget() {
    this.client?.stop();
    this.client = null;
    this.rec = null;
    await this.deps.approvalKey.remove().catch(() => {});
    await this.deps.forget().catch(() => {});
    this.tasksReset();
    this.set({ boot: { name: "welcome" }, conn: "connecting", computerName: "" });
  }

  private tasksReset() {
    this.calm();
    this.watching = false;
    this.lastShotAt = 0;
    this.set({ tasks: [], questions: [], shot: { status: "none" }, earlier: [], paired: null });
  }

  private calm() {
    if (this.doubt) clearTimeout(this.doubt);
    if (this.unsureTimer) clearTimeout(this.unsureTimer);
    this.doubt = this.unsureTimer = null;
    this.unsure.clear();
  }

  // --------------------------------------------------------------- events

  private onHello(h: Hello) {
    this.set({ computerName: h.name, level: h.level, protocol: h.protocol });
    if (this.rec && (this.rec.computerName !== h.name || this.rec.level !== h.level)) {
      this.rec = { ...this.rec, computerName: h.name, level: h.level };
      this.deps.save(this.rec).catch(() => {});
    }
    // One after the other: the computer takes four requests at once, and the person comes first.
    this.loadEarlier()
      .then(() => {
        const s = this.state.shot;
        const fresh = "at" in s && s.at !== undefined && this.deps.now() - s.at < PICTURE_FRESH_MS;
        return fresh ? undefined : this.refreshScreen();
      })
      .catch(() => {});
  }

  /** The connection is (back) up: what went on while this phone wasn't there? */
  private onStatus(st: Status) {
    this.doubtQuestions();
    if (this.doubt) clearTimeout(this.doubt);
    this.doubt = null;
    const job = this.state.tasks.some((t) => t.mode !== "ask" && going(t));
    if (st.screen_session) {
      if (!job) this.addComputerJob();
    } else if (job) {
      this.doubt = setTimeout(() => this.loseJobs(), st.protocol >= SAYS_SESSION ? 0 : QUIET_MS);
    }
  }

  /** The computer sends each open question again now; what it doesn't send is closed. */
  private doubtQuestions() {
    if (this.unsureTimer) clearTimeout(this.unsureTimer);
    this.unsure = new Set(this.state.questions.map((q) => q.id));
    this.unsureTimer = setTimeout(() => {
      this.unsureTimer = null;
      for (const id of this.unsure) this.closeQuestion(id, "unknown");
      this.unsure.clear();
    }, RESEND_MS);
  }

  private loseJobs() {
    this.doubt = null;
    const linked = new Set(this.state.tasks.map((t) => t.question));
    if (this.state.questions.some((q) => !linked.has(q.id))) {
      // It waits for an answer, so it has no steps to tell.
      this.doubt = setTimeout(() => this.loseJobs(), QUIET_MS);
      return;
    }
    for (const t of this.state.tasks) if (t.mode !== "ask" && going(t)) this.endTask(t.id, "lost");
  }

  private onEvent(ev: Ev) {
    switch (ev.type) {
      case "progress":
      case "session":
        this.progress(ev.data.phase, ev.data.step, ev.data.text);
        break;
      case "question":
        this.addQuestion(ev.data, ev.data.expires_in_secs);
        break;
      case "question_closed":
        this.closeQuestion(ev.data.id, ev.data.how);
        break;
      default:
        break;
    }
  }

  private addQuestion(q: PendingQuestion, secs?: number) {
    this.unsure.delete(q.id);
    const deadline = this.deps.now() + (secs !== undefined ? secs * 1000 : QUESTION_LIFE_MS);
    const details = q.details ?? [];
    const mine: Question = {
      id: q.id,
      summary: q.summary,
      details: details.filter((d) => d !== APPROVE_ON_COMPUTER),
      approveLabel: q.approve_label || "Do it",
      where: q.where === "cloud" ? "cloud" : q.where === "device" ? "device" : null,
      deadline,
      onComputer: details.includes(APPROVE_ON_COMPUTER) || undefined,
    };
    const have = this.state.questions.find((x) => x.id === q.id);
    this.set({
      questions: have
        ? this.state.questions.map((x) => (x.id === q.id ? { ...x, ...mine, busy: x.busy } : x))
        : [...this.state.questions, mine],
    });
  }

  /** A question is over: take it away, and tell the job that waited for it how it went. */
  private closeQuestion(id: string, how: string) {
    const q = this.state.questions.find((x) => x.id === id);
    if (!q) return;
    this.set({ questions: this.state.questions.filter((x) => x.id !== id) });
    const job = this.state.tasks.find((t) => t.question === id && going(t));
    if (!job) return;
    if ((q.busy && how !== "unknown") || (job.mode === "do" && how === "approved")) {
      // This phone is answering, so the computer's own words are on their way (answer()); or the job begins now.
      this.patchTask(job.id, { status: "working" });
      return;
    }
    switch (how) {
      case "approved":
        return this.endTask(job.id, "done", "Approved somewhere else, and Plutos did it.");
      case "failed":
        return this.endTask(job.id, "failed", "Approved somewhere else, but it didn't work.");
      case "declined":
        return this.endTask(job.id, "stopped", "The answer was no, so nothing was changed.");
      case "expired":
        return this.endTask(job.id, "failed", RAN_OUT);
      default:
        return this.endTask(job.id, "lost", "It was answered, or ran out of time, while this phone wasn't connected.");
    }
  }

  private addComputerJob() {
    const job: Task = { id: `c${++this.seq}`, text: "A job on your computer", at: this.deps.now(), mode: "computer", status: "working", steps: [] };
    this.set({ tasks: [...this.restAll(), job] });
  }

  /** Every ended job put away: something new begins. */
  private restAll(): Task[] {
    return this.state.tasks.map((t) => (going(t) || t.away ? t : { ...t, away: true }));
  }

  /** The job on the screen that this news is about, or -1. Plain questions have no steps. */
  private onScreen(step: number, final: boolean): number {
    const tasks = this.state.tasks;
    let lost = -1;
    for (let k = tasks.length - 1; k >= 0; k--) {
      const t = tasks[k] as Task;
      if (t.mode === "ask") continue;
      if (going(t)) return k;
      if (lost < 0 && t.status === "lost") lost = k;
    }
    // A job this phone lost sight of is found again by its next step.
    const last = tasks[lost]?.steps.at(-1)?.n ?? 0;
    return lost >= 0 && (final || step > last) ? lost : -1;
  }

  private progress(phase: SessionPhase, step: number, text: string) {
    if (this.doubt) clearTimeout(this.doubt);
    this.doubt = null;
    const final = phase === "done" || phase === "gave_up" || phase === "stopped" || phase === "limit_reached";
    let i = this.onScreen(step, final);
    if (i < 0) {
      if (final) return;
      // Something started on the computer itself.
      this.addComputerJob();
      i = this.state.tasks.length - 1;
    }
    const t = this.state.tasks[i] as Task;
    let steps = t.steps;
    if (text && step > 0 && !final) {
      const have = steps.find((s) => s.n === step);
      steps = have
        ? steps.map((s) => (s.n === step ? { ...s, text } : s))
        : [...steps.map((s) => ({ ...s, done: true })), { n: step, text, done: false }];
    }
    const patch: Partial<Task> = { steps, endedAt: undefined };
    if (phase === "done") {
      patch.status = "done";
      patch.steps = steps.map((s) => ({ ...s, done: true }));
      patch.result = text || "Done.";
    } else if (phase === "gave_up" || phase === "limit_reached") {
      patch.status = "failed";
      patch.result = text || (phase === "gave_up" ? "Plutos couldn't finish this." : "Plutos reached its limit and stopped.");
    } else if (phase === "stopped") {
      patch.status = "stopped";
      patch.result = text || "Stopped.";
    } else if (phase === "paused" || phase === "handed_over") {
      patch.status = "waiting";
      patch.result = text || t.result;
    } else {
      patch.status = "working";
      patch.result = undefined;
    }
    if (final) patch.endedAt = this.deps.now();
    this.patchTask(t.id, patch);
    if (final) this.lookAgain();
    else if (step > 0 && this.watching) this.refreshScreen(true).catch(() => {});
  }

  /** A job ended: the screen and the list of changes may be different now. */
  private lookAgain() {
    if (this.state.conn !== "live") return;
    this.refreshScreen()
      .then(() => this.loadEarlier())
      .catch(() => {});
  }

  // -------------------------------------------------------------- actions

  /** Someone opened (or closed) the picture of the screen. While it is open, each step takes a new one. */
  watch(on: boolean) {
    this.watching = on;
    if (on) this.refreshScreen(true).catch(() => {});
  }

  /** The person has seen how it ended. */
  putAway(id: string) {
    this.set({ tasks: this.state.tasks.map((t) => (t.id === id && !going(t) ? { ...t, away: true } : t)) });
  }

  /** What changed on the computer, as it has it itself. */
  async loadEarlier() {
    const c = this.client;
    const a = await c?.request({ type: "history" });
    if (c !== this.client || !a?.ok || a.res.type !== "history") return;
    // The computer's list starts with the oldest.
    const earlier = a.res.data.map((h) => ({ at: h.at_unix * 1000, text: h.summary, by: h.by ?? null })).reverse();
    this.set({ earlier: earlier.sort((x, y) => y.at - x.at) });
  }

  canChange(): boolean {
    return this.state.level === "view_and_approve";
  }

  async sendTask(text: string, mode: "ask" | "do") {
    const t = text.trim();
    if (!t) return;
    const id = `t${++this.seq}`;
    const task: Task = { id, text: t, at: this.deps.now(), mode, status: "working", steps: [] };
    this.set({ tasks: [...this.restAll(), task] });
    const c = this.client;
    const a = await (c ? c.request(mode === "ask" ? { type: "ask", text: t } : { type: "do", goal: t }) : Promise.resolve<Answer>({ ok: false, why: "Not connected to your computer." }));
    this.afterAnswer(id, a, mode);
  }

  private afterAnswer(id: string, a: Answer, mode: "ask" | "do") {
    if (!a.ok) {
      // A screen job whose answer got lost may well be running: the computer says so when it is back.
      if (a.lost && mode === "do" && this.state.conn !== "live") return;
      this.endTask(id, a.lost ? "lost" : "failed", a.why);
      return;
    }
    const res: Res = a.res;
    switch (res.type) {
      case "done":
        // A screen task has only started: its steps arrive as events.
        if (mode === "ask") this.endTask(id, "done", res.data.message);
        break;
      case "needs_approval":
        this.patchTask(id, { status: "waiting", question: res.data.id });
        this.addQuestion(res.data);
        break;
      case "refused":
      case "error":
        this.endTask(id, "failed", res.data.message);
        break;
      case "session":
        break;
      default:
        this.endTask(id, "done");
        break;
    }
  }

  private patchTask(id: string, patch: Partial<Task>) {
    this.set({ tasks: this.state.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)) });
  }

  private endTask(id: string, status: TaskStatus, result?: string) {
    const t = this.state.tasks.find((x) => x.id === id);
    if (!t) return;
    const steps = status === "done" ? t.steps.map((x) => ({ ...x, done: true })) : t.steps;
    this.patchTask(id, { status, steps, result: result ?? (status === "lost" ? undefined : t.result), endedAt: this.deps.now() });
    this.lookAgain();
  }

  async stopTask() {
    await this.client?.request({ type: "stop" });
  }

  async answer(id: string, yes: boolean) {
    const mark = (patch: Partial<Question>) =>
      this.set({ questions: this.state.questions.map((q) => (q.id === id ? { ...q, ...patch } : q)) });
    mark({ busy: yes ? "approve" : "decline", error: undefined, pairAgain: undefined });
    // The computer only believes an answer the phone's hardware key signed (the demo has no computer to check).
    let sig = "";
    if (!this.state.demo) {
      if (!this.client || !this.rec || this.state.conn !== "live") {
        // No computer to send it to: don't ask for a fingerprint first.
        mark({ busy: undefined, error: "Not connected to your computer." });
        return;
      }
      const reason = this.state.questions.find((q) => q.id === id)?.summary ?? "";
      const asked = this.deps.approvalKey.sign(answerMessage(this.rec.room, id, yes), reason).catch((): Signed => ({ ok: false, error: "unavailable" }));
      const signed = await signWithin(asked, SIGN_MS);
      if (!signed.ok) {
        const error =
          signed.error === "cancelled"
            ? undefined
            : signed.error === "invalidated"
              ? "Your phone's security settings changed. Pair this phone again."
              : "Your phone couldn't confirm it's you. Try again.";
        mark({ busy: undefined, error, pairAgain: signed.error === "invalidated" || undefined });
        return;
      }
      sig = signed.sig;
    }
    const a = (await this.client?.request(yes ? { type: "approve", id, sig } : { type: "decline", id, sig })) ?? {
      ok: false as const,
      why: "Not connected to your computer.",
    };
    const job = this.state.tasks.find((t) => t.question === id && going(t));
    const open = this.state.questions.some((q) => q.id === id);
    const over = () => this.set({ questions: this.state.questions.filter((q) => q.id !== id) });
    if (a.ok && (a.res.type === "done" || a.res.type === "pending" || a.res.type === "session")) {
      // The question_closed event normally removes it first; make sure.
      over();
      if (job && job.mode === "do" && yes) this.patchTask(job.id, { status: "working" }); // its steps come now
      else if (job) this.endTask(job.id, yes ? "done" : "stopped", a.res.type === "done" ? a.res.data.message : undefined);
      return;
    }
    const why = a.ok ? (a.res.type === "refused" || a.res.type === "error" ? a.res.data.message : "That didn't go through.") : a.why;
    if (job && (a.ok || !open)) {
      // The question is used up: either the change was tried and didn't work, or nobody heard how it went.
      over();
      this.endTask(job.id, a.ok ? "failed" : "lost", why);
      return;
    }
    mark({ busy: undefined, error: why });
    // A late or second answer: which questions are still open?
    const again = await this.client?.request({ type: "subscribe" });
    if (again?.ok) this.doubtQuestions();
  }

  async refreshScreen(quiet = false) {
    const now = this.deps.now();
    if (this.state.shot.status === "loading") return;
    if (quiet && now - this.lastShotAt < PICTURE_EVERY_MS) return;
    this.lastShotAt = now;
    const c = this.client;
    const s = this.state.shot;
    const prev = "url" in s ? s.url : undefined;
    const prevAt = "at" in s ? s.at : undefined;
    this.set({ shot: { status: "loading", url: prev, at: prevAt } });
    const a = (await c?.request({ type: "snapshot" })) ?? { ok: false as const, why: "Not connected to your computer." };
    // The answer of a computer this phone has left is nobody's picture.
    if (c !== this.client) return;
    if (a.ok && a.res.type === "snapshot") {
      const d = a.res.data;
      this.set({ shot: { status: "ready", url: `data:image/jpeg;base64,${d.jpeg_base64}`, at: this.deps.now(), width: d.width, height: d.height } });
      return;
    }
    const message = a.ok ? (a.res.type === "refused" || a.res.type === "error" ? a.res.data.message : "The computer didn't send a picture.") : a.why;
    this.set({ shot: { status: "error", message, url: prev, at: prevAt } });
  }
}
