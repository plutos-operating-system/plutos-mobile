// The phone's ordinary connection (IK) to its computer, with reconnecting.
//
//   connecting -> live            (handshake answered, hello received)
//   live -> offline               (the socket dropped: retry with backoff)
//   connecting -> unreachable     (no answer after a few tries: the computer
//                                  may be off, or this phone may have been
//                                  removed. The computer says nothing to a key
//                                  it does not know, so the two look the same.)
//   live -> unreachable           (the computer said goodbye: `revoked`. It
//                                  says that to a phone it removes, and to
//                                  every phone when it shuts down, so here too
//                                  the two look the same.)
//
// Whatever happened, the phone goes on trying: a computer that still knows it
// answers again.
import { Handshake, IK, prologue, type StaticKey } from "../noise/noise";
import { SecureChannel } from "./channel";
import { unhex } from "./bytes";
import { handshakeFrame, KIND_IK, parseFrame } from "./frame";
import type { Ev, Hello, Incoming, Request, Res, Status } from "./protocol";
import { LinkError, RoomSocket } from "./room";

export type ConnState = "connecting" | "live" | "offline" | "unreachable";

export interface ClientConfig {
  relay: string;
  room: string; // hex
  computerKey: Uint8Array;
  key: StaticKey;
  WS?: typeof WebSocket;
  /** Wait for the handshake reply. */
  replyMs?: number;
  /** Reconnect delays, in ms; the last repeats. */
  backoff?: number[];
  /** Tries without any answer before "unreachable". */
  unreachableAfter?: number;
  /** One request's wait for its answer. */
  requestMs?: number;
}

export interface ClientEvents {
  onState(state: ConnState): void;
  onHello(hello: Hello): void;
  onEvent(ev: Ev): void;
  /** Right after each hello: how the computer is. The questions still open follow, as events. */
  onStatus?(status: Status): void;
}

/** `lost`: the request was sent but no answer came, so the computer may still have done it, or be at it. */
export type Answer = { ok: true; res: Res } | { ok: false; why: string; lost?: boolean };

/** The link's line when Plutos took the request and hasn't answered for two minutes. It may go on with it. */
const NO_ANSWER_YET = "The assistant isn't answering right now.";
/** Away longer than this, a live connection may be dead without knowing it. */
export const STALE_AFTER_MS = 30_000;
/** How long the check after coming back waits for its answer. */
export const CHECK_MS = 5_000;

export class LinkClient {
  state: ConnState = "connecting";
  private chan: SecureChannel | null = null;
  // An answer to what the app asked before it was last closed may still come: it must not fit a new request.
  private nextId = 1 + Math.floor(Math.random() * 2 ** 40);
  private pending = new Map<number, { resolve: (a: Answer) => void; timer: ReturnType<typeof setTimeout> }>();
  private stopped = false;
  private tries = 0;
  private silent = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private checking = false;

  constructor(
    private readonly cfg: ClientConfig,
    private readonly ev: ClientEvents,
  ) {}

  start() {
    this.stopped = false;
    this.connect().catch(() => {});
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.drop("The connection was closed.");
  }

  /**
   * Try now (the page came back to the front, or the network returned).
   * `awayMs` is how long the app was in the background: after a long time away
   * a "live" socket may be half dead (the phone slept, the network changed), so
   * ask the computer for its status and start over if it doesn't answer. The same
   * when the relay says that the computer left: it keeps this phone's line open.
   */
  nudge(awayMs = 0) {
    if (this.stopped || this.running) return;
    if (this.state === "live") {
      if (awayMs > STALE_AFTER_MS) this.check().catch(() => {});
      return;
    }
    if (this.timer) clearTimeout(this.timer);
    this.connect().catch(() => {});
  }

  private async check() {
    const chan = this.chan;
    if (this.checking || !chan) return;
    this.checking = true;
    try {
      const a = await this.request({ type: "status" }, CHECK_MS);
      // Any answer will do, even that this was one question too many.
      if (a.ok || !a.lost || chan !== this.chan || this.stopped) return;
      // No answer: drop this socket and connect again now.
      this.drop("The connection dropped.");
      if (this.timer) clearTimeout(this.timer);
      this.set("offline");
      this.connect().catch(() => {});
    } finally {
      this.checking = false;
    }
  }

  private set(state: ConnState) {
    if (this.state === state) return;
    this.state = state;
    this.ev.onState(state);
  }

  private drop(why: string) {
    const c = this.chan;
    this.chan = null;
    c?.close();
    for (const [id, p] of this.pending) {
      clearTimeout(p.timer);
      p.resolve({ ok: false, why, lost: true });
      this.pending.delete(id);
    }
  }

