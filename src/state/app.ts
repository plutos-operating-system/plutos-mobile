// The phone app's state: one store, plain data in, plain data out, so the
// screens are functions of it and the logic is testable without a phone.
import { getDeviceName } from "react-native-device-info";
import { ALLOW_LOCAL_WS } from "../config";
import { fromBase64, toBase64 } from "../link/bytes";
import { CHECK_MS, LinkClient, type Answer, type ClientConfig, type ClientEvents, type ConnState } from "../link/client";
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
import { begun, going, onScreen, type Task, type TaskStatus } from "./task";

export type { Step, Task, TaskStatus } from "./task";

/** Something that changed on the computer, as its own list has it. */
export interface Change {
  at: number;
  text: string;
  /** The phone that asked, or null for the person at the computer. */
  by: string | null;
  change?: string;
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
  | { name: "main" };

export interface AppState {
  boot: Boot;
  conn: ConnState;
  computerName: string;
  level: Level;
  protocol: number;
  /** The computer is locked: it takes no answers, sends no pictures, and keeps its questions to itself. */
  locked: boolean;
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
  request(req: Request, ms?: number): Promise<Answer>;
  state: ConnState;
}

export interface Deps {
  load: () => Promise<PairingRecord | null>;
  save: (r: PairingRecord) => Promise<void>;
  forget: () => Promise<void>;
  WS?: typeof WebSocket;
  now: () => number;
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
    deviceName: () => getDeviceName(),
    approvalKey,
  };
}

const QUESTION_LIFE_MS = 10 * 60_000;
/** The computer's own line on a question that only it takes a yes to. */
const APPROVE_ON_COMPUTER = "Approve this on your computer.";
/** Its line when the first answer came from somewhere else. It says that question is closed only once the work is done. */
const ANSWERED = "That request isn't waiting any more, so nothing was changed.";
const RAN_OUT = "That question ran out of time. Ask again if you still want it.";
const LOCKED = "Your computer is locked. Unlock it first, then answer.";
/** Back after this long, Home starts at rest. */
const REST_AFTER_MS = 5 * 60_000;
/** The computer takes 20 requests a minute; pictures may use half, so Stop always gets through. */
const PICTURE_EVERY_MS = 6_000;
/** The computer says when a question runs out. Its word gets this long to come. */
const WORD_MS = 5_000;
/** A picture this fresh is fine when the connection comes back. */
const PICTURE_FRESH_MS = 60_000;
/** How long the computer gets to send its open questions again, and the news that it stopped. */
const RESEND_MS = 3_000;
/** From this protocol on Plutos says whether something uses the screen, and its link passes that on from this version. */
const SAYS_SESSION = 6;
const PASSES_SESSION = 3;
/** Before that it only says that it uses the cloud, as every job on the screen does from start to end. So may an answer: ask again after this long. */
const MAYBE_MS = 60_000;
/** Nobody says when a locked computer is unlocked: ask this often. */
const UNLOCK_MS = 15_000;

