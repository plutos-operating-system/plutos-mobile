import { LinkClient, type ConnState } from "../../src/link/client";
import type { Incoming } from "../../src/link/protocol";
import { LinkError, RoomSocket } from "../../src/link/room";
import { rawStaticKey } from "../../src/noise/noise";

// A LinkClient that is already live over a stand-in channel; connect() is
// replaced so nothing touches the network.
function live() {
  const connect = jest.spyOn(LinkClient.prototype as unknown as { connect(): Promise<void> }, "connect").mockImplementation(async () => {});
  const states: ConnState[] = [];
  const statuses: object[] = [];
  const c = new LinkClient(
    { relay: "wss://relay.example", room: "00".repeat(16), computerKey: rawStaticKey(new Uint8Array(32).fill(2)).publicKey, key: rawStaticKey(new Uint8Array(32).fill(1)) },
    { onState: (s) => states.push(s), onHello() {}, onEvent() {}, onStatus: (s) => statuses.push(s) },
  );
  const sent: { id: number; req: { type: string } }[] = [];
  let reply: Incoming | null = null;
  const chan = {
    send: jest.fn((m: { id: number; req: { type: string } }) => sent.push(m)),
    close: jest.fn(),
    open: jest.fn(() => reply),
  };
  const inner = c as unknown as { chan: unknown; state: ConnState; onBytes(ch: unknown, b: Uint8Array): void };
  inner.chan = chan;
  inner.state = "live";
  /** The computer answers request `id`. */
  const answer = (id: number) => {
    reply = { kind: "res", id, res: { type: "status", data: { protocol: 1 } } } as Incoming;
    inner.onBytes(chan, new Uint8Array(1));
  };
  const receive = (m: Incoming) => {
    reply = m;
    inner.onBytes(chan, new Uint8Array(1));
  };
  return { c, chan, sent, states, statuses, connect, answer, receive };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("coming back after a while away", () => {
  it("asks for the status, and reconnects at once when no answer comes in 5 s", async () => {
    const { c, chan, sent, states, connect } = live();
    c.nudge(31_000);
    expect(sent).toEqual([{ id: expect.any(Number), req: { type: "status" } }]);
    await jest.advanceTimersByTimeAsync(4_900);
    expect(connect).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(200);
    expect(chan.close).toHaveBeenCalled();
    expect(states).toEqual(["offline"]);
    expect(connect).toHaveBeenCalledTimes(1);
  });

  it("keeps the connection when the computer answers", async () => {
    const { c, chan, sent, states, connect, answer } = live();
    c.nudge(60_000);
    answer(sent[0]!.id);
    await jest.advanceTimersByTimeAsync(10_000);
    expect(chan.close).not.toHaveBeenCalled();
    expect(states).toEqual([]);
    expect(connect).not.toHaveBeenCalled();
    expect(c.state).toBe("live");
  });

  it("keeps it too when the computer says that this was one question too many", async () => {
    const { c, chan, sent, states, receive } = live();
    c.nudge(60_000);
    receive({ kind: "refused", id: sent[0]!.id, why: "Slow down: too many requests this minute." });
    await jest.advanceTimersByTimeAsync(10_000);
    expect(chan.close).not.toHaveBeenCalled();
    expect(states).toEqual([]);
  });

  it("doesn't check after a short time away, or twice at once", async () => {
    const { c, sent } = live();
    c.nudge(0);
    c.nudge(30_000);
    expect(sent).toEqual([]);
    c.nudge(40_000);
    c.nudge(40_000);
    expect(sent).toHaveLength(1);
  });

  it("an offline client connects now, however long it was away", () => {
    const { c, connect } = live();
    (c as unknown as { state: ConnState }).state = "offline";
    c.nudge(0);
    expect(connect).toHaveBeenCalledTimes(1);
  });

  it("does nothing after a stop that came while it waited", async () => {
    const { c, connect } = live();
    c.nudge(31_000);
    c.stop();
    await jest.advanceTimersByTimeAsync(6_000);
    expect(connect).not.toHaveBeenCalled();
  });
});

// The computer's link says "revoked" to a phone that is removed there. It also says it to every phone when it ends,
// as at a shutdown. Then it's back later, and still knows this phone.
describe("a goodbye from the computer", () => {
  it("means that it's out of reach, whatever the reason, and the phone goes on trying", async () => {
    const { chan, states, connect, receive } = live();
    receive({ kind: "ev", ev: { type: "revoked" } });
    expect(chan.close).toHaveBeenCalled();
    expect(states).toEqual(["unreachable"]);
    await jest.advanceTimersByTimeAsync(1_001);
    expect(connect).toHaveBeenCalledTimes(1);
  });
  it("stays that way until the computer answers again", async () => {
    const { states, connect, receive } = live();
    connect.mockRestore();
    const sock = { send: jest.fn(), close: jest.fn(), next: jest.fn(() => Promise.reject(new LinkError("no-reply", "No answer."))) };
    jest.spyOn(RoomSocket, "open").mockResolvedValue(sock as unknown as RoomSocket);
    receive({ kind: "ev", ev: { type: "revoked" } });
    await jest.advanceTimersByTimeAsync(20_000);
    expect(sock.next.mock.calls.length).toBeGreaterThan(2);
    expect(states).toEqual(["unreachable"]);
  });
});

describe("what a phone hears right after it connects", () => {
  it("subscribes, and passes on what the computer then says about itself", async () => {
    const { sent, statuses, receive } = live();
    receive({ kind: "hello", hello: { protocol: 2, name: "PC", level: "view_and_approve" } });
    expect(sent).toEqual([{ id: expect.any(Number), req: { type: "subscribe" } }]);
    receive({ kind: "res", id: sent[0]!.id, res: { type: "status", data: { protocol: 6, screen_session: true } } });
    await jest.advanceTimersByTimeAsync(0);
    expect(statuses).toEqual([{ protocol: 6, screen_session: true }]);
  });
});

describe("the number of a request", () => {
  // The computer may still answer what the app asked before it was closed. That answer must not fit a new request.
  it("starts somewhere else each time the app starts, and stays a whole number the computer can read", () => {
    const first = Array.from({ length: 20 }, () => {
      const { c, sent } = live();
      c.request({ type: "status" }).catch(() => {});
      c.request({ type: "status" }).catch(() => {});
      expect(sent[1]!.id).toBe(sent[0]!.id + 1);
      return sent[0]!.id;
    });
    expect(new Set(first).size).toBe(20);
    for (const id of first) {
      expect(Number.isSafeInteger(id) && id > 0).toBe(true);
      expect(JSON.stringify(id)).toMatch(/^\d+$/);
    }
  });
});

describe("an answer that doesn't come", () => {
  it("is lost when the request was sent: the computer may still have done it", async () => {
    const { c } = live();
    const cut = c.request({ type: "ask", text: "x" });
    (c as unknown as { drop(why: string): void }).drop("The connection dropped.");
    expect(await cut).toEqual({ ok: false, why: "The connection dropped.", lost: true });
    const slow = live().c.request({ type: "ask", text: "x" }, 1000);
    await jest.advanceTimersByTimeAsync(1001);
    expect(await slow).toEqual({ ok: false, why: "Your computer didn't answer in time.", lost: true });
  });
  // The link answers everything within two minutes, if only to say that Plutos doesn't.
  it("means that the connection is dead, once the link's own two minutes are over", async () => {
    const { c, chan, states, connect } = live();
    const asked = c.request({ type: "ask", text: "x" });
    await jest.advanceTimersByTimeAsync(125_000);
    expect(states).toEqual([]);
    await jest.advanceTimersByTimeAsync(5_001);
    expect(await asked).toEqual({ ok: false, why: "Your computer didn't answer in time.", lost: true });
    expect(chan.close).toHaveBeenCalled();
    expect(states).toEqual(["offline"]);
    await jest.advanceTimersByTimeAsync(1_001);
    expect(connect).toHaveBeenCalledTimes(1);
  });
  it("within a shorter time of its own says nothing yet about the connection", async () => {
    const { c, chan, states } = live();
    const asked = c.request({ type: "status" }, 5_000);
    await jest.advanceTimersByTimeAsync(5_001);
    expect(await asked).toMatchObject({ ok: false, lost: true });
    expect(chan.close).not.toHaveBeenCalled();
    expect(states).toEqual([]);
  });
  // The link waits two minutes for Plutos, which may go on with it all the same.
  it("is lost too when the link gave up waiting for it, and only then", async () => {
    const { c, sent, receive } = live();
    const ask = async (why: string) => {
      const a = c.request({ type: "ask", text: "x" });
      receive({ kind: "refused", id: sent.at(-1)!.id, why });
      return a;
    };
    expect(await ask("The assistant isn't answering right now.")).toEqual({ ok: false, why: "The assistant isn't answering right now.", lost: true });
    expect(await ask("Too many things are running at once.")).toEqual({ ok: false, why: "Too many things are running at once." });
  });
  it("isn't when it was never sent", async () => {
    const { c } = live();
    (c as unknown as { chan: unknown }).chan = null;
    expect(await c.request({ type: "ask", text: "x" })).toEqual({ ok: false, why: "Not connected to your computer." });
  });
});
