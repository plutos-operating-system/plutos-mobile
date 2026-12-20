jest.mock("react-native-keychain", () => ({}));
jest.mock("../../src/link/pairing", () => ({ ...jest.requireActual("../../src/link/pairing"), pair: jest.fn() }));
jest.mock("react-native-device-info", () => ({ getDeviceName: async () => "Test phone" }));

import { App, type Deps } from "../../src/state/app";
import { LinkError } from "../../src/link/room";
import { pair } from "../../src/link/pairing";
import type { Ev, Request } from "../../src/link/protocol";
import type { Answer, ClientEvents } from "../../src/link/client";
import type { PairingRecord } from "../../src/link/keystore";

function deps(over: Partial<Deps> = {}): Deps & { clock: { t: number } } {
  const clock = { t: 1_000_000 };
  return {
    load: async () => null,
    save: async () => {},
    forget: async () => {},
    now: () => clock.t,
    deviceName: async () => "Test phone",
    approvalKey: {
      create: async () => "",
      sign: async () => ({ ok: false, error: "unavailable" }),
      remove: async () => {},
    },
    clock,
    ...over,
  };
}

const emit = (app: App, ev: Ev) => (app as unknown as { onEvent(e: Ev): void }).onEvent(ev);
const room = "00112233445566778899aabbccddeeff";
const link = `#v=1&r=${room}&k=${"a".repeat(64)}&s=${"b".repeat(64)}&u=wss%3A%2F%2Frelay.example`;

describe("starting", () => {
  it("shows the welcome screen when nothing is paired", async () => {
    const app = new App(deps());
    await app.init();
    expect(app.get().boot).toEqual({ name: "welcome" });
  });
  it("goes back to welcome, and forgets, when the stored record is damaged", async () => {
    const rec = { version: 2, linkKey: "x", approvalKey: "", computerKey: "A".repeat(43) + "=", room, relay: "wss://r", computerName: "PC", level: "view_only", pairedAt: 0 } as const;
    const forget = jest.fn(async () => {});
    const app = new App(deps({ load: async () => ({ ...rec }), forget }));
    await app.init();
    expect(app.get().boot).toEqual({ name: "welcome" });
    expect(forget).toHaveBeenCalled();
  });
  it.each([
    ["a room that isn't 16 bytes of hex", { room: "not-a-room" }],
    ["a relay that isn't an allowed address", { relay: "http://relay.example" }],
    ["a relay that doesn't parse", { relay: "nope" }],
  ])("goes back to welcome, and forgets, with %s", async (_name, bad) => {
    const rec = { version: 2, linkKey: "A".repeat(43) + "=", approvalKey: "", computerKey: "A".repeat(43) + "=", room, relay: "wss://r", computerName: "PC", level: "view_only", pairedAt: 0, ...bad } as const;
    const forget = jest.fn(async () => {});
    const connection = jest.fn();
    const app = new App(deps({ load: async () => ({ ...rec }), forget, connection }));
    await app.init();
    expect(app.get().boot).toEqual({ name: "welcome" });
    expect(forget).toHaveBeenCalled();
    expect(connection).not.toHaveBeenCalled();
  });
  it("connects with a good stored record", async () => {
    const rec = { version: 2, linkKey: "A".repeat(43) + "=", approvalKey: "", computerKey: "A".repeat(43) + "=", room, relay: "wss://r", computerName: "PC", level: "view_only", pairedAt: 0 } as const;
    const forget = jest.fn(async () => {});
    const start = jest.fn();
    const connection = jest.fn(() => ({ start, stop() {}, nudge() {}, request: async () => ({ ok: false as const, why: "x" }), state: "connecting" as const }));
    const app = new App(deps({ load: async () => ({ ...rec }), forget, connection }));
    await app.init();
    expect(app.get().boot).toEqual({ name: "main" });
    expect(start).toHaveBeenCalled();
    expect(forget).not.toHaveBeenCalled();
    app.dispose();
  });
  it("takes a scanned link, with or without the address in front", () => {
    const app = new App(deps());
    app.useScannedLink(`https://phone.example/pair${link}`);
    expect(app.get().boot).toEqual({ name: "invite", replaces: undefined });
    const bare = new App(deps());
    bare.useScannedLink(link);
    expect(bare.get().boot.name).toBe("invite");
  });
  it("says so when the scanned text can't be read", () => {
    const other = new App(deps());
    other.useScannedLink("hello");
    expect(other.get().boot).toEqual({ name: "welcome", problem: "unreadable" });
    const broken = new App(deps());
    broken.useScannedLink("https://x/pair#v=1&r=zz");
    expect(broken.get().boot).toEqual({ name: "welcome", problem: "unreadable" });
  });
  it("starts demo off and names the phone from the device", async () => {
    const app = new App(deps());
    expect(app.get().demo).toBe(false);
    await app.init();
    expect(app.get().phoneName).toBe("Test phone");
  });
});