function initial(): AppState {
  return {
    boot: { name: "loading" },
    conn: "connecting",
    computerName: "",
    level: "view_and_approve",
    protocol: 1,
    locked: false,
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
  /** Questions the computer hasn't sent again yet since it said that it will. */
  private unsure = new Set<string>();
  private unsureTimer: ReturnType<typeof setTimeout> | null = null;
  /** Since those were last checked, this phone wasn't always listening: news of them may have come meanwhile. */
  private missed = false;
  /** Screen jobs there has been no word of since the computer last said how it is. They may be over. */
  private silent = new Set<string>();
  private silentTimer: ReturnType<typeof setTimeout> | null = null;
  /** Since then there was news of some job: it counts more. */
  private heard = false;
  /** How a question closed while this phone was answering it. */
  private closed = new Map<string, string>();
  /** Questions this phone said yes to, when no answer came back. */
  private mine = new Set<string>();
  /** Runs from when the question of a job on the screen closed, until the first news of that job. */
  private due: ReturnType<typeof setTimeout> | null = null;
  /** Runs after the computer said that it stopped, until the news of that comes. */
  private stopped: ReturnType<typeof setTimeout> | null = null;
  /** Runs while the computer is locked. */
  private lockTimer: ReturnType<typeof setInterval> | null = null;

  constructor(readonly deps: Deps) {
    this.state = initial();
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
        onState: (s) => client === this.client && this.set({ conn: s }),
        onHello: (h) => client === this.client && this.onHello(h),
        onEvent: (e) => client === this.client && this.onEvent(e),
        onStatus: (s) => client === this.client && this.onStatus(s, true),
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
    this.set({ tasks: this.state.tasks.map((t) => (seen(t) ? { ...t, away: true } : t)) });
    this.client?.nudge(away);
  }

  private startTicks() {
    if (this.timer) return;
    this.timer = setInterval(() => this.prune(), 1000);
  }

  /** Takes away what can't be open any more. How it closed is for the computer to say: someone may have answered there. */
  private prune() {
    const now = this.deps.now();
    for (const q of this.state.questions) if (!q.busy && q.deadline + WORD_MS <= now) this.closeQuestion(q.id, "unknown");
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
          ? "The computer didn't answer. The code may have expired (it lasts 5 minutes) or already been used. Make a new one on your computer."
          : err?.reason === "denied"
            ? "The computer didn't allow this phone. If you meant to, make a new code and try again."
            : err?.reason === "network"
              ? "This phone couldn't get through. Check its internet connection and try again."
              : err?.reason === "wrong-computer"
                ? "Another computer answered, not the one in the code. Nothing was paired."
                : err?.reason === "older"
                  ? "Plutos on your computer is too old for this app. Update it there, then make a new code."
                  : e instanceof ApprovalKeyError
                    ? "This phone couldn't make the key it needs to say yes. Set up a screen lock, fingerprint or face on it, then try again."
                    : err?.reason === "newer"
                      ? "Your computer has a newer Plutos. Update this app, then try again."
                      : "Something went wrong on the way. Make a new code on your computer and try again.";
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
    // The computer doesn't know: it goes on offering Allow, to whoever is in between.
    const reason =
      "The codes were different, so this phone isn't paired. Choose Deny on your computer too, then make a new code. If you already chose Allow there, remove the phone from its list.";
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
    this.set({ tasks: [], questions: [], shot: { status: "none" }, earlier: [], paired: null, locked: false });
  }

  private calm() {
    for (const t of [this.unsureTimer, this.silentTimer, this.due, this.stopped]) if (t) clearTimeout(t);
    if (this.lockTimer) clearInterval(this.lockTimer);
    this.unsureTimer = this.silentTimer = this.due = this.stopped = this.lockTimer = null;
    for (const s of [this.unsure, this.silent, this.closed, this.mine]) s.clear();
    this.missed = false;
  }

  // --------------------------------------------------------------- events

  private onHello(h: Hello) {
    this.set({ computerName: h.name, level: h.level, protocol: h.protocol });
    if (this.rec && (this.rec.computerName !== h.name || this.rec.level !== h.level)) {
      this.rec = { ...this.rec, computerName: h.name, level: h.level };
      this.deps.save(this.rec).catch(() => {});
    }
    if (!this.state.locked) this.look(); // else once it's unlocked
  }

  /** The changes, then a picture, one after the other: the computer takes four requests at once, and the person comes first. */
  private look() {
    this.loadEarlier()
      .then(() => {
        const s = this.state.shot;
        const fresh = s.status === "ready" && this.deps.now() - s.at < PICTURE_FRESH_MS;
        return fresh ? undefined : this.refreshScreen();
      })
      .catch(() => {});
  }

  /** The computer says how it is, on connecting or when asked again. That settles what went on out of sight. `missed`: there may have been news meanwhile. */
  private onStatus(st: Status, missed: boolean) {
    this.missed ||= missed;
    this.lock(!!st.locked);
    // A locked computer doesn't send its questions again, so nothing is known about those here.
    if (!st.locked) this.checkQuestions();
    // How a change went that someone said yes to is said once.
    if (missed) for (const t of this.state.tasks) if (t.mode === "ask" && t.status === "working" && t.question && !this.asked(t)) this.endTask(t.id, "lost");
    if (this.silentTimer) clearTimeout(this.silentTimer);
    const jobs = this.state.tasks.filter((t) => t.mode !== "ask" && going(t));
    this.silent = new Set(jobs.map((t) => t.id));
    this.heard = false;
    const sure = st.protocol >= SAYS_SESSION && this.state.protocol >= PASSES_SESSION;
    const runs = sure ? st.screen_session : st.cloud_in_use;
    // With no job here that it could be, someone else's is on the screen.
    if (sure && runs && !jobs.length) this.addComputerJob();
    this.silentTimer = setTimeout(() => {
      this.silentTimer = null;
      if (!runs) this.loseSilent();
      else if (!sure) this.silentTimer = setTimeout(() => this.silent.size && this.again().catch(() => {}), MAYBE_MS);
      else if (!this.heard && !this.begun().length) this.addComputerJob();
    }, RESEND_MS + 100); // after the questions: Android may call timers that are due together in any order
  }

  /** Whether the question this job waits for is still here. */
  private asked(t: Task): boolean {
    return this.state.questions.some((q) => q.id === t.question);
  }

  private lock(on: boolean) {
    if (on) this.lockTimer ??= setInterval(() => this.again().catch(() => {}), UNLOCK_MS);
    else if (this.lockTimer) {
      clearInterval(this.lockTimer);
      this.lockTimer = null;
    }
    if (on === this.state.locked) return;
    const questions = this.state.questions.map((q) => (q.error === LOCKED ? { ...q, error: undefined } : q));
    this.set({ locked: on, questions });
    if (!on) this.look();
  }

  /** The computer now sends each question that is still open again. One that doesn't come is closed. */
  private checkQuestions() {
    if (this.unsureTimer) clearTimeout(this.unsureTimer);
    this.unsure = new Set(this.state.questions.map((q) => q.id));
    this.unsureTimer = setTimeout(() => {
      this.unsureTimer = null;
      for (const id of [...this.unsure]) this.closeQuestion(id, this.missed ? "unknown" : "taken");
      this.unsure.clear();
      this.missed = false;
    }, RESEND_MS);
  }

  private loseSilent() {
    for (const t of this.state.tasks) if (this.silent.has(t.id) && going(t) && !this.asked(t)) this.endTask(t.id, "lost");
    this.silent.clear();
  }

  /** Asks for the news again, which makes the computer say what is open and what runs. */
  private async again({ missed = false, onlyQuestions = false } = {}) {
    const c = this.client;
    const a = await c?.request({ type: "subscribe" });
    if (c !== this.client || !a?.ok || a.res.type !== "status") return;
    if (!onlyQuestions) this.onStatus(a.res.data, missed);
    else if (!a.res.data.locked) this.checkQuestions();
  }

  private onEvent(ev: Ev) {
    switch (ev.type) {
      case "progress": // "session" is the same news once more
        this.progress(ev.data.phase, ev.data.step, ev.data.text);
        break;
      case "question":
        this.addQuestion(ev.data, ev.data.expires_in_secs);
        break;
      case "question_closed":
        this.closeQuestion(ev.data.id, ev.data.how);
        break;
      case "status": // Plutos started again, or had more news than it could send
        this.again({ missed: true }).catch(() => {});
        break;
      default:
        break;
    }
  }

  private addQuestion(q: PendingQuestion, secs?: number) {
    // It's open, whatever was thought before.
    this.unsure.delete(q.id);
    this.closed.delete(q.id);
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
    // A job on the screen begins with a question in its own words. The answer that says which one may have got lost.
    const asked = (t: Task) => t.mode === "do" && t.status === "working" && !t.question && !t.steps.length && q.summary.endsWith(t.text);
    const job = this.state.tasks.find((t) => t.question === q.id || asked(t));
    if (!job) return;
    this.silent.delete(job.id); // it waits, so it hasn't begun
    if (!job.question || job.status !== "waiting") this.waitFor(job.id, q.id, job.partly);
  }

  /** The job waits for this question. A Stop from before it was asked had nothing to stop. */
  private waitFor(id: string, question: string, partly?: boolean) {
    this.patchTask(id, { status: "waiting", question, partly, stopping: undefined, stopError: undefined, result: undefined, endedAt: undefined, away: undefined });
  }

  /**
   * A question is over: take it away, and tell the job that waited for it how it went.
   * "taken": nobody says how, though this phone was listening. So someone said yes, and it's being done: the computer tells when it is.
   * "unknown": nobody says how, and this phone may have missed it.
   */
  private closeQuestion(id: string, how: string) {
    const q = this.state.questions.find((x) => x.id === id);
    this.unsure.delete(id);
    if (q?.busy) {
      // This phone is answering it: answer() has the last word, with the computer's own words if they come.
      // Meanwhile what the computer said counts most, and a guess never takes the place of "unknown". The link's clock
      // ("expired") runs whatever goes on, so it says nothing about a question that was gone before.
      const had = this.closed.get(id);
      const said = how !== "expired" && this.endOf(id, how);
      if (had === undefined || said || (had === "taken" && how === "unknown")) this.closed.set(id, how);
      return;
    }
    if (q) this.set({ questions: this.state.questions.filter((x) => x.id !== id) });
    const job = this.state.tasks.find((t) => t.question === id);
    if (!job) return;
    const lost = job.status === "lost";
    const end = this.endOf(id, how);
    if (job.mode === "do") {
      if (!going(job) && !lost) return;
      if (end && how !== "approved") return this.endTask(job.id, end.status, end.result);
      // A yes only begins it. When nobody can say how its question closed, the computer's next word does.
      if (!q && !(lost && how === "approved")) return;
      this.patchTask(job.id, { status: "working", endedAt: undefined, away: undefined });
      if (how !== "unknown") this.silent.delete(job.id);
      this.expect();
      return;
    }
    if (!end) {
      if (!going(job)) return;
      if (how === "taken") this.patchTask(job.id, { status: "working" });
      else this.endTask(job.id, "lost");
      return;
    }
    if (job.status === "done") return;
    // Its link counts ten minutes whatever goes on, so that says nothing about a question that was gone before.
    if (how === "expired" && job.status !== "waiting") return;
    // The computer's own words to this phone stay. An end that was told on less is put right.
    if (job.status === end.status && job.result !== RAN_OUT) return;
    this.endTask(job.id, end.status, end.result);
  }

  /** What becomes of a change when its question closes this way. Null: nobody says. */
  private endOf(id: string, how: string): { status: TaskStatus; result: string } | null {
    const yes = this.mine.has(id) ? "Approved" : "Approved somewhere else";
    switch (how) {
      case "approved":
        return { status: "done", result: `${yes}, and Plutos did it.` };
      case "failed":
        return { status: "failed", result: `${yes}, but it didn't work.` };
      case "declined":
        return { status: "stopped", result: "The answer was no, so nothing was changed." };
      case "expired":
        return { status: "failed", result: RAN_OUT };
      default:
        return null;
    }
  }

  /** A job on the screen begins now, or has begun, and then says so soon. If it doesn't, the computer is asked. */
  private expect() {
    if (this.due) clearTimeout(this.due);
    this.due = setTimeout(() => {
      this.due = null;
      this.again().catch(() => {});
    }, RESEND_MS);
  }

  private addComputerJob(): Task {
    const job: Task = { id: `c${++this.seq}`, text: "A job on your computer", at: this.deps.now(), mode: "computer", status: "working", steps: [] };
    this.set({ tasks: [...this.restAll(), job] });
    return job;
  }

  /** Every ended job put away: something new begins. */
  private restAll(): Task[] {
    return this.state.tasks.map((t) => (going(t) || t.away ? t : { ...t, away: true }));
  }

  /** The jobs that use the screen, as far as this phone has heard. */
  private begun(): Task[] {
    const open = this.state.questions.filter((q) => !this.unsure.has(q.id) && !this.closed.has(q.id));
    return begun(this.state.tasks, open);
  }

  /** The job that this news is about. Steps only count up: a lower one is another job's, so the one before it is over. */
  private jobOf(step: number): Task | undefined {
    const known = this.begun().at(-1);
    if (!known || step >= (known.steps.at(-1)?.n ?? 0)) return known;
    this.endTask(known.id, "lost");
    return undefined;
  }

  private progress(phase: SessionPhase, step: number, text: string) {
    this.heard = true;
    if (this.due) clearTimeout(this.due);
    this.due = null;
    const final = phase === "done" || phase === "gave_up" || phase === "stopped" || phase === "limit_reached";
    // Without one, something started on the computer itself.
    const t = this.jobOf(step) ?? (final ? undefined : this.addComputerJob());
    if (!t) return;
    this.silent.delete(t.id);
    let steps = t.steps;
    if (text && step > 0 && phase === "running") {
      const last = steps.at(-1);
      if (last?.text === text) steps = [...steps.slice(0, -1), { ...last, n: step }]; // said once is enough
      else if (steps.some((s) => s.n === step)) steps = steps.map((s) => (s.n === step ? { ...s, text } : s));
      else steps = [...steps.map((s) => ({ ...s, done: true })), { n: step, text, done: false }];
    }
    const patch: Partial<Task> = { steps };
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
    if (final) Object.assign(patch, { endedAt: this.deps.now(), stopping: undefined, stopError: undefined });
    this.patchTask(t.id, patch);
    if (!final) {
      if (step > 0 && this.watching) this.refreshScreen(true).catch(() => {});
      return;
    }
    this.lookAgain();
    // A question the job had asked is gone with it, but Plutos 0.4.1 doesn't say so.
    if (this.state.questions.length) this.again({ onlyQuestions: true }).catch(() => {});
  }

  /** A job ended: the screen and the list of changes may be different now. */
  private lookAgain() {
    if (this.state.conn !== "live") return;
    this.loadEarlier()
      .then(() => this.refreshScreen())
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
    const earlier = a.res.data.map((h) => ({ at: h.at_unix * 1000, text: h.summary, by: h.by ?? null, change: h.change_id ?? undefined })).reverse();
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
        if (mode === "ask") this.endTask(id, "done", res.data.message, res.data.change_id);
        break;
      case "needs_approval":
        this.waitFor(id, res.data.id, !!res.data.not_run?.length);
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

  private endTask(id: string, status: TaskStatus, result?: string, change?: string) {
    const t = this.state.tasks.find((x) => x.id === id);
    if (!t) return;
    const steps = status === "done" ? t.steps.map((x) => ({ ...x, done: true })) : t.steps;
    this.patchTask(id, { status, steps, change, result: result ?? (status === "lost" ? undefined : t.result), endedAt: this.deps.now(), stopping: undefined, stopError: undefined });
    this.lookAgain();
  }

  /** Stops the job on the screen. Until the computer has, the job says that it's on its way, or why it didn't work. */
  async stopTask() {
    const job = onScreen(this.state);
    const c = this.client;
    if (!job || !c) return;
    this.patchTask(job.id, { stopping: true, stopError: undefined });
    const a = await c.request({ type: "stop" });
    if (c !== this.client) return;
    const still = () => this.state.tasks.some((t) => t.id === job.id && t.stopping);
    if (a.ok && a.res.type === "done") {
      // That it stopped comes as news of its own. Without that, nothing was running any more.
      const words = a.res.data.message;
      if (this.stopped) clearTimeout(this.stopped);
      this.stopped = setTimeout(() => still() && this.endTask(job.id, "lost", words), RESEND_MS);
      return;
    }
    if (still()) this.patchTask(job.id, { stopping: undefined, stopError: `It may still be running. ${this.why(a)}` });
  }

  /** Why an answer isn't what was asked for. */
  private why(a: Answer): string {
    if (!a.ok) return a.why;
    return a.res.type === "refused" || a.res.type === "error" ? a.res.data.message : "That didn't go through.";
  }

  /** Why the computer can't take an answer now, if it can't. A locked one turns it down, and its link takes no second one. */
  private async notNow(): Promise<string | undefined> {
    const c = this.client;
    if (!c || !this.rec || this.state.conn !== "live") return "Not connected to your computer.";
    // Its link takes answers only to the questions it has sent since this phone connected, and a locked computer sends none.
    const was = this.state.locked;
    const a = await c.request({ type: was ? "subscribe" : "status" }, CHECK_MS);
    if (!a.ok) return a.why;
    if (a.res.type !== "status") return undefined;
    const st = a.res.data;
    if (was && !st.locked) this.onStatus(st, false);
    else this.lock(!!st.locked);
    return st.locked ? LOCKED : undefined;
  }

  async answer(id: string, yes: boolean) {
    const mark = (patch: Partial<Question>) =>
      this.set({ questions: this.state.questions.map((q) => (q.id === id ? { ...q, ...patch } : q)) });
    // Nothing was sent. The question may have closed meanwhile.
    const leave = (error?: string, pairAgain?: boolean) => {
      mark({ busy: undefined, error, pairAgain });
      this.closeNow(id);
    };
    mark({ busy: yes ? "approve" : "decline", error: undefined, pairAgain: undefined });
    // The computer only believes an answer the phone's hardware key signed (the demo has no computer to check).
    let sig = "";
    if (!this.state.demo) {
      // Don't ask for a fingerprint for nothing.
      const at = this.client;
      const why = await this.notNow();
      if (why !== undefined || !this.rec || at !== this.client) return leave(why);
      const summary = this.state.questions.find((q) => q.id === id)?.summary ?? "";
      // A no is signed like a yes. The phone's own page shows this while it asks who you are.
      const reason = yes ? summary : `Not now: ${summary}`;
      const asked = this.deps.approvalKey.sign(answerMessage(this.rec.room, id, yes), reason).catch((): Signed => ({ ok: false, error: "unavailable" }));
      const signed = await signWithin(asked, SIGN_MS);
      if (!signed.ok) {
        if (signed.error === "cancelled") return leave();
        if (signed.error === "invalidated") return leave("Your phone's security settings changed. Pair this phone again.", true);
        return leave("Your phone couldn't confirm it's you. Try again.");
      }
      sig = signed.sig;
    }
    const c = this.client;
    const a = (await c?.request(yes ? { type: "approve", id, sig } : { type: "decline", id, sig })) ?? {
      ok: false as const,
      why: "Not connected to your computer.",
    };
    if (c !== this.client) return;
    if (!a.ok) {
      if (a.lost && yes) this.mine.add(id);
      // On a connection that still works it was taken, and only the work takes longer than the link waits. A no makes no work.
      if (a.lost && this.state.conn === "live") return this.taken(id, yes ? "taken" : "unknown");
      mark({ busy: undefined, error: a.why });
      // A late or second answer: which questions are still open?
      if (!this.closeNow(id)) await this.again();
      return;
    }
    if (a.res.type === "error" && a.res.data.message === ANSWERED) return this.taken(id);
    const text = this.state.questions.find((q) => q.id === id)?.summary ?? "";
    const job = this.state.tasks.find((t) => t.question === id && going(t));
    this.closed.delete(id);
    this.set({ questions: this.state.questions.filter((q) => q.id !== id) });
    if (a.res.type === "done" || a.res.type === "pending" || a.res.type === "session") {
      const said = a.res.type === "done" ? a.res.data : undefined;
      if (job?.mode === "do" && yes) {
        // It begins, and its steps come now. The computer does one at a time, so any other is over.
        this.silent.delete(job.id);
        this.patchTask(job.id, { status: "working" });
        for (const t of this.begun()) if (t.id !== job.id) this.endTask(t.id, "lost");
      } else if (job) {
        this.endTask(job.id, yes ? "done" : "stopped", said?.message, said?.change_id);
      }
      return;
    }
    // The question is used up: the answer was taken, and it didn't work.
    if (job) return this.endTask(job.id, "failed", this.why(a));
    // Nothing this phone asked for, so nothing else here would say why.
    const now = this.deps.now();
    this.set({ tasks: [...this.restAll(), { id: `c${++this.seq}`, text, at: now, mode: "computer", status: "failed", steps: [], result: this.why(a), endedAt: now }] });
  }

  /** The question is used up, and the computer is still at what it was about, unless it has already said how it went. */
  private taken(id: string, how = "taken") {
    const end = this.closed.get(id) ?? how;
    this.closed.delete(id);
    this.set({ questions: this.state.questions.map((q) => (q.id === id ? { ...q, busy: undefined } : q)) });
    this.closeQuestion(id, end);
  }

  /** A question that closed while this phone was answering it, when that answer told nothing. */
  private closeNow(id: string): boolean {
    if (!this.closed.has(id)) return false;
    this.taken(id);
    return true;
  }

  /** A new picture of the screen. A press too soon after the last one gets its picture a little later. */
  async refreshScreen(quiet = false) {
    if (this.state.shot.status === "loading") return;
    const wait = this.state.demo ? 0 : this.lastShotAt + PICTURE_EVERY_MS - this.deps.now();
    if (quiet && wait > 0) return;
    const c = this.client;
    const s = this.state.shot;
    const prev = "url" in s ? s.url : undefined;
    const prevAt = "at" in s ? s.at : undefined;
    this.set({ shot: { status: "loading", url: prev, at: prevAt } });
    if (wait > 0) await new Promise<void>((r) => setTimeout(r, wait));
    if (c !== this.client) return;
    this.lastShotAt = this.deps.now();
    const a = (await c?.request({ type: "snapshot" })) ?? { ok: false as const, why: "Not connected to your computer." };
    // The answer of a computer this phone has left is nobody's picture.
    if (c !== this.client) return;
    if (a.ok && a.res.type === "snapshot") {
      const d = a.res.data;
      this.set({ shot: { status: "ready", url: `data:image/jpeg;base64,${d.jpeg_base64}`, at: this.deps.now(), width: d.width, height: d.height } });
      return;
    }
    const message = a.ok && a.res.type !== "refused" && a.res.type !== "error" ? "The computer didn't send a picture." : this.why(a);
    this.set({ shot: { status: "error", message, url: prev, at: prevAt } });
  }
}
