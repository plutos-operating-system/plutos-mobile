// A pretend computer for demo mode: app-store reviewers and people without a
// Plutos computer can try every screen. It answers like the real link does,
// with the real message shapes, and never opens a socket.
import type { Answer, ClientEvents, ConnState } from "../link/client";
import type { Connection } from "../state/app";
import type { PendingQuestion, Request, Status } from "../link/protocol";
import { DEMO_SCREEN_JPEG_BASE64, DEMO_SCREEN_SIZE } from "./screenData";

export const DEMO_NAME = "Demo computer";

/** What the pretend computer does for one kind of task: steps, one question, and how it ends. */
interface Script {
  /** Words in the task that pick this script. */
  words: RegExp;
  steps: string[];
  question: Omit<PendingQuestion, "id">;
  approved: string;
  declined: string;
}

const TIDY: Script = {
  words: /download|tidy/i,
  steps: ["Opening Downloads", "Looking for files you no longer need", "Sorting the rest into folders"],
  question: { summary: "Delete 5 files?", details: ["5 old installers in Downloads"], approve_label: "Delete", where: "device" },
  approved: "Done. Your Downloads folder is tidy and the 5 old installers are deleted.",
  declined: "Stopped. Nothing was deleted.",
};

const SCRIPTS: Script[] = [
  {
    words: /\bbills?\b/i,
    steps: ["Looking in Downloads", "Found 6 bills", "Making a Bills folder"],
    question: {
      summary: "Move 6 bills into one folder?",
      details: ["Electricity.pdf", "Water.pdf", "Internet.pdf", "and 3 more"],
      approve_label: "Move them",
      where: "device",
    },
    approved: "Done. Your 6 bills are in the Bills folder.",
    declined: "Stopped. Nothing was moved.",
  },
  {
    words: /holiday|budget|trip/i,
    steps: ["Opening Holiday budget", "Adding up travel, hotel and food", "Writing the total"],
    question: {
      summary: "Save the changes to Holiday budget?",
      details: ["Holiday budget.xlsx in Documents", "New total: 1,240"],
      approve_label: "Save",
      where: "device",
    },
    approved: "Done. Your holiday budget is saved. The total is 1,240.",
    declined: "Stopped. Nothing was saved.",
  },
];

/** The script for a task. Anything it doesn't know gets the Downloads tidy-up. */
function scriptFor(task: string): Script {
  return SCRIPTS.find((s) => s.words.test(task)) ?? TIDY;
}

/** What the pretend computer says to a question, and where it looks when it uses the screen for it. */
interface Reply {
  steps: string[];
  text: string;
}

const DUE: Reply = { steps: ["Looking in Downloads", "Reading Electricity.pdf"], text: "On 28 December. I read it in Electricity.pdf, in your Downloads folder." };
const PRETEND: Reply = { steps: [], text: "This is a pretend computer, so it can't look that up. Pair your own to ask it anything." };

/** The reply to a question; null for a request ("Can you tidy my Downloads?" is one, asked nicely). */
function replyTo(task: string): Reply | null {
  const said = task.trim();
  const bare = said.replace(/^((can|could|will|would) you|please)( please)?\s+/i, "");
  const asks = /^(when|what|who|where|why|how|which|is|are|do|does|did|can|tell me|find out)\b/i.test(bare) || (bare === said && said.endsWith("?"));
  if (!asks) return null;
  return /bill|electric/i.test(bare) ? DUE : PRETEND;
}

const QUESTION_SECS = 600;

/** A question that waits for a yes or a no, and what it belongs to. */
interface Open {
  q: PendingQuestion;
  script: Script;
  /** "do" is the job on the screen; "ask" is a plain request, which has no steps. */
  from: "do" | "ask";
}

export class DemoComputer implements Connection {
  state: ConnState = "connecting";
  /** The job on the screen's own timers, which Stop ends. */
  private job: ReturnType<typeof setTimeout>[] = [];
  private timers: ReturnType<typeof setTimeout>[] = [];
  private open = new Map<string, Open>();
  /** What Stop says about the job on the screen; null when there is none. */
  private running: string | null = null;
  private n = 0;
  private readonly stepMs: number;

  constructor(
    private readonly ev: ClientEvents,
    timing: { stepMs?: number } = {},
  ) {
    this.stepMs = timing.stepMs ?? 1200;
  }

  start() {
    this.state = "live";
    this.ev.onState("live");
    this.ev.onHello({ protocol: 1, name: DEMO_NAME, level: "view_and_approve" });
  }

  stop() {
    this.endJob();
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    this.open.clear();
    this.state = "offline";
  }

  nudge() {}

  private endJob() {
    for (const t of this.job) clearTimeout(t);
    this.job = [];
    this.running = null;
  }