describe("steps from the computer", () => {
  it("a screen task shows each step, marks earlier ones done, and finishes", () => {
    const app = new App(deps());
    (app as unknown as { set(p: object): void }).set({ tasks: [{ id: "t1", text: "x", at: 0, mode: "do", status: "working", steps: [] }] });
    emit(app, { type: "progress", data: { phase: "running", step: 1, text: "Opening settings" } });
    emit(app, { type: "progress", data: { phase: "running", step: 2, text: "Finding the page" } });
    let t = app.get().tasks[0]!;
    expect(t.steps).toEqual([
      { n: 1, text: "Opening settings", done: true },
      { n: 2, text: "Finding the page", done: false },
    ]);
    // The same step with new words updates it in place.
    emit(app, { type: "progress", data: { phase: "running", step: 2, text: "Finding the Wi-Fi page" } });
    expect(app.get().tasks[0]!.steps[1]!.text).toBe("Finding the Wi-Fi page");
    emit(app, { type: "progress", data: { phase: "done", step: 2, text: "All done" } });
    t = app.get().tasks[0]!;
    expect(t.status).toBe("done");
    expect(t.steps.every((s) => s.done)).toBe(true);
    expect(t.result).toBe("All done");
  });
  it("shows what was started on the computer, and ignores a finish with nothing running", () => {
    const app = new App(deps());
    emit(app, { type: "progress", data: { phase: "done", step: 0, text: "" } });
    expect(app.get().tasks).toHaveLength(0);
    emit(app, { type: "progress", data: { phase: "running", step: 1, text: "Opening a file" } });
    expect(app.get().tasks[0]).toMatchObject({ mode: "computer", status: "working", text: "A job on your computer" });
  });
  it("gave up, stopped and the limit are told plainly", () => {
    for (const [phase, status] of [["gave_up", "failed"], ["stopped", "stopped"], ["limit_reached", "failed"]] as const) {
      const app = new App(deps());
      emit(app, { type: "progress", data: { phase: "running", step: 1, text: "a" } });
      emit(app, { type: "progress", data: { phase, step: 1, text: "" } });
      expect(app.get().tasks[0]!.status).toBe(status);
      expect(app.get().tasks[0]!.result).toBeTruthy();
    }
  });
});

describe("questions", () => {
  const q = { id: "q1", summary: "Delete 5 files?", details: ["a"], approve_label: "Delete", where: "device" as const, expires_in_secs: 600 };
  it("opens with the computer's own wording, and closes when answered anywhere", () => {
    const d = deps();
    const app = new App(d);
    emit(app, { type: "question", data: q });
    expect(app.get().questions[0]).toMatchObject({ id: "q1", approveLabel: "Delete", where: "device", deadline: d.clock.t + 600_000 });
    emit(app, { type: "question", data: { ...q, summary: "Delete 5 files? (updated)" } });
    expect(app.get().questions).toHaveLength(1);
    emit(app, { type: "question_closed", data: { id: "q1", how: "approved" } });
    expect(app.get().questions).toHaveLength(0);
  });
  it("falls back to 'Do it' and drops a question after its ten minutes", () => {
    jest.useFakeTimers();
    const d = deps();
    const app = new App(d);
    emit(app, { type: "question", data: { id: "q2", summary: "Sure?", expires_in_secs: 5 } });
    expect(app.get().questions[0]!.approveLabel).toBe("Do it");
    d.clock.t += 6000;
    (app as unknown as { prune(): void }).prune();
    expect(app.get().questions).toHaveLength(0);
    jest.useRealTimers();
  });
});

describe("demo mode", () => {
  it("starts with a pretend computer and leaves without storing anything", async () => {
    const save = jest.fn(async () => {});
    const app = new App(deps({ save }));
    await app.init();
    app.startDemo();
    expect(app.get().demo).toBe(true);
    expect(app.get().boot.name).toBe("main");
    expect(app.get().computerName).toBe("Demo computer");
    await app.leaveDemo();
    expect(app.get().demo).toBe(false);
    expect(app.get().boot).toEqual({ name: "welcome" });
    expect(await app.deps.load()).toBeNull();
    expect(save).not.toHaveBeenCalled();
    app.dispose();
  });
  it("runs a demo task through to a question and shows the sample screen", async () => {
    jest.useFakeTimers();
    const app = new App(deps());
    await app.init();
    app.startDemo();
    await app.sendTask("tidy my Downloads folder", "do");
    jest.advanceTimersByTime(3 * 1200);
    expect(app.get().tasks[0]!.steps.length).toBe(3);
    expect(app.get().questions[0]!.summary).toBe("Delete 5 files?");
    await app.refreshScreen();
    expect(app.get().shot.status).toBe("ready");
    await app.answer(app.get().questions[0]!.id, true);
    expect(app.get().questions).toEqual([]);
    expect(app.get().tasks[0]!.status).toBe("done");
    app.dispose();
    jest.useRealTimers();
  });
});

