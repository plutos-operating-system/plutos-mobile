// What Home shows, worked out from the app's state alone: one scene at a time,
// the words in the sky, and the sentence under a job that ended.
import type { AppState, Question, Task } from "../state/app";
import { going } from "../state/task";
import { clock, dayOf } from "./when";

/** What the person opened or picked themselves. */
export interface Pick {
  open: "ask" | "earlier" | "phone" | null;
  /** The job to look at, when there is more than one. */
  job: string | null;
  question: string | null;
}

export type Scene =
  | { name: "rest" }
  | { name: "off" }
  | { name: "ask" }
  | { name: "earlier" }
  | { name: "phone" }
  | { name: "question"; q: Question; other?: Question }
  | { name: "job"; job: Task; others: Task[] }
  | { name: "end"; job: Task; others: Task[] };

export const canAsk = (s: AppState) => s.level === "view_and_approve";

export function sceneOf(s: AppState, pick: Pick): Scene {
  if (pick.open === "earlier" || (pick.open === "phone" && !s.demo)) return { name: pick.open };
  if (s.conn === "unreachable") return { name: "off" };
  // A question waits in a row meanwhile: it never takes the words out of someone's hands.
  if (pick.open === "ask" && canAsk(s)) return { name: "ask" };
  const n = Math.max(0, s.questions.findIndex((q) => q.id === pick.question));
  const q = s.questions[n];
  if (q) return { name: "question", q, other: s.questions.length > 1 ? s.questions[(n + 1) % s.questions.length] : undefined };
  const here = s.tasks.filter((t) => !t.away);
  const job = here.find((t) => t.id === pick.job) ?? here.at(-1);
  if (!job) return { name: "rest" };
  return { name: going(job) ? "job" : "end", job, others: here.filter((t) => t !== job) };
}

/** A plain question that nobody had to say yes to. */
const plain = (t: Task) => t.mode === "ask" && !t.question;

/** How a job stands, in the sky's words. */
export function word(t: Task): string {
  switch (t.status) {
    case "working":
      return "Plutos is working";
    case "waiting":
      return "Plutos is waiting for you";
    case "done":
      return plain(t) ? "Here's your answer" : "Done";
    case "stopped":
      return "Stopped";
    case "lost":
      return plain(t) ? "No answer came back" : "This phone lost track of it";
    default:
      return "Plutos couldn't finish";
  }
}

export const questions = (s: AppState) => (s.questions.length > 1 ? `Plutos has ${s.questions.length} questions` : "Plutos has a question");

export function sky(scene: Scene, s: AppState): { title: string; sub?: string } {
  switch (scene.name) {
    case "off":
      return { title: "Can't reach your computer" };
    case "ask":
      return { title: "What should Plutos do?" };
    case "earlier":
      return { title: "Earlier" };
    case "phone":
      return { title: "This phone" };
    case "question":
      return { title: questions(s), sub: s.locked ? "Your computer is locked." : undefined };
    case "job":
      return { title: word(scene.job), sub: scene.job.status === "waiting" ? "At your computer." : undefined };
    case "end":
      return { title: word(scene.job) };
    case "rest":
      if (s.demo) return { title: "Nothing needs you", sub: "A pretend computer, to try things on." };
      if (s.conn !== "live") return { title: "Connecting to your computer" };
      // It keeps its questions to itself, so nobody here knows whether something waits.
      if (s.locked) return { title: "Your computer is locked", sub: "Unlock it to go on." };
      return { title: "Nothing needs you", sub: "Your computer is on." };
  }
}

/** The lines under a question, without the words its title already says. */
export function linesOf(q: { summary: string; details: string[] }): string[] {
  const at = q.summary.indexOf(": ");
  const title = q.summary.slice(at + 2);
  return q.details.map((d) => {
    const rest = at > 0 && d.startsWith(title) ? d.slice(title.length).replace(/^\./, "") : "";
    return /^\s+\S/.test(rest) ? rest.trim() : d;
  });
}

/** What came of a job, without the word the sky already says. */
export function said(t: Task): string {
  const result = t.result?.trim() ?? "";
  if (t.status === "lost") return result || "There's no news of how it went. Look at your computer to be sure.";
  const words = result.replace(/^(Done|Stopped)\.(\s+|$)/, "");
  return t.partly ? `${words} That was one part of what you asked. Ask again for the rest.`.trim() : words;
}

// --------------------------------------------------------------- what went on

export interface Row {
  key: string;
  text: string;
  /** What came of it, or who asked for it. */
  sub: string;
  at: number;
}

const MOST = 100;

const ended = (t: Task) => t.endedAt ?? t.at;

function rows(s: AppState, jobs: Task[]): Row[] {
  const mine = jobs.map((t) => ({ key: t.id, text: t.text, sub: said(t) || word(t), at: ended(t) }));
  // What a job of this phone's changed is in both lists: the job says it better.
  // Only the change itself tells that: two phones can have the same name.
  const told = new Set(s.tasks.map((t) => t.change).filter(Boolean));
  const theirs = s.earlier
    .filter((c) => !told.has(c.change))
    .map((c, i) => ({
      key: `e${i}-${c.at}`,
      text: c.text,
      sub: c.by === null ? "Changed at your computer" : `Asked from ${c.by}`,
      at: c.at,
    }));
  return [...mine, ...theirs].sort((a, b) => b.at - a.at);
}

/** This phone's jobs and the computer's changes, newest first, by day. */
export function earlier(s: AppState, now: number): { day: string; rows: Row[] }[] {
  const days: { day: string; rows: Row[] }[] = [];
  const jobs = s.tasks.filter((t) => !going(t));
  for (const r of rows(s, jobs).slice(0, MOST)) {
    const day = dayOf(r.at, now);
    const last = days.at(-1);
    if (last?.day === day) last.rows.push(r);
    else days.push({ day, rows: [r] });
  }
  return days;
}

/** The newest thing that happened and isn't on the screen already, for Home's last line. */
export function lastThing(s: AppState, now: number): { text: string; when: string } | null {
  const r = rows(s, s.tasks.filter((t) => t.away && !going(t)))[0];
  if (!r) return null;
  const day = dayOf(r.at, now);
  if (day !== "Today") return { text: r.text, when: day };
  const t = s.tasks.find((x) => x.id === r.key);
  const how = !t || t.status === "done" ? "Done" : t.status === "stopped" ? "Stopped" : t.status === "lost" ? "Lost track" : "Ended";
  return { text: r.text, when: `${how} at ${clock(r.at)}` };
}
