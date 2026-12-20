// A job the phone asked for, or one it sees running on the computer.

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

/** Not ended yet. */
export const going = (t: Task) => t.status === "working" || t.status === "waiting";
