// Made-up app state for the screen tests: the screens get a stand-in App whose
// actions only record that they were called. The words are the real ones: the
// demo's job, and sentences the computer sends.
import type { App, AppState, Question, Task } from "../../src/state/app";

export const T0 = new Date("2026-12-14T10:00:00Z").getTime();
const MIN = 60_000;

export const base: AppState = {
  boot: { name: "main" },
  conn: "live",
  computerName: "Dell XPS",
  level: "view_and_approve",
  protocol: 2,
  locked: false,
  tasks: [],
  questions: [],
  shot: { status: "none" },
  earlier: [],
  paired: { at: T0 - 4 * 24 * 60 * MIN, as: "Asha's phone" },
  phoneName: "Pixel 8",
  pushEnabled: false,
  demo: false,
};

export const steps = [
  { n: 1, text: "Looking in Downloads", done: true },
  { n: 2, text: "Found 6 bills", done: true },
  { n: 3, text: "Making a Bills folder", done: false },
];

export const job = (over: Partial<Task> = {}): Task => ({ id: "t1", text: "Put my bills in one folder", at: T0 - 2 * MIN, mode: "do", status: "working", steps: [], ...over });
export const ended = (over: Partial<Task> = {}): Task =>
  job({ status: "done", result: "Done. Your 6 bills are in the Bills folder.", endedAt: T0 - MIN, steps: steps.map((s) => ({ ...s, done: true })), ...over });
export const question = (over: Partial<Question> = {}): Question => ({
  id: "q1",
  summary: "Move 6 bills into one folder?",
  details: ["Electricity.pdf", "Water.pdf", "Internet.pdf", "and 3 more"],
  approveLabel: "Move them",
  where: "device",
  deadline: T0 + 7 * MIN + 30_000,
  ...over,
});
/** The question before every job on the screen, in the computer's own words. */
export const startQuestion = (goal = "Put my bills in one folder") =>
  question({
    id: "start",
    summary: `Use your computer to: ${goal}`,
    details: [
      `${goal}. I'll look at your screen, then work towards this step by step. You can stop me any time.`,
      "This uses a cloud model. It will see your screen (with passwords hidden).",
      "about ₹8–15 for this task",
    ],
    approveLabel: "Start",
    where: "cloud",
    deadline: T0 + 9 * MIN + 50_000,
  });
const second = question({ id: "q2", summary: "Send the holiday budget to Sam?", details: [], approveLabel: "Send", where: "cloud", deadline: T0 + 45_000 });
const picture = { status: "ready", url: "data:image/jpeg;base64,AAAA", at: T0 - 12_000, width: 720, height: 450 } as const;

export const states: Record<string, Partial<AppState>> = {
  welcome: { boot: { name: "welcome" } },
  "welcome-bad-code": { boot: { name: "welcome", problem: "unreadable" } },
  invite: { boot: { name: "invite" } },
  "invite-replaces": { boot: { name: "invite", replaces: "Dell XPS" } },
  "pairing-connecting": { boot: { name: "pairing", stage: "connecting" } },
  "pairing-code": { boot: { name: "pairing", stage: "code", code: "4821", computer: "Dell XPS" } },
  "pair-failed": {
    boot: { name: "pair-failed", reason: "The computer didn't answer. The code may have expired (it lasts 5 minutes) or already been used. Make a new one on your computer.", again: false },
  },
  removed: { conn: "removed" },
  rest: { shot: picture, earlier: [{ at: T0 - 100 * MIN, text: "Set brightness to 80%", by: null }] },
  "rest-empty": {},
  locked: { locked: true, shot: picture, earlier: [{ at: T0 - 100 * MIN, text: "Set brightness to 80%", by: null }] },
  connecting: { conn: "connecting" },
  unreachable: { conn: "unreachable" },
  "look-only": { level: "view_only" },
  working: { tasks: [job({ steps })], shot: picture },
  "working-real": { tasks: [job({ steps: [{ n: 4, text: "I'm working on it.", done: false }] })], shot: picture },
  stopping: { tasks: [job({ steps, stopping: true })], shot: picture },
  "stop-failed": { tasks: [job({ steps, stopError: "It may still be running. Your computer didn't answer in time." })], shot: picture },
  paused: { tasks: [job({ status: "waiting", steps, result: "You moved the mouse, so I paused. Press Resume to carry on." })] },
  start: { tasks: [job({ status: "waiting", question: "start" })], questions: [startQuestion()] },
  question: { tasks: [job({ steps })], questions: [question()] },
  "question-asked": { tasks: [job({ mode: "ask", status: "waiting", question: "q1" })], questions: [question()] },
  "questions-two": { questions: [question(), second] },
  "question-locked": {
    locked: true,
    tasks: [job({ mode: "ask", status: "waiting", question: "q1" })],
    questions: [question({ error: "Your computer is locked. Unlock it first, then answer." })],
  },
  "question-look-only": { level: "view_only", questions: [question()] },
  done: { tasks: [ended()], shot: picture },
  partly: { tasks: [ended({ mode: "ask", question: "q1", partly: true, steps: [], result: "Moved 6 files to Bills." })], shot: picture },
  stopped: { tasks: [ended({ status: "stopped", result: "Stopped. Nothing was moved." })], shot: picture },
  failed: { tasks: [ended({ status: "failed", result: "I stopped because you've reached your spending limit for cloud AI." })] },
  answer: { tasks: [ended({ text: "When is my electricity bill due?", mode: "ask", steps: [], result: "On 28 December. I read it in Electricity.pdf, in your Downloads folder." })] },
  lost: { tasks: [ended({ status: "lost", result: undefined, steps })], shot: picture },
  demo: { demo: true, computerName: "Demo computer", paired: null },
};

const ACTIONS = [
  "init",
  "setPhoneName",
  "startPairing",
  "cancelPairing",
  "codesDiffer",
  "retryPairing",
  "dismissPairFailure",
  "forget",
  "sendTask",
  "stopTask",
  "answer",
  "putAway",
  "watch",
  "loadEarlier",
  "refreshScreen",
  "useScannedLink",
  "startDemo",
  "leaveDemo",
  "wake",
  "sleep",
] as const;

export type FakeApp = { [K in (typeof ACTIONS)[number]]: jest.Mock };

/** A stand-in App over `state`; `set` changes the state like the real store does. */
export function fake(over: Partial<AppState> = {}) {
  let state: AppState = { ...base, ...over };
  const listeners = new Set<() => void>();
  const mocks = Object.fromEntries(ACTIONS.map((a) => [a, jest.fn(async () => {})])) as unknown as FakeApp;
  const app = {
    ...mocks,
    get: () => state,
    subscribe: (f: () => void) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
  };
  return {
    app: app as unknown as App,
    calls: mocks,
    get state() {
      return state;
    },
    set(p: Partial<AppState>) {
      state = { ...state, ...p };
      listeners.forEach((f) => f());
    },
  };
}