describe("answering with the approval key", () => {
  const q = { id: "11111111-2222-3333-4444-555555555555", summary: "Delete 5 files?", expires_in_secs: 600 };
  const rec = { version: 2, linkKey: "x", approvalKey: "AA==", computerKey: "A".repeat(43) + "=", room, relay: "wss://r", computerName: "PC", level: "view_and_approve", pairedAt: 0 } as const;
  type Sign = (m: string, r: string) => Promise<{ ok: true; sig: string } | { ok: false; error: "cancelled" | "invalidated" | "unavailable" }>;
  function setup(sign: Sign) {
    const request = jest.fn(async () => ({ ok: true as const, res: { type: "done", data: { message: "ok" } } }));
    const d = deps({ approvalKey: { create: async () => "", sign, remove: async () => {} } });
    const app = new App(d);
    (app as unknown as { rec: unknown }).rec = { ...rec };
    (app as unknown as { client: unknown }).client = { request, start() {}, stop() {}, nudge() {}, state: "live" };
    (app as unknown as { set(p: object): void }).set({ conn: "live" });
    emit(app, { type: "question", data: q });
    return { app, request };
  }
  it("signs the answer for this room and question, and sends the signature", async () => {
    const sign = jest.fn<ReturnType<Sign>, Parameters<Sign>>(async () => ({ ok: true, sig: "SIG" }));
    const { app, request } = setup(sign);
    await app.answer(q.id, true);
    expect(sign).toHaveBeenCalledWith(`plutos-answer:v2:${room}:${q.id}:approve`, "Delete 5 files?");
    expect(request).toHaveBeenCalledWith({ type: "approve", id: q.id, sig: "SIG" });
    emit(app, { type: "question", data: q });
    await app.answer(q.id, false);
    expect(sign).toHaveBeenLastCalledWith(`plutos-answer:v2:${room}:${q.id}:decline`, "Delete 5 files?");
  });
  it("sends nothing and shows no error when the person cancels the prompt", async () => {
    const { app, request } = setup(async () => ({ ok: false, error: "cancelled" }));
    await app.answer(q.id, true);
    expect(request).not.toHaveBeenCalled();
    const got = app.get().questions[0]!;
    expect(got.busy).toBeUndefined();
    expect(got.error).toBeUndefined();
  });
  it("says to pair again when the fingerprint or face settings changed", async () => {
    const { app, request } = setup(async () => ({ ok: false, error: "invalidated" }));
    await app.answer(q.id, true);
    expect(request).not.toHaveBeenCalled();
    expect(app.get().questions[0]).toMatchObject({ error: "Your phone's security settings changed. Pair this phone again.", pairAgain: true });
    expect(app.get().questions[0]!.busy).toBeUndefined();
  });
  it("only the changed-settings error offers to pair again, and a new try clears it", async () => {
    let result: Awaited<ReturnType<Sign>> = { ok: false, error: "invalidated" };
    const { app } = setup(async () => result);
    await app.answer(q.id, true);
    expect(app.get().questions[0]!.pairAgain).toBe(true);
    result = { ok: false, error: "unavailable" };
    await app.answer(q.id, true);
    expect(app.get().questions[0]!.pairAgain).toBeUndefined();
  });
  it("says to try again when the key is unavailable", async () => {
    const { app } = setup(async () => ({ ok: false, error: "unavailable" }));
    await app.answer(q.id, true);
    expect(app.get().questions[0]).toMatchObject({ error: "Your phone couldn't confirm it's you. Try again." });
  });
  it("treats a sign that throws as unavailable and clears busy", async () => {
    const { app } = setup(async () => {
      throw new Error("boom");
    });
    await app.answer(q.id, true);
    expect(app.get().questions[0]).toMatchObject({ error: "Your phone couldn't confirm it's you. Try again." });
    expect(app.get().questions[0]!.busy).toBeUndefined();
  });
  it("doesn't ask for a fingerprint when there is no connection", async () => {
    const sign = jest.fn<ReturnType<Sign>, Parameters<Sign>>(async () => ({ ok: true, sig: "S" }));
    const { app } = setup(sign);
    (app as unknown as { client: unknown }).client = null;
    await app.answer(q.id, true);
    expect(sign).not.toHaveBeenCalled();
    expect(app.get().questions[0]).toMatchObject({ error: "Not connected to your computer." });
  });
  it.each(["connecting", "offline", "unreachable"] as const)("doesn't ask for a fingerprint while %s", async (conn) => {
    const sign = jest.fn<ReturnType<Sign>, Parameters<Sign>>(async () => ({ ok: true, sig: "S" }));
    const { app, request } = setup(sign);
    (app as unknown as { set(p: object): void }).set({ conn });
    await app.answer(q.id, true);
    expect(sign).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
    expect(app.get().questions[0]).toMatchObject({ error: "Not connected to your computer." });
    expect(app.get().questions[0]!.busy).toBeUndefined();
  });
  it("treats a prompt that never returns as unavailable after two minutes", async () => {
    jest.useFakeTimers();
    const { app, request } = setup(() => new Promise(() => {}));
    const done = app.answer(q.id, true);
    await jest.advanceTimersByTimeAsync(119_000);
    expect(app.get().questions[0]!.busy).toBe("approve");
    await jest.advanceTimersByTimeAsync(2_000);
    await done;
    expect(request).not.toHaveBeenCalled();
    expect(app.get().questions[0]).toMatchObject({ error: "Your phone couldn't confirm it's you. Try again." });
    jest.useRealTimers();
  });
});

describe("coming back to the front", () => {
  it("tells the connection how long the app was away", async () => {
    const rec = { version: 2, linkKey: "A".repeat(43) + "=", approvalKey: "", computerKey: "A".repeat(43) + "=", room, relay: "wss://r", computerName: "PC", level: "view_only", pairedAt: 0 } as const;
    const nudge = jest.fn();
    const d = deps({ load: async () => ({ ...rec }), connection: () => ({ start() {}, stop() {}, nudge, request: async () => ({ ok: false as const, why: "x" }), state: "live" as const }) });
    const app = new App(d);
    await app.init();
    app.sleep();
    d.clock.t += 45_000;
    app.sleep(); // a second background event keeps the first time
    app.wake();
    expect(nudge).toHaveBeenLastCalledWith(45_000);
    // Waking without having slept (the Try again button) is no time away.
    app.wake();
    expect(nudge).toHaveBeenLastCalledWith(0);
    app.dispose();
  });
});

describe("forgetting", () => {
  it("removes the approval key, and still forgets when that fails", async () => {
    const forget = jest.fn(async () => {});
    const remove = jest.fn(async () => {
      throw new Error("keystore");
    });
    const app = new App(deps({ forget, approvalKey: { create: async () => "", sign: async () => ({ ok: false, error: "unavailable" }), remove } }));
    await app.forget();
    expect(remove).toHaveBeenCalled();
    expect(forget).toHaveBeenCalled();
    expect(app.get().boot).toEqual({ name: "welcome" });
  });
});