  private begin(task: string) {
    const script = scriptFor(task);
    const reply = replyTo(task);
    const { steps } = reply ?? script;
    this.running = reply ? "Stopped. Nothing was changed." : script.declined;
    steps.forEach((text, i) => {
      this.job.push(setTimeout(() => this.ev.onEvent({ type: "progress", data: { phase: "running", step: i + 1, text } }), (i + 1) * this.stepMs));
    });
    if (!reply) {
      this.job.push(setTimeout(() => this.raise(script, "do"), steps.length * this.stepMs));
      return;
    }
    const finish = () => {
      this.endJob();
      this.ev.onEvent({ type: "progress", data: { phase: "done", step: 0, text: reply.text } });
    };
    this.job.push(setTimeout(finish, (steps.length + 1) * this.stepMs));
  }

  private raise(script: Script, from: Open["from"]): PendingQuestion {
    const q: PendingQuestion = { id: `demo-q${++this.n}`, ...script.question };
    this.open.set(q.id, { q, script, from });
    this.ev.onEvent({ type: "question", data: { ...q, expires_in_secs: QUESTION_SECS } });
    // Unanswered, it runs out like a real one; the demo must not stay busy for ever.
    this.timers.push(setTimeout(() => this.settle(q.id, "expired"), QUESTION_SECS * 1000));
    return q;
  }

  /** Closes a question and ends what waited for it. */
  private settle(id: string, how: "approved" | "declined" | "expired"): Open | null {
    const o = this.open.get(id);
    if (!o) return null;
    this.open.delete(id);
    if (o.from === "do") this.endJob();
    this.ev.onEvent({ type: "question_closed", data: { id, how } });
    if (o.from === "do") {
      this.ev.onEvent({
        type: "progress",
        data: how === "approved" ? { phase: "done", step: 0, text: o.script.approved } : { phase: "stopped", step: 0, text: o.script.declined },
      });
    }
    return o;
  }

  private async answer(text: string): Promise<Answer> {
    await new Promise<void>((r) => this.timers.push(setTimeout(r, this.stepMs)));
    const reply = replyTo(text);
    if (reply) return { ok: true, res: { type: "done", data: { message: reply.text, where: "device" } } };
    return { ok: true, res: { type: "needs_approval", data: this.raise(scriptFor(text), "ask") } };
  }

  async request(req: Request): Promise<Answer> {
    const done = (message: string): Answer => ({ ok: true, res: { type: "done", data: { message } } });
    switch (req.type) {
      case "ask":
        return this.answer(req.text);
      case "do":
        // One job on the screen at a time, as on a real computer.
        if (this.running) return { ok: true, res: { type: "refused", data: { message: "I'm already using your computer for another job." } } };
        this.begin(req.goal);
        return { ok: true, res: { type: "session", data: { phase: "starting", text: "", step: 0 } } };
      case "approve":
      case "decline": {
        const yes = req.type === "approve";
        const o = this.settle(req.id, yes ? "approved" : "declined");
        if (!o) return { ok: true, res: { type: "refused", data: { message: "That question is no longer open." } } };
        if (o.from === "ask") return done(yes ? o.script.approved : "Okay, I won't do that.");
        return done(yes ? "Okay, I'll go ahead." : "Okay, I'll skip that.");
      }
      case "stop": {
        const stopped = this.running;
        if (!stopped) return done("Nothing is running.");
        const waiting = [...this.open.values()].find((o) => o.from === "do");
        if (waiting) {
          this.settle(waiting.q.id, "declined");
        } else {
          this.endJob();
          this.ev.onEvent({ type: "progress", data: { phase: "stopped", step: 0, text: stopped } });
        }
        return done(stopped);
      }
      case "pending":
        return { ok: true, res: { type: "pending", data: [...this.open.values()].map((o) => o.q) } };
      case "snapshot":
        return { ok: true, res: { type: "snapshot", data: { ...DEMO_SCREEN_SIZE, jpeg_base64: DEMO_SCREEN_JPEG_BASE64 } } };
      case "status":
        return { ok: true, res: { type: "status", data: this.status() } };
      case "history":
        return { ok: true, res: { type: "history", data: [] } };
      case "subscribe":
        // After the answer, as the real one does.
        this.timers.push(
          setTimeout(() => {
            for (const o of this.open.values()) this.ev.onEvent({ type: "question", data: { ...o.q, expires_in_secs: QUESTION_SECS } });
          }, 0),
        );
        return { ok: true, res: { type: "status", data: this.status() } };
    }
  }

  private status(): Status {
    return { protocol: 6, version: "demo", locked: false, screen_session: this.running !== null };
  }
}