  private retry() {
    if (this.stopped) return;
    const b = this.cfg.backoff ?? [1000, 2000, 5000, 10_000, 30_000];
    const delay = b[Math.min(this.tries, b.length - 1)] ?? 30_000;
    this.tries += 1;
    this.timer = setTimeout(() => this.connect().catch(() => {}), delay);
  }

  private async connect() {
    if (this.running || this.stopped) return;
    this.running = true;
    if (this.state !== "unreachable") this.set(this.state === "live" ? "offline" : "connecting");
    let sock: RoomSocket | null = null;
    try {
      const room = unhex(this.cfg.room, 16);
      if (!room) throw new LinkError("protocol", "Bad room.");
      sock = await RoomSocket.open(this.cfg.relay, room, { WS: this.cfg.WS });
      const hs = new Handshake(IK, { s: this.cfg.key, rs: this.cfg.computerKey, prologue: prologue(room) });
      sock.send(handshakeFrame(KIND_IK, 1, await hs.writeMessage()));
      let reply: Uint8Array;
      for (;;) {
        reply = await sock.next(this.cfg.replyMs ?? 8000);
        if (parseFrame(reply)?.type === "handshake") break;
      }
      const f = parseFrame(reply);
      if (!f || f.type !== "handshake" || f.step !== 2) throw new LinkError("protocol", "Unexpected reply.");
      await hs.readMessage(f.noise);
      const chan = new SecureChannel(sock, hs.split());
      this.chan = chan;
      this.silent = 0;
      this.tries = 0;
      sock.listen(
        (b) => this.onBytes(chan, b),
        () => this.onClosed(chan),
        () => this.check().catch(() => {}),
      );
      // The computer's hello arrives as the first message; `live` is set there.
    } catch (e) {
      sock?.close();
      this.running = false;
      const silent = e instanceof LinkError && e.reason === "no-reply";
      if (silent) this.silent += 1;
      if (this.silent >= (this.cfg.unreachableAfter ?? 3)) this.set("unreachable");
      else if (this.state !== "unreachable") this.set(silent ? "connecting" : "offline");
      this.retry();
      return;
    }
    this.running = false;
  }

  private onBytes(chan: SecureChannel, bytes: Uint8Array) {
    if (chan !== this.chan) return;
    let m: Incoming | null;
    try {
      m = chan.open(bytes);
    } catch {
      // Out of step or unreadable: start over with a fresh connection.
      this.onClosed(chan);
      chan.close();
      return;
    }
    if (!m) return;
    switch (m.kind) {
      case "hello":
        this.set("live");
        this.ev.onHello(m.hello);
        // Events only flow after the phone asks for them.
        this.request({ type: "subscribe" })
          .then((a) => a.ok && a.res.type === "status" && this.ev.onStatus?.(a.res.data))
          .catch(() => {});
        break;
      case "res": {
        const p = this.pending.get(m.id);
        if (p) {
          clearTimeout(p.timer);
          this.pending.delete(m.id);
          p.resolve({ ok: true, res: m.res });
        }
        break;
      }
      case "refused": {
        const p = m.id === null ? undefined : this.pending.get(m.id);
        if (p && m.id !== null) {
          clearTimeout(p.timer);
          this.pending.delete(m.id);
          p.resolve({ ok: false, why: m.why, ...(m.why === NO_ANSWER_YET && { lost: true }) });
        }
        break;
      }
      case "ev":
        if (m.ev.type === "revoked") {
          this.drop("Your computer ended the connection.");
          this.set("unreachable");
          this.retry();
        } else {
          this.ev.onEvent(m.ev);
        }
        break;
      default:
        break;
    }
  }

  private onClosed(chan: SecureChannel) {
    if (chan !== this.chan) return;
    this.drop("The connection dropped.");
    this.set("offline");
    this.retry();
  }

  /** Sends a request and waits for the answer that carries its id. */
  request(req: Request, ms?: number): Promise<Answer> {
    const chan = this.chan;
    if (!chan) return Promise.resolve({ ok: false, why: "Not connected to your computer." });
    const id = this.nextId++;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve({ ok: false, why: "Your computer didn't answer in time.", lost: true });
        // Its link answers everything within two minutes, so nobody is at the other end any more.
        if (ms === undefined) this.onClosed(chan);
      }, ms ?? this.cfg.requestMs ?? 130_000);
      this.pending.set(id, { resolve, timer });
      try {
        chan.send({ id, req });
      } catch {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve({ ok: false, why: "Not connected to your computer." });
      }
    });
  }
}