describe("pairing", () => {
  const pairMock = pair as jest.MockedFunction<typeof pair>;
  const old = { version: 2, linkKey: "A".repeat(43) + "=", approvalKey: "OLD", computerKey: "A".repeat(43) + "=", room, relay: "wss://r", computerName: "PC", level: "view_only", pairedAt: 0 } as const;
  const keys = (create: () => Promise<string>, remove: () => Promise<void> = async () => {}) => ({ create, sign: async () => ({ ok: false as const, error: "unavailable" as const }), remove });
  beforeEach(() => pairMock.mockReset());

  it("makes the key first, hands it to pair, and stores it in the record", async () => {
    pairMock.mockResolvedValue({ protocol: 2, name: "PC", room, level: "view_and_approve" });
    const save = jest.fn(async () => {});
    const app = new App(deps({ save, approvalKey: keys(async () => "BASE64POINT") }));
    app.useScannedLink(link);
    await app.startPairing();
    expect(pairMock.mock.calls[0]![3]).toBe("BASE64POINT");
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ approvalKey: "BASE64POINT", room }));
    app.dispose();
  });
  it("a failure after the key replaced an old one ends the old pairing", async () => {
    pairMock.mockRejectedValue(new LinkError("no-reply", "x"));
    const forget = jest.fn(async () => {});
    const app = new App(deps({ forget, load: async () => ({ ...old }), approvalKey: keys(async () => "NEW") }));
    await app.init();
    app.retryPairing();
    app.useScannedLink(link);
    await app.startPairing();
    expect(forget).toHaveBeenCalled();
    expect(app.get().boot).toEqual({ name: "welcome", problem: "unpaired" });
    app.dispose();
  });
  it("cancelling after the key replaced an old one ends the old pairing", async () => {
    pairMock.mockImplementation((_q, _n, _k, _a, hooks) => new Promise((_, rej) => hooks.signal?.addEventListener("abort", () => rej(new LinkError("closed", "x")))));
    const forget = jest.fn(async () => {});
    const app = new App(deps({ forget, load: async () => ({ ...old }), approvalKey: keys(async () => "NEW") }));
    await app.init();
    app.useScannedLink(link);
    const running = app.startPairing();
    await new Promise<void>((r) => setTimeout(r, 0));
    app.cancelPairing();
    await running;
    await new Promise<void>((r) => setTimeout(r, 0));
    expect(forget).toHaveBeenCalled();
    expect(app.get().boot).toEqual({ name: "welcome", problem: "unpaired" });
    app.dispose();
  });
  it("cancelling while the key is being made never reaches pair, and drops the old pairing", async () => {
    let release: (k: string) => void = () => {};
    const forget = jest.fn(async () => {});
    const app = new App(deps({ forget, load: async () => ({ ...old }), approvalKey: keys(() => new Promise<string>((r) => (release = r))) }));
    await app.init();
    app.useScannedLink(link);
    const running = app.startPairing();
    app.cancelPairing();
    release("NEW");
    await running;
    expect(pairMock).not.toHaveBeenCalled();
    expect(forget).toHaveBeenCalled();
    expect(app.get().boot).toEqual({ name: "welcome", problem: "unpaired" });
    app.dispose();
  });
  it("a failure with nothing paired before is the ordinary failure screen", async () => {
    pairMock.mockRejectedValue(new LinkError("no-reply", "x"));
    const forget = jest.fn(async () => {});
    const app = new App(deps({ forget, approvalKey: keys(async () => "NEW") }));
    app.useScannedLink(link);
    await app.startPairing();
    expect(app.get().boot.name).toBe("pair-failed");
    expect(forget).not.toHaveBeenCalled();
  });
  it("cancelling after pair finished, while the record is being saved, changes nothing", async () => {
    pairMock.mockResolvedValue({ protocol: 2, name: "PC", room, level: "view_and_approve" });
    let finish: () => void = () => {};
    const save = jest.fn(() => new Promise<void>((r) => (finish = r)));
    const forget = jest.fn(async () => {});
    const remove = jest.fn(async () => {});
    const app = new App(deps({ save, forget, load: async () => ({ ...old }), approvalKey: keys(async () => "NEW", remove) }));
    await app.init();
    app.useScannedLink(link);
    const running = app.startPairing();
    await new Promise<void>((r) => setTimeout(r, 0));
    expect(save).toHaveBeenCalled();
    app.cancelPairing();
    finish();
    await running;
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ approvalKey: "NEW" }));
    expect(remove).not.toHaveBeenCalled();
    expect(forget).not.toHaveBeenCalled();
    expect(app.get().boot).toEqual({ name: "main" });
    app.dispose();
  });
  it("a failed key creation also ends the old pairing", async () => {
    const { ApprovalKeyError } = jest.requireActual("../../src/native/approvalKey");
    const forget = jest.fn(async () => {});
    const app = new App(deps({ forget, load: async () => ({ ...old }), approvalKey: keys(async () => { throw new ApprovalKeyError("unavailable"); }) }));
    await app.init();
    app.useScannedLink(link);
    await app.startPairing();
    expect(forget).toHaveBeenCalled();
    expect(app.get().boot).toEqual({ name: "welcome", problem: "unpaired" });
    expect(pairMock).not.toHaveBeenCalled();
    app.dispose();
  });
  it.each([
    ["no-reply", "The computer didn't answer. The code may have expired (it lasts 5 minutes) or already been used. Make a new one on your computer."],
    ["denied", "The computer didn't allow this phone. If you meant to, make a new code and try again."],
    ["network", "This phone couldn't get through. Check its internet connection and try again."],
    ["wrong-computer", "Another computer answered, not the one in the code. Nothing was paired."],
    ["older", "Plutos on your computer is too old for this app. Update it there, then make a new code."],
    ["newer", "Your computer has a newer Plutos. Update this app, then try again."],
    ["protocol", "Something went wrong on the way. Make a new code on your computer and try again."],
  ] as const)("says in plain words why it failed: %s", async (reason, words) => {
    pairMock.mockRejectedValue(new LinkError(reason, "x"));
    const app = new App(deps({ approvalKey: keys(async () => "NEW") }));
    app.useScannedLink(link);
    await app.startPairing();
    expect(app.get().boot).toEqual({ name: "pair-failed", reason: words, again: reason === "network" });
  });
  it("tells the person when making the key fails", async () => {
    const { ApprovalKeyError } = jest.requireActual("../../src/native/approvalKey");
    const app = new App(deps({ approvalKey: keys(async () => { throw new ApprovalKeyError("unavailable"); }) }));
    app.useScannedLink(link);
    await app.startPairing();
    expect(app.get().boot).toMatchObject({ name: "pair-failed" });
    expect(pairMock).not.toHaveBeenCalled();
  });
});

