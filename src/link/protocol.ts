// Application messages (link protocol, sections 3 and 4): one JSON object per
// message, a counter `n` strictly increasing per direction per connection.
import type { Level } from "./keystore";
export type { Level };

/** The ten requests a phone may send. Anything else is refused by the computer. */
export type Request =
  | { type: "ask"; text: string }
  | { type: "do"; goal: string }
  | { type: "stop" }
  | { type: "status" }
  | { type: "pending" }
  | { type: "approve"; id: string; sig: string }
  | { type: "decline"; id: string; sig: string }
  | { type: "history" }
  | { type: "subscribe" }
  | { type: "snapshot" };

export const REQUEST_TYPES = ["ask", "do", "stop", "status", "pending", "approve", "decline", "history", "subscribe", "snapshot"] as const;

export type Place = "device" | "cloud" | null | undefined;

export interface PendingQuestion {
  id: string;
  summary: string;
  details?: string[];
  approve_label?: string | null;
  where?: Place;
}

/** What the computer answers a request with (agentd's Response, filtered). */
export type Res =
  | { type: "done"; data: { message: string; where?: Place; change_id?: string } }
  /** `not_run`: other things asked for at the same time. The computer drops them. */
  | { type: "needs_approval"; data: PendingQuestion & { not_run?: string[] } }
  | { type: "refused"; data: { message: string } }
  | { type: "error"; data: { message: string } }
  | { type: "session"; data: SessionView }
  | { type: "pending"; data: PendingQuestion[] }
  | { type: "history"; data: { at_unix: number; summary: string; by?: string | null; change_id?: string | null }[] }
  | { type: "status"; data: Status }
  | { type: "snapshot"; data: { width: number; height: number; jpeg_base64: string } };

/** What the computer says about itself. */
export interface Status {
  protocol: number;
  version?: string;
  locked?: boolean;
  /** Plutos uses a cloud model. A job on the screen that does counts from start to end. Left out when it doesn't. */
  cloud_in_use?: boolean;
  /** Something is using the screen. Left out when nothing is; before protocol 6, or by a link before version 3, never said. */
  screen_session?: boolean;
}

export type SessionPhase = "starting" | "running" | "paused" | "handed_over" | "done" | "gave_up" | "stopped" | "limit_reached";

export interface SessionView {
  phase: SessionPhase;
  text: string;
  step: number;
}

export type Ev =
  | { type: "progress"; data: { phase: SessionPhase; step: number; text: string } }
  /** Follows every `progress`, with the same news. */
  | { type: "session"; data: SessionView }
  | { type: "question"; data: PendingQuestion & { expires_in_secs: number } }
  /** After a yes to a change this comes only when the change is done. */
  | { type: "question_closed"; data: { id: string; how: "approved" | "declined" | "expired" | "failed" | string } }
  /** Plutos started again, or had more news than it could send. */
  | { type: "status"; data: Status }
  /** The computer ends the connection: it removed this phone, or shuts down. */
  | { type: "revoked" };

export interface Hello {
  protocol: number;
  name: string;
  level: Level;
}

export interface Paired {
  protocol: number;
  name: string;
  room: string;
  level: Level;
}

/** A message from the computer, after its shape has been checked. */
export type Incoming =
  | { kind: "hello"; hello: Hello }
  | { kind: "paired"; paired: Paired }
  | { kind: "res"; id: number; res: Res }
  | { kind: "refused"; id: number | null; why: string }
  | { kind: "ev"; ev: Ev }
  | { kind: "unknown" };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Reads a computer message. Unknown shapes are `unknown`, never guessed at. */
export function readIncoming(v: unknown): Incoming {
  if (!isObj(v)) return { kind: "unknown" };
  if (isObj(v.hello) && typeof v.hello.name === "string") {
    const h = v.hello;
    return { kind: "hello", hello: { protocol: Number(h.protocol) || 1, name: h.name as string, level: h.level === "view_only" ? "view_only" : "view_and_approve" } };
  }
  if (isObj(v.paired) && typeof v.paired.room === "string") {
    const p = v.paired;
    return { kind: "paired", paired: { protocol: Number(p.protocol) || 1, name: String(p.name ?? ""), room: p.room as string, level: p.level === "view_only" ? "view_only" : "view_and_approve" } };
  }
  if (typeof v.refused === "string") return { kind: "refused", id: typeof v.id === "number" ? v.id : null, why: v.refused };
  if (isObj(v.res) && typeof v.id === "number") return { kind: "res", id: v.id, res: v.res as unknown as Res };
  if (isObj(v.ev) && typeof v.ev.type === "string") return { kind: "ev", ev: v.ev as unknown as Ev };
  return { kind: "unknown" };
}
