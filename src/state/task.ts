// A job the phone asked for, or one it sees running on the computer.

/** "lost": this phone has no news of it. It may have ended, or wait at the computer. */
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
  /** The question this job waits for, or waited for. */
  question?: string;
  /** The computer did, or asked for, only one part of what was asked. */
  partly?: boolean;
  /** What it changed, as the computer's own list has it. */
  change?: string;
  /** Stop was pressed, and the computer hasn't stopped yet. */
  stopping?: boolean;
  /** Why the last Stop didn't work. */
  stopError?: string;
  /** Ended and put away: no longer on Home, still in Earlier. */
  away?: boolean;
}

/** Not ended yet. */
export const going = (t: Task) => t.status === "working" || t.status === "waiting";

/** The job on the computer's screen, which Stop stops. One whose own question is still open hasn't begun. */
export const onScreen = (s: { tasks: Task[]; questions: { id: string }[] }): Task | undefined =>
  s.tasks.filter((t) => t.mode !== "ask" && going(t) && !s.questions.some((q) => q.id === t.question)).at(-1);