// ------------------------------------------------------------- jobs on the hill

type Reply = { ok: true; res: unknown } | { ok: false; why: string; lost?: boolean };
/** A paired app over a stand-in connection: `reply` answers each request, `sent` keeps them. */
function paired(reply: (req: Request) => Reply | Promise<Reply>, over: Partial<PairingRecord> = {}) {
  const rec = { version: 2, linkKey: "A".repeat(43) + "=", approvalKey: "", computerKey: "A".repeat(43) + "=", room, relay: "wss://r", computerName: "PC", level: "view_and_approve", pairedAt: 5000, ...over } as PairingRecord;
  const sent: Request[] = [];
  let ev!: ClientEvents;
  const d = deps({
    load: async () => ({ ...rec }),
    approvalKey: { create: async () => "", sign: async () => ({ ok: true, sig: "SIG" }), remove: async () => {} },
    connection: (_cfg, e) => {
      ev = e;
      return {
        start() {},
        stop() {},
        nudge() {},
        state: "live",
        request: async (req) => {
          sent.push(req);
          return (await reply(req)) as Answer;
        },
      };
    },
  });
  const app = new App(d);
  const live = () => {
    ev.onState("live");
    ev.onHello({ protocol: 2, name: "PC", level: rec.level });
  };
  return { app, d, sent, ev: () => ev, live, types: () => sent.map((r) => r.type) };
}
const nothing = async (): Promise<Reply> => ({ ok: false, why: "x" });
const soon = () => new Promise<void>((r) => setTimeout(r, 0));
const step = (n: number, text: string, phase: "running" | "done" | "stopped" | "paused" = "running"): Ev => ({ type: "progress", data: { phase, step: n, text } });
const started: Reply = { ok: true, res: { type: "session", data: { phase: "starting", text: "", step: 0 } } };

describe("a job from this phone", () => {
  it("a screen job has steps and the time it ended; a plain question never takes them", async () => {
    let answer!: (r: Reply) => void;
    const p = paired((req) => (req.type === "do" ? started : req.type === "ask" ? new Promise<Reply>((r) => (answer = r)) : nothing()));
    await p.app.init();
    p.live();
    await p.app.sendTask("Put my bills in one folder", "do");
    const asked = p.app.sendTask("When is my electricity bill due?", "ask");
    emit(p.app, step(1, "Looking in Downloads"));
    expect(p.app.get().tasks.map((t) => t.steps.length)).toEqual([1, 0]);
    p.d.clock.t += 30_000;
    emit(p.app, step(1, "Done. Your 6 bills are in the Bills folder.", "done"));
    expect(p.app.get().tasks[0]).toMatchObject({ status: "done", endedAt: p.d.clock.t });
    expect(p.app.get().tasks[1]).toMatchObject({ status: "working" });
    expect(p.app.get().tasks[1]!.endedAt).toBeUndefined();
    p.d.clock.t += 1000;
    answer({ ok: true, res: { type: "done", data: { message: "On 28 December." } } });
    await asked;
    expect(p.app.get().tasks[1]).toMatchObject({ status: "done", result: "On 28 December.", endedAt: p.d.clock.t });
    p.app.dispose();
  });

  it("a paused job that goes on is the same job", async () => {
    const p = paired((req) => (req.type === "do" ? started : nothing()));
    await p.app.init();
    p.live();
    await p.app.sendTask("x", "do");
    emit(p.app, step(1, "Looking in Downloads"));
    emit(p.app, step(1, "You moved the mouse, so I paused. Press Resume to carry on.", "paused"));
    expect(p.app.get().tasks[0]).toMatchObject({ status: "waiting", result: "You moved the mouse, so I paused. Press Resume to carry on." });
    emit(p.app, step(2, "Found 6 bills"));
    expect(p.app.get().tasks).toHaveLength(1);
    expect(p.app.get().tasks[0]).toMatchObject({ status: "working" });
    expect(p.app.get().tasks[0]!.result).toBeUndefined();
    p.app.dispose();
  });

  it("the steps of the job that runs don't go to one the computer refused", async () => {
    const p = paired((req) => (req.type === "do" && req.goal === "second" ? { ok: true, res: { type: "refused", data: { message: "I'm already using your computer for another job." } } } : req.type === "do" ? started : nothing()));
    await p.app.init();
    p.live();
    await p.app.sendTask("first", "do");
    await p.app.sendTask("second", "do");
    emit(p.app, step(1, "Looking in Downloads"));
    expect(p.app.get().tasks).toHaveLength(2);
    expect(p.app.get().tasks[0]!.steps).toHaveLength(1);
    expect(p.app.get().tasks[1]).toMatchObject({ status: "failed", result: "I'm already using your computer for another job." });
    p.app.dispose();
  });

  it("a new job puts the ended ones away, and only those", async () => {
    const p = paired((req) => (req.type === "ask" ? { ok: true, res: { type: "done", data: { message: "Yes." } } } : req.type === "do" ? started : nothing()));
    await p.app.init();
    p.live();
    await p.app.sendTask("a", "do");
    await p.app.sendTask("b", "ask");
    await p.app.sendTask("c", "ask");
    expect(p.app.get().tasks.map((t) => !!t.away)).toEqual([false, true, false]);
    p.app.putAway(p.app.get().tasks[0]!.id);
    expect(p.app.get().tasks[0]!.away).toBeFalsy(); // it still runs
    p.app.putAway(p.app.get().tasks[2]!.id);
    expect(p.app.get().tasks[2]!.away).toBe(true);
    p.app.dispose();
  });

  it("coming back after a while starts at rest, but never hides what ended meanwhile", async () => {
    const p = paired((req) => (req.type === "ask" ? { ok: true, res: { type: "done", data: { message: "Yes." } } } : req.type === "do" ? started : nothing()));
    await p.app.init();
    p.live();
    await p.app.sendTask("seen", "ask");
    await p.app.sendTask("runs on", "do");
    p.app.sleep();
    p.d.clock.t += 60_000;
    p.app.wake();
    expect(p.app.get().tasks[0]!.away).toBe(true); // put away by the second job
    emit(p.app, step(1, "Done.", "done"));
    p.app.sleep();
    p.d.clock.t += 60_000;
    p.app.wake();
    expect(p.app.get().tasks[1]!.away).toBeFalsy(); // a quick look elsewhere keeps it
    await p.app.sendTask("ends meanwhile", "do");
    p.app.sleep();
    p.d.clock.t += 60_000;
    emit(p.app, step(1, "Done.", "done"));
    p.d.clock.t += 10 * 60_000;
    p.app.wake();
    expect(p.app.get().tasks[2]!.away).toBeFalsy();
    p.app.sleep();
    p.d.clock.t += 5 * 60_000;
    p.app.wake();
    expect(p.app.get().tasks[2]!.away).toBe(true);
    p.app.dispose();
  });
});

describe("a job that needs a yes", () => {
  const ask = { id: "q9", summary: "Move 6 bills into one folder?", details: ["Electricity.pdf"], approve_label: "Move them", where: "device" as const };
  /** An `ask` that waits for a yes; `then` answers what comes after. */
  async function waiting(then: (req: Request) => Reply | Promise<Reply> = nothing) {
    const p = paired((req) => (req.type === "ask" ? { ok: true, res: { type: "needs_approval", data: ask } } : then(req)));
    await p.app.init();
    p.live();
    await p.app.sendTask("Put my bills in one folder", "ask");
    expect(p.app.get().tasks[0]).toMatchObject({ status: "waiting", question: "q9" });
    expect(p.app.get().tasks[0]!.result).toBeUndefined();
    expect(p.app.get().questions).toHaveLength(1);
    return p;
  }
  const job = (p: { app: App }) => p.app.get().tasks[0]!;

  it("after a yes it ends with the computer's own words", async () => {
    const p = await waiting((req) => (req.type === "approve" ? { ok: true, res: { type: "done", data: { message: "Moved 6 files to Bills." } } } : nothing()));
    await p.app.answer("q9", true);
    expect(job(p)).toMatchObject({ status: "done", result: "Moved 6 files to Bills." });
    expect(job(p).endedAt).toBe(p.d.clock.t);
    expect(p.app.get().questions).toEqual([]);
    p.app.dispose();
  });
  it("after a no it has stopped", async () => {
    const p = await waiting((req) => (req.type === "decline" ? { ok: true, res: { type: "done", data: { message: "Okay, I won't do that." } } } : nothing()));
    await p.app.answer("q9", false);
    expect(job(p)).toMatchObject({ status: "stopped", result: "Okay, I won't do that." });
    p.app.dispose();
  });
  it("a yes that then didn't work says why, and the question is used up", async () => {
    const p = await waiting((req) => (req.type === "approve" ? { ok: true, res: { type: "error", data: { message: "The disk is full." } } } : nothing()));
    await p.app.answer("q9", true);
    expect(job(p)).toMatchObject({ status: "failed", result: "The disk is full." });
    expect(p.app.get().questions).toEqual([]);
    p.app.dispose();
  });
  it.each([
    ["approved", "done", "Approved somewhere else, and Plutos did it."],
    ["failed", "failed", "Approved somewhere else, but it didn't work."],
    ["declined", "stopped", "The answer was no, so nothing was changed."],
    ["expired", "failed", "That request ran out of time, so nothing was changed. Please ask again."],
  ])("answered somewhere else (%s), it says so", async (how, status, result) => {
    const p = await waiting();
    emit(p.app, { type: "question_closed", data: { id: "q9", how } });
    expect(job(p)).toMatchObject({ status, result });
    p.app.dispose();
  });
  it("the closing of a question this phone is answering waits for the answer's own words", async () => {
    let answer!: (r: Reply) => void;
    const p = await waiting((req) => (req.type === "approve" ? new Promise<Reply>((r) => (answer = r)) : nothing()));
    const answering = p.app.answer("q9", true);
    await soon();
    emit(p.app, { type: "question_closed", data: { id: "q9", how: "approved" } });
    expect(p.app.get().questions).toEqual([]);
    expect(job(p)).toMatchObject({ status: "working" });
    answer({ ok: true, res: { type: "done", data: { message: "Moved 6 files to Bills." } } });
    await answering;
    expect(job(p)).toMatchObject({ status: "done", result: "Moved 6 files to Bills." });
    p.app.dispose();
  });
  it("if the words never come, it says that", async () => {
    let answer!: (r: Reply) => void;
    const p = await waiting((req) => (req.type === "approve" ? new Promise<Reply>((r) => (answer = r)) : nothing()));
    const answering = p.app.answer("q9", true);
    await soon();
    emit(p.app, { type: "question_closed", data: { id: "q9", how: "approved" } });
    answer({ ok: false, why: "The connection dropped.", lost: true });
    await answering;
    expect(job(p)).toMatchObject({ status: "lost", result: "The connection dropped." });
    p.app.dispose();
  });
  it("runs out on this phone too", async () => {
    const p = await waiting();
    p.d.clock.t += 10 * 60_000;
    (p.app as unknown as { prune(): void }).prune();
    expect(p.app.get().questions).toEqual([]);
    expect(job(p)).toMatchObject({ status: "failed", result: "That request ran out of time, so nothing was changed. Please ask again." });
    p.app.dispose();
  });
  it("only the computer can say yes to some, and the phone knows it", () => {
    const app = new App(deps());
    emit(app, { type: "question", data: { ...ask, details: ["Electricity.pdf", "Approve this on your computer."], expires_in_secs: 600 } });
    expect(app.get().questions[0]).toMatchObject({ details: ["Electricity.pdf"], onComputer: true });
  });
});

describe("a connection that comes and goes", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  const status = (over: object = {}) => ({ protocol: 6, ...over });

  it("a question whose answer got lost on the way says so", async () => {
    const p = paired((req) => (req.type === "ask" ? { ok: false, why: "The connection dropped.", lost: true } : nothing()));
    await p.app.init();
    p.live();
    await p.app.sendTask("When is my electricity bill due?", "ask");
    expect(p.app.get().tasks[0]).toMatchObject({ status: "lost", result: "The connection dropped." });
    expect(p.app.get().tasks[0]!.endedAt).toBeDefined();
    p.app.dispose();
  });
  it("a screen job sent just before the connection dropped isn't called failed", async () => {
    const p = paired((req) => (req.type === "do" ? { ok: false, why: "The connection dropped.", lost: true } : nothing()));
    await p.app.init();
    p.live();
    p.ev().onState("offline");
    await p.app.sendTask("x", "do");
    expect(p.app.get().tasks[0]).toMatchObject({ status: "working" });
    p.app.dispose();
  });
  it("a job that is still on the computer's screen goes on", async () => {
    const p = paired((req) => (req.type === "do" ? started : nothing()));
    await p.app.init();
    p.live();
    await p.app.sendTask("x", "do");
    p.live();
    p.ev().onStatus?.(status({ screen_session: true }));
    await jest.advanceTimersByTimeAsync(120_000);
    expect(p.app.get().tasks[0]).toMatchObject({ status: "working" });
    p.app.dispose();
  });
  it("a job that ended while the phone was away says that nobody told it how", async () => {
    const p = paired((req) => (req.type === "do" ? started : nothing()));
    await p.app.init();
    p.live();
    await p.app.sendTask("x", "do");
    emit(p.app, step(1, "Looking in Downloads"));
    p.live();
    p.ev().onStatus?.(status());
    await jest.advanceTimersByTimeAsync(1);
    expect(p.app.get().tasks[0]).toMatchObject({ status: "lost" });
    expect(p.app.get().tasks[0]!.endedAt).toBeDefined();
    // A step after that shows it was going on after all.
    emit(p.app, step(2, "Found 6 bills"));
    expect(p.app.get().tasks).toHaveLength(1);
    expect(p.app.get().tasks[0]).toMatchObject({ status: "working" });
    expect(p.app.get().tasks[0]!.endedAt).toBeUndefined();
    p.app.dispose();
  });
  it("an older Plutos never says, so the next step gets a minute to come", async () => {
    const p = paired((req) => (req.type === "do" ? started : nothing()));
    await p.app.init();
    p.live();
    await p.app.sendTask("x", "do");
    p.live();
    p.ev().onStatus?.(status({ protocol: 5 }));
    await jest.advanceTimersByTimeAsync(50_000);
    expect(p.app.get().tasks[0]).toMatchObject({ status: "working" });
    emit(p.app, step(1, "Looking in Downloads"));
    await jest.advanceTimersByTimeAsync(120_000);
    expect(p.app.get().tasks[0]).toMatchObject({ status: "working" });
    p.ev().onStatus?.(status({ protocol: 5 }));
    await jest.advanceTimersByTimeAsync(61_000);
    expect(p.app.get().tasks[0]).toMatchObject({ status: "lost" });
    p.app.dispose();
  });
  it("shows a job that was already running when the phone connects", async () => {
    const p = paired(nothing);
    await p.app.init();
    p.live();
    p.ev().onStatus?.(status({ screen_session: true }));
    expect(p.app.get().tasks[0]).toMatchObject({ mode: "computer", status: "working", text: "A job on your computer" });
    p.app.dispose();
  });
  it("a question that is sent again stays; one that isn't goes, with its job", async () => {
    const p = paired((req) => (req.type === "ask" ? { ok: true, res: { type: "needs_approval", data: { id: "mine", summary: "Delete 5 files?" } } } : nothing()));
    await p.app.init();
    p.live();
    await p.app.sendTask("Tidy my Downloads folder", "ask");
    const other: Ev = { type: "question", data: { id: "other", summary: "Open Settings?", expires_in_secs: 500 } };
    emit(p.app, other);
    expect(p.app.get().questions).toHaveLength(2);
    p.live();
    p.ev().onStatus?.(status());
    emit(p.app, other);
    expect(p.app.get().questions).toHaveLength(2);
    await jest.advanceTimersByTimeAsync(3_100);
    expect(p.app.get().questions.map((q) => q.id)).toEqual(["other"]);
    expect(p.app.get().tasks[0]).toMatchObject({ status: "lost" });
    expect(p.app.get().tasks[0]!.result).toBeUndefined();
    p.app.dispose();
  });
});

describe("what Home needs", () => {
  const shot = { ok: true, res: { type: "snapshot", data: { width: 720, height: 450, jpeg_base64: "AAAA" } } } as const;
  const history = {
    ok: true,
    res: { type: "history", data: [{ at_unix: 100, summary: "Rename 1 file" }, { at_unix: 300, summary: "Set brightness to 80%", by: null }, { at_unix: 200, summary: "Move 4 files", by: "Asha's phone" }] },
  } as const;
  const reply = (req: Request): Reply => (req.type === "snapshot" ? shot : req.type === "history" ? history : req.type === "do" ? started : { ok: false, why: "x" });

  it("on connecting it asks for the changes, then one picture, one after the other", async () => {
    const p = paired(reply);
    await p.app.init();
    p.live();
    await soon();
    expect(p.types()).toEqual(["history", "snapshot"]);
    expect(p.app.get().earlier).toEqual([
      { at: 300_000, text: "Set brightness to 80%", by: null },
      { at: 200_000, text: "Move 4 files", by: "Asha's phone" },
      { at: 100_000, text: "Rename 1 file", by: null },
    ]);
    expect(p.app.get().shot).toMatchObject({ status: "ready", url: "data:image/jpeg;base64,AAAA" });
    // A blink of the connection doesn't look at the screen again.
    p.live();
    await soon();
    expect(p.types()).toEqual(["history", "snapshot", "history"]);
    p.app.dispose();
  });
  it("after a job it looks again, at the screen and at the changes", async () => {
    const p = paired(reply);
    await p.app.init();
    p.live();
    await soon();
    await p.app.sendTask("x", "do");
    p.sent.length = 0;
    emit(p.app, step(1, "Looking in Downloads"));
    emit(p.app, step(1, "Done.", "done"));
    emit(p.app, { type: "session", data: { phase: "done", step: 1, text: "Done." } }); // each step comes twice
    await soon();
    expect(p.types().sort()).toEqual(["history", "snapshot"]);
    p.app.dispose();
  });
  it("takes a picture after a step only while someone is looking, and leaves room for Stop", async () => {
    const p = paired(reply);
    await p.app.init();
    p.live();
    await soon();
    await p.app.sendTask("x", "do");
    p.sent.length = 0;
    emit(p.app, step(1, "a"));
    await soon();
    expect(p.types()).toEqual([]);
    p.d.clock.t += 10_000;
    p.app.watch(true);
    await soon();
    expect(p.types()).toEqual(["snapshot"]);
    // The computer takes 20 requests a minute: pictures may use half of them.
    for (let i = 2; i < 22; i++) {
      p.d.clock.t += 3_000;
      emit(p.app, step(i, `step ${i}`));
      await soon();
    }
    expect(p.types().length).toBeLessThanOrEqual(11);
    p.app.watch(false);
    const before = p.sent.length;
    p.d.clock.t += 10_000;
    emit(p.app, step(30, "z"));
    await soon();
    expect(p.sent.length).toBe(before);
    p.app.dispose();
  });
  it("knows the name this phone gave and since when, and nothing in the demo", async () => {
    const p = paired(nothing, { phoneName: "Asha's phone" });
    await p.app.init();
    expect(p.app.get().paired).toEqual({ at: 5000, as: "Asha's phone" });
    await p.app.forget();
    expect(p.app.get().paired).toBeNull();
    p.app.startDemo();
    expect(p.app.get().paired).toBeNull();
    p.app.dispose();
  });
  it("an answer that comes after leaving one computer isn't shown as the next one's", async () => {
    let answer!: (r: Reply) => void;
    const p = paired((req) => (req.type === "history" ? new Promise<Reply>((r) => (answer = r)) : nothing()));
    await p.app.init();
    p.live();
    await p.app.forget();
    answer(history);
    await soon();
    expect(p.app.get().earlier).toEqual([]);
    p.app.dispose();
  });
});

describe("the codes are different", () => {
  const pairMock = pair as jest.MockedFunction<typeof pair>;
  const keys = { create: async () => "NEW", sign: async () => ({ ok: false as const, error: "unavailable" as const }), remove: async () => {} };
  const DIFFERENT = "The codes were different, so nothing was paired. Make a new code on your computer and try again.";

  it("ends the pairing and says nothing was paired", async () => {
    pairMock.mockImplementation((_q, _n, _k, _a, hooks) => new Promise((_, rej) => hooks.signal?.addEventListener("abort", () => rej(new LinkError("closed", "x")))));
    const app = new App(deps({ approvalKey: keys }));
    app.useScannedLink(link);
    const running = app.startPairing();
    await soon();
    await app.codesDiffer();
    await running;
    expect(app.get().boot).toEqual({ name: "pair-failed", reason: DIFFERENT, again: false });
  });
  it("wins even when the computer said yes at the same moment", async () => {
    pairMock.mockResolvedValue({ protocol: 2, name: "PC", room, level: "view_and_approve" });
    let saved: () => void = () => {};
    const save = jest.fn(() => new Promise<void>((r) => (saved = r)));
    const forget = jest.fn(async () => {});
    const connection = jest.fn();
    const app = new App(deps({ save, forget, connection, approvalKey: keys }));
    app.useScannedLink(link);
    const running = app.startPairing();
    await soon();
    const differing = app.codesDiffer();
    saved();
    await running;
    await differing;
    expect(forget).toHaveBeenCalled();
    expect(connection).not.toHaveBeenCalled();
    expect(app.get().boot).toEqual({ name: "pair-failed", reason: DIFFERENT, again: false });
  });
  it("keeps the name this phone gave in the record", async () => {
    pairMock.mockResolvedValue({ protocol: 2, name: "PC", room, level: "view_and_approve" });
    const save = jest.fn(async () => {});
    const app = new App(deps({ save, approvalKey: keys }));
    app.useScannedLink(link);
    app.setPhoneName("Asha's phone");
    await app.startPairing();
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ phoneName: "Asha's phone" }));
    expect(app.get().paired).toMatchObject({ as: "Asha's phone" });
    app.dispose();
  });
});
