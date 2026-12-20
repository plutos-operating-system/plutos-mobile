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
    expect(app.get().questions).toHaveLength(1); // the computer gets a moment to say how it closed
    d.clock.t += 5000;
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
    expect(app.get().questions[0]).toMatchObject({ summary: "Use your computer to: tidy my Downloads folder", approveLabel: "Start" });
    expect(app.get().tasks[0]).toMatchObject({ status: "waiting", steps: [] });
    await app.answer(app.get().questions[0]!.id, true);
    expect(app.get().tasks[0]).toMatchObject({ status: "working" });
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
  afterEach(() => jest.useRealTimers());
  const q = { id: "11111111-2222-3333-4444-555555555555", summary: "Delete 5 files?", expires_in_secs: 600 };
  const rec = { version: 2, linkKey: "x", approvalKey: "AA==", computerKey: "A".repeat(43) + "=", room, relay: "wss://r", computerName: "PC", level: "view_and_approve", pairedAt: 0 } as const;
  type Sign = (m: string, r: string) => Promise<{ ok: true; sig: string } | { ok: false; error: "cancelled" | "invalidated" | "unavailable" }>;
  function setup(sign: Sign) {
    const request = jest.fn(async (req: Request) => ({ ok: true as const, res: req.type === "status" ? { type: "status", data: { protocol: 5, locked: false } } : { type: "done", data: { message: "ok" } } }));
    const d = deps({ approvalKey: { create: async () => "", sign, remove: async () => {} } });
    const app = new App(d);
    (app as unknown as { rec: unknown }).rec = { ...rec };
    (app as unknown as { client: unknown }).client = { request, start() {}, stop() {}, nudge() {}, state: "live" };
    (app as unknown as { set(p: object): void }).set({ conn: "live" });
    emit(app, { type: "question", data: q });
    return { app, request, sent: () => request.mock.calls.map(([r]) => r.type) };
  }
  it("signs the answer for this room and question, and sends the signature", async () => {
    const sign = jest.fn<ReturnType<Sign>, Parameters<Sign>>(async () => ({ ok: true, sig: "SIG" }));
    const { app, request } = setup(sign);
    await app.answer(q.id, true);
    expect(sign).toHaveBeenCalledWith(`plutos-answer:v2:${room}:${q.id}:approve`, "Delete 5 files?");
    expect(request).toHaveBeenCalledWith({ type: "approve", id: q.id, sig: "SIG" });
    emit(app, { type: "question", data: q });
    await app.answer(q.id, false);
    // The fingerprint is for a no this time, and the phone's own page says that.
    expect(sign).toHaveBeenLastCalledWith(`plutos-answer:v2:${room}:${q.id}:decline`, "Not now: Delete 5 files?");
  });
  it("sends no answer and shows no error when the person cancels the prompt", async () => {
    const { app, sent } = setup(async () => ({ ok: false, error: "cancelled" }));
    await app.answer(q.id, true);
    expect(sent()).toEqual(["status"]);
    const got = app.get().questions[0]!;
    expect(got.busy).toBeUndefined();
    expect(got.error).toBeUndefined();
  });
  it("says to pair again when the fingerprint or face settings changed", async () => {
    const { app, sent } = setup(async () => ({ ok: false, error: "invalidated" }));
    await app.answer(q.id, true);
    expect(sent()).toEqual(["status"]);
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
    const { app, sent } = setup(() => new Promise(() => {}));
    const done = app.answer(q.id, true);
    await jest.advanceTimersByTimeAsync(119_000);
    expect(app.get().questions[0]!.busy).toBe("approve");
    await jest.advanceTimersByTimeAsync(2_000);
    await done;
    expect(sent()).toEqual(["status"]);
    expect(app.get().questions[0]).toMatchObject({ error: "Your phone couldn't confirm it's you. Try again." });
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
/** A paired app over a stand-in connection: `reply` answers each request, `sent` keeps them. `how` is what the computer says about itself. */
function paired(reply: (req: Request) => Reply | Promise<Reply>, over: Partial<PairingRecord> = {}, how: () => object = () => ({ protocol: 5 })) {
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
          if (req.type === "status") return { ok: true, res: { type: "status", data: how() } } as Answer;
          return (await reply(req)) as Answer;
        },
      };
    },
  });
  const app = new App(d);
  /** The link's own version comes first. From 3 on it passes on whether a job is on the screen. */
  const live = (protocol = 3) => {
    ev.onState("live");
    ev.onHello({ protocol, name: "PC", level: rec.level });
  };
  return { app, d, sent, ev: () => ev, live, types: () => sent.map((r) => r.type) };
}
const nothing = async (): Promise<Reply> => ({ ok: false, why: "x" });
const soon = () => new Promise<void>((r) => setTimeout(r, 0));
const step = (n: number, text: string, phase: "running" | "done" | "stopped" | "paused" = "running"): Ev => ({ type: "progress", data: { phase, step: n, text } });
/** The computer sends each step twice, the second time under another name. */
const twice = (app: App, ev: Ev) => {
  emit(app, ev);
  if (ev.type === "progress") emit(app, { type: "session", data: ev.data });
};
const done = (message: string, over: object = {}): Reply => ({ ok: true, res: { type: "done", data: { message, ...over } } });
const closed = (id: string, how: string): Ev => ({ type: "question_closed", data: { id, how } });

/** Plutos never uses the screen right away: it asks first, and begins after the yes. */
const startAsk = (goal: string) => ({
  id: `start ${goal}`,
  summary: `Use your computer to: ${goal}`,
  details: [`${goal}. I'll look at your screen, then work towards this step by step. You can stop me any time.`, "This uses a cloud model. It will see your screen (with passwords hidden)."],
  approve_label: "Start",
  where: "cloud" as const,
});
const started: Reply = { ok: true, res: { type: "session", data: { phase: "starting", text: "Starting.", step: 0 } } };
/** A computer's answers about a job on its screen; `other` answers the rest. */
const computer =
  (other: (req: Request) => Reply | Promise<Reply> = nothing) =>
  (req: Request): Reply | Promise<Reply> =>
    req.type === "do" ? { ok: true, res: { type: "needs_approval", data: { ...startAsk(req.goal), not_run: [] } } } : req.type === "approve" && req.id.startsWith("start ") ? started : other(req);
/** Asks for a job on the screen and says yes to its question, with the news in the order it really comes. */
async function run(p: { app: App }, goal: string) {
  await p.app.sendTask(goal, "do");
  const answering = p.app.answer(startAsk(goal).id, true);
  await Promise.resolve();
  emit(p.app, closed(startAsk(goal).id, "approved"));
  await answering;
}

describe("a job from this phone", () => {
  it("that uses the screen waits for its own yes first, and begins after it", async () => {
    const p = paired(computer());
    await p.app.init();
    p.live();
    await p.app.sendTask("Put my bills in one folder", "do");
    const q = startAsk("Put my bills in one folder");
    expect(p.app.get().questions).toMatchObject([{ id: q.id, summary: "Use your computer to: Put my bills in one folder", approveLabel: "Start", where: "cloud" }]);
    expect(p.app.get().tasks).toMatchObject([{ status: "waiting", question: q.id, steps: [] }]);
    const answering = p.app.answer(q.id, true);
    emit(p.app, closed(q.id, "approved"));
    await answering;
    expect(p.app.get().questions).toEqual([]);
    expect(p.app.get().tasks).toMatchObject([{ status: "working", steps: [] }]);
    emit(p.app, step(1, "Looking in Downloads"));
    expect(p.app.get().tasks).toMatchObject([{ status: "working", steps: [{ n: 1, text: "Looking in Downloads" }] }]);
    p.app.dispose();
  });

  it("may take its first step before the answer to the yes is here", async () => {
    let answer!: (r: Reply) => void;
    const p = paired((req) => (req.type === "approve" ? new Promise<Reply>((r) => (answer = r)) : computer()(req)));
    await p.app.init();
    p.live();
    await p.app.sendTask("x", "do");
    const answering = p.app.answer("start x", true);
    await soon();
    emit(p.app, closed("start x", "approved"));
    emit(p.app, step(1, "I'm working on it."));
    answer(started);
    await answering;
    expect(p.app.get().tasks).toMatchObject([{ text: "x", status: "working", steps: [{ n: 1 }] }]);
    p.app.dispose();
  });

  it("ends with a no, and with a yes the computer then turns down", async () => {
    const p = paired(computer((req) => (req.type === "decline" ? done("Okay, I won't do that.") : nothing())));
    await p.app.init();
    p.live();
    await p.app.sendTask("a", "do");
    const no = p.app.answer("start a", false);
    emit(p.app, closed("start a", "declined"));
    await no;
    expect(p.app.get().tasks[0]).toMatchObject({ status: "stopped", result: "Okay, I won't do that." });
    const off = paired((req) => (req.type === "approve" ? { ok: true, res: { type: "refused", data: { message: "Your screen is being shared with someone else, so I stopped." } } } : computer()(req)));
    await off.app.init();
    off.live();
    await run(off, "b");
    expect(off.app.get().tasks[0]).toMatchObject({ status: "failed", result: "Your screen is being shared with someone else, so I stopped." });
    expect(off.app.get().questions).toEqual([]);
    p.app.dispose();
    off.app.dispose();
  });

  it("with the same words at every step shows them once", async () => {
    const p = paired(computer());
    await p.app.init();
    p.live();
    await run(p, "x");
    for (const n of [1, 2, 3]) emit(p.app, step(n, "I'm working on it."));
    expect(p.app.get().tasks[0]!.steps).toEqual([{ n: 3, text: "I'm working on it.", done: false }]);
    emit(p.app, step(4, 'Is this OK? Click "Send"'));
    emit(p.app, step(5, "I'm working on it."));
    expect(p.app.get().tasks[0]!.steps.map((s) => s.text)).toEqual(["I'm working on it.", 'Is this OK? Click "Send"', "I'm working on it."]);
    p.app.dispose();
  });

  it("a screen job has steps and the time it ended; a plain question never takes them", async () => {
    let answer!: (r: Reply) => void;
    const p = paired(computer((req) => (req.type === "ask" ? new Promise<Reply>((r) => (answer = r)) : nothing())));
    await p.app.init();
    p.live();
    await run(p, "Put my bills in one folder");
    const asked = p.app.sendTask("When is my electricity bill due?", "ask");
    emit(p.app, step(1, "Looking in Downloads"));
    expect(p.app.get().tasks.map((t) => t.steps.length)).toEqual([1, 0]);
    p.d.clock.t += 30_000;
    emit(p.app, step(1, "Done. Your 6 bills are in the Bills folder.", "done"));
    expect(p.app.get().tasks[0]).toMatchObject({ status: "done", endedAt: p.d.clock.t });
    expect(p.app.get().tasks[1]).toMatchObject({ status: "working" });
    expect(p.app.get().tasks[1]!.endedAt).toBeUndefined();
    p.d.clock.t += 1000;
    answer(done("On 28 December."));
    await asked;
    expect(p.app.get().tasks[1]).toMatchObject({ status: "done", result: "On 28 December.", endedAt: p.d.clock.t });
    p.app.dispose();
  });

  it("a paused job that goes on is the same job", async () => {
    const p = paired(computer());
    await p.app.init();
    p.live();
    await run(p, "x");
    emit(p.app, step(1, "Looking in Downloads"));
    emit(p.app, step(1, "You moved the mouse, so I paused. Press Resume to carry on.", "paused"));
    expect(p.app.get().tasks[0]).toMatchObject({ status: "waiting", result: "You moved the mouse, so I paused. Press Resume to carry on." });
    emit(p.app, step(2, "Found 6 bills"));
    expect(p.app.get().tasks).toHaveLength(1);
    expect(p.app.get().tasks[0]!.steps.map((s) => s.text)).toEqual(["Looking in Downloads", "Found 6 bills"]); // a pause isn't a step
    expect(p.app.get().tasks[0]).toMatchObject({ status: "working" });
    expect(p.app.get().tasks[0]!.result).toBeUndefined();
    p.app.dispose();
  });

  it("the steps of the job that runs don't go to one the computer refused", async () => {
    const p = paired((req) => (req.type === "do" && req.goal === "second" ? { ok: true, res: { type: "refused", data: { message: "I'm already using your computer for another job." } } } : computer()(req)));
    await p.app.init();
    p.live();
    await run(p, "first");
    await p.app.sendTask("second", "do");
    emit(p.app, step(1, "Looking in Downloads"));
    expect(p.app.get().tasks).toHaveLength(2);
    expect(p.app.get().tasks[0]!.steps).toHaveLength(1);
    expect(p.app.get().tasks[1]).toMatchObject({ status: "failed", result: "I'm already using your computer for another job." });
    p.app.dispose();
  });

  it("a new job puts the ended ones away, and only those", async () => {
    const p = paired(computer((req) => (req.type === "ask" ? done("Yes.") : nothing())));
    await p.app.init();
    p.live();
    await run(p, "a");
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
    const p = paired(computer((req) => (req.type === "ask" ? done("Yes.") : nothing())));
    await p.app.init();
    p.live();
    await p.app.sendTask("seen", "ask");
    await run(p, "runs on");
    p.app.sleep();
    p.d.clock.t += 60_000;
    p.app.wake();
    expect(p.app.get().tasks[0]!.away).toBe(true); // put away by the second job
    emit(p.app, step(1, "Done.", "done"));
    p.app.sleep();
    p.d.clock.t += 60_000;
    p.app.wake();
    expect(p.app.get().tasks[1]!.away).toBeFalsy(); // a quick look elsewhere keeps it
    await run(p, "ends meanwhile");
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

describe("Stop", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  /** A job that runs, on a computer that answers Stop with `reply`. */
  async function running(reply: () => Reply | Promise<Reply>) {
    const p = paired(computer((req) => (req.type === "stop" ? reply() : req.type === "ask" ? new Promise<Reply>(() => {}) : nothing())));
    await p.app.init();
    p.live();
    await run(p, "x");
    emit(p.app, step(1, "I'm working on it."));
    return p;
  }
  const job = (p: { app: App }) => p.app.get().tasks[0]!;

  it("is on its way until the computer has stopped", async () => {
    let answer!: (r: Reply) => void;
    const p = await running(() => new Promise<Reply>((r) => (answer = r)));
    const stopping = p.app.stopTask();
    expect(job(p)).toMatchObject({ status: "working", stopping: true });
    emit(p.app, step(1, "Stopped. I won't do anything more.", "stopped"));
    answer(done("Stopped. I won't do anything more."));
    await stopping;
    await jest.advanceTimersByTimeAsync(10_000);
    expect(job(p)).toMatchObject({ status: "stopped", result: "Stopped. I won't do anything more." });
    expect(job(p).stopping).toBeUndefined();
    p.app.dispose();
  });
  it("that didn't get through says so, and can be pressed again", async () => {
    let n = 0;
    const p = await running(() => (++n === 1 ? { ok: false, why: "Slow down: too many requests this minute." } : new Promise<Reply>(() => {})));
    await p.app.stopTask();
    expect(job(p)).toMatchObject({ status: "working", stopError: "It may still be running. Slow down: too many requests this minute." });
    expect(job(p).stopping).toBeUndefined();
    p.app.stopTask().catch(() => {});
    expect(job(p).stopping).toBe(true);
    expect(job(p).stopError).toBeUndefined();
    emit(p.app, step(2, "Done.", "done"));
    expect(job(p)).toMatchObject({ status: "done" });
    expect(job(p).stopping).toBeUndefined();
    p.app.dispose();
  });
  it("ends a job that wasn't running any more, in the computer's words", async () => {
    const p = await running(() => done("I'm not using your computer right now."));
    await p.app.stopTask();
    await jest.advanceTimersByTimeAsync(1_000);
    expect(job(p)).toMatchObject({ status: "working", stopping: true }); // the news may be on its way
    await jest.advanceTimersByTimeAsync(3_000);
    expect(job(p)).toMatchObject({ status: "lost", result: "I'm not using your computer right now." });
    p.app.dispose();
  });
  it("pressed before the computer has asked its question is no Stop for the job that then begins", async () => {
    let ask!: (r: Reply) => void;
    const p = paired((req) => (req.type === "do" ? new Promise<Reply>((r) => (ask = r)) : req.type === "stop" ? done("I'm not using your computer right now.") : computer()(req)));
    await p.app.init();
    p.live();
    const sending = p.app.sendTask("x", "do");
    await p.app.stopTask();
    ask({ ok: true, res: { type: "needs_approval", data: { ...startAsk("x"), not_run: [] } } });
    await sending;
    expect(job(p)).toMatchObject({ status: "waiting" });
    expect(job(p).stopping).toBeUndefined();
    await p.app.answer("start x", true);
    await jest.advanceTimersByTimeAsync(10_000);
    expect(job(p)).toMatchObject({ status: "working" });
    p.app.dispose();
  });
  it("is for the job on the screen, whatever was asked since", async () => {
    const p = await running(() => new Promise<Reply>(() => {}));
    p.app.sendTask("When is my electricity bill due?", "ask").catch(() => {});
    p.app.stopTask().catch(() => {});
    expect(p.app.get().tasks.map((t) => !!t.stopping)).toEqual([true, false]);
    p.app.dispose();
  });
  it("gets through however often someone asks for a picture", async () => {
    const shot: Reply = { ok: true, res: { type: "snapshot", data: { width: 720, height: 450, jpeg_base64: "AAAA" } } };
    const p = paired((req) => (req.type === "snapshot" ? shot : nothing()));
    await p.app.init();
    p.live();
    await jest.advanceTimersByTimeAsync(0);
    p.sent.length = 0;
    for (let i = 0; i < 120; i++) {
      p.app.refreshScreen().catch(() => {});
      p.d.clock.t += 500;
      await jest.advanceTimersByTimeAsync(500);
    }
    // The computer takes 20 requests a minute. Nobody's press is lost: the picture comes a little later.
    expect(p.types().every((t) => t === "snapshot")).toBe(true);
    expect(p.sent.length).toBeLessThanOrEqual(10);
    expect(p.sent.length).toBeGreaterThanOrEqual(9);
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
    const p = await waiting((req) => (req.type === "approve" ? done("Moved 6 files to Bills.", { change_id: "c1" }) : nothing()));
    await p.app.answer("q9", true);
    expect(job(p)).toMatchObject({ status: "done", result: "Moved 6 files to Bills.", change: "c1" });
    expect(job(p).endedAt).toBe(p.d.clock.t);
    expect(p.app.get().questions).toEqual([]);
    p.app.dispose();
  });
  it("after a no it has stopped", async () => {
    const p = await waiting((req) => (req.type === "decline" ? done("Okay, I won't do that.") : nothing()));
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
    ["expired", "failed", "That question ran out of time. Ask again if you still want it."],
  ])("answered somewhere else (%s), it says so", async (how, status, result) => {
    const p = await waiting();
    emit(p.app, closed("q9", how));
    expect(job(p)).toMatchObject({ status, result });
    p.app.dispose();
  });
  it("that was only one part of what was asked remembers it", async () => {
    const p = paired((req) => (req.type === "ask" ? { ok: true, res: { type: "needs_approval", data: { ...ask, not_run: ["files.delete"] } } } : req.type === "approve" ? done("Moved 6 files to Bills.") : nothing()));
    await p.app.init();
    p.live();
    await p.app.sendTask("Put my bills in one folder and delete the old installers", "ask");
    await p.app.answer("q9", true);
    expect(job(p)).toMatchObject({ status: "done", result: "Moved 6 files to Bills.", partly: true });
    const whole = await waiting();
    expect(job(whole).partly).toBeFalsy();
    p.app.dispose();
    whole.app.dispose();
  });
  it("the closing of a question this phone is answering waits for the answer's own words", async () => {
    let answer!: (r: Reply) => void;
    const p = await waiting((req) => (req.type === "approve" ? new Promise<Reply>((r) => (answer = r)) : nothing()));
    const answering = p.app.answer("q9", true);
    await soon();
    emit(p.app, closed("q9", "approved"));
    expect(p.app.get().questions).toMatchObject([{ busy: "approve" }]); // still "One moment…"
    answer(done("Moved 6 files to Bills."));
    await answering;
    expect(p.app.get().questions).toEqual([]);
    expect(job(p)).toMatchObject({ status: "done", result: "Moved 6 files to Bills." });
    p.app.dispose();
  });
  it.each([
    ["approved", "done", "Approved, and Plutos did it."],
    ["failed", "failed", "Approved, but it didn't work."],
    ["declined", "stopped", "The answer was no, so nothing was changed."],
  ])("if the words never come, how the question closed still tells (%s)", async (how, status, result) => {
    let answer!: (r: Reply) => void;
    const p = await waiting((req) => (req.type === "approve" ? new Promise<Reply>((r) => (answer = r)) : nothing()));
    const answering = p.app.answer("q9", true);
    await soon();
    emit(p.app, closed("q9", how));
    answer({ ok: false, why: "The connection dropped.", lost: true });
    await answering;
    expect(p.app.get().questions).toEqual([]);
    expect(job(p)).toMatchObject({ status, result });
    p.app.dispose();
  });
  it("answered somewhere else while this phone asks who you are, it ends that way", async () => {
    let finish!: () => void;
    const p = await waiting();
    p.d.approvalKey.sign = () => new Promise((r) => (finish = () => r({ ok: false, error: "cancelled" })));
    const answering = p.app.answer("q9", true);
    await soon();
    emit(p.app, closed("q9", "declined"));
    finish();
    await answering;
    expect(p.types()).not.toContain("approve");
    expect(p.app.get().questions).toEqual([]);
    expect(job(p)).toMatchObject({ status: "stopped", result: "The answer was no, so nothing was changed." });
    p.app.dispose();
  });
  it("a first answer from somewhere else wins over this phone's", async () => {
    const p = await waiting((req) => (req.type === "approve" ? { ok: false, why: "That question is no longer open." } : nothing()));
    const answering = p.app.answer("q9", true);
    emit(p.app, closed("q9", "declined"));
    await answering;
    expect(job(p)).toMatchObject({ status: "stopped", result: "The answer was no, so nothing was changed." });
    p.app.dispose();
  });
  it("whose time is up without a word from the computer isn't called unchanged", async () => {
    const p = await waiting();
    const tick = () => (p.app as unknown as { prune(): void }).prune();
    p.d.clock.t += 10 * 60_000 + 1_000;
    tick();
    expect(p.app.get().questions).toHaveLength(1); // the computer's word may be on its way
    p.d.clock.t += 5_000;
    tick();
    expect(p.app.get().questions).toEqual([]);
    // Someone may have said yes at the computer while this phone wasn't connected.
    expect(job(p)).toMatchObject({ status: "lost" });
    expect(job(p).result).toBeUndefined();
    p.app.dispose();
  });
  it("is never taken away while this phone is answering it", async () => {
    let answer!: (r: Reply) => void;
    const p = await waiting((req) => (req.type === "approve" ? new Promise<Reply>((r) => (answer = r)) : nothing()));
    const answering = p.app.answer("q9", true);
    await soon();
    p.d.clock.t += 11 * 60_000;
    (p.app as unknown as { prune(): void }).prune();
    expect(p.app.get().questions).toHaveLength(1);
    answer(done("Moved 6 files to Bills."));
    await answering;
    expect(job(p)).toMatchObject({ status: "done", result: "Moved 6 files to Bills." });
    p.app.dispose();
  });
  it("a question of nobody's here that then didn't work says why", async () => {
    const p = paired((req) => (req.type === "approve" ? { ok: true, res: { type: "error", data: { message: "The disk is full." } } } : nothing()));
    await p.app.init();
    p.live();
    emit(p.app, { type: "question", data: { ...ask, expires_in_secs: 600 } });
    const answering = p.app.answer("q9", true);
    await Promise.resolve();
    emit(p.app, closed("q9", "failed"));
    await answering;
    expect(p.app.get().questions).toEqual([]);
    expect(p.app.get().tasks).toMatchObject([{ mode: "computer", status: "failed", text: "Move 6 bills into one folder?", result: "The disk is full.", endedAt: p.d.clock.t }]);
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
  const asks = (goal: string): Ev => ({ type: "question", data: { ...startAsk(goal), expires_in_secs: 500 } });
  /** The connection was gone and is back: the computer says how it is, then sends the questions that are still open. */
  const back = (p: ReturnType<typeof paired>, how: object, ...open: Ev[]) => {
    const st = status(how);
    p.ev().onState("offline");
    p.live(st.protocol === 6 ? 3 : 2);
    p.ev().onStatus?.(st);
    for (const q of open) emit(p.app, q);
  };
  const after = (ms: number) => jest.advanceTimersByTimeAsync(ms);
  async function start(goal: string | null, reply = computer()) {
    const p = paired(reply);
    await p.app.init();
    p.live();
    if (goal) await run(p, goal);
    return p;
  }

  it("a question whose answer got lost on the way says so", async () => {
    const p = await start(null, (req) => (req.type === "ask" ? { ok: false, why: "The connection dropped.", lost: true } : nothing()));
    await p.app.sendTask("When is my electricity bill due?", "ask");
    expect(p.app.get().tasks[0]).toMatchObject({ status: "lost", result: "The connection dropped." });
    expect(p.app.get().tasks[0]!.endedAt).toBeDefined();
    p.app.dispose();
  });
  it("a screen job sent just before the connection dropped isn't called failed", async () => {
    const p = await start(null, (req) => (req.type === "do" ? { ok: false, why: "The connection dropped.", lost: true } : nothing()));
    p.ev().onState("offline");
    await p.app.sendTask("x", "do");
    expect(p.app.get().tasks[0]).toMatchObject({ status: "working" });
    // Back again, its question comes: a no to it ends the job.
    back(p, {}, asks("x"));
    expect(p.app.get().tasks[0]).toMatchObject({ status: "waiting", question: "start x" });
    await after(120_000);
    expect(p.app.get().tasks[0]).toMatchObject({ status: "waiting" });
    p.app.dispose();
  });
  it("a job that is still on the computer's screen goes on", async () => {
    const p = await start("x");
    back(p, { screen_session: true });
    await after(120_000);
    expect(p.app.get().tasks).toMatchObject([{ status: "working" }]);
    p.app.dispose();
  });
  it("a job that ended while the phone was away says that this phone has no news of it", async () => {
    const p = await start("x");
    emit(p.app, step(1, "Looking in Downloads"));
    back(p, {});
    await after(2_900);
    expect(p.app.get().tasks[0]).toMatchObject({ status: "working" }); // its question may still come
    await after(200);
    expect(p.app.get().tasks[0]).toMatchObject({ status: "lost" });
    expect(p.app.get().tasks[0]!.endedAt).toBeDefined();
    p.app.dispose();
  });
  it("news that comes right after the connection counts more than what the computer said before it", async () => {
    const p = await start("x");
    back(p, { screen_session: true });
    emit(p.app, step(3, "Done.", "done"));
    await after(10_000);
    expect(p.app.get().tasks).toMatchObject([{ status: "done" }]); // no second job for the one that just ended
    p.app.dispose();
  });

  // A job that waits for its yes isn't on the screen yet.
  it("a job that still waits for Start goes on waiting", async () => {
    const p = await start(null);
    await p.app.sendTask("x", "do");
    back(p, {}, asks("x"));
    await after(120_000);
    expect(p.app.get().tasks).toMatchObject([{ status: "waiting", question: "start x" }]);
    expect(p.app.get().questions).toHaveLength(1);
    p.app.dispose();
  });
  it("another job on the screen has its own line, and its own steps", async () => {
    const p = await start(null);
    await p.app.sendTask("mine", "do");
    back(p, { screen_session: true }, asks("mine"));
    await after(3_100);
    emit(p.app, step(4, "I'm working on it."));
    expect(p.app.get().tasks).toMatchObject([
      { text: "mine", status: "waiting", steps: [] },
      { mode: "computer", status: "working", steps: [{ n: 4 }] },
    ]);
    emit(p.app, step(5, "Done.", "done"));
    expect(p.app.get().tasks).toMatchObject([{ status: "waiting" }, { status: "done" }]);
    p.app.dispose();
  });
  it("when someone said yes to it meanwhile, it goes on as the same job", async () => {
    const p = await start(null);
    await p.app.sendTask("x", "do");
    back(p, { screen_session: true });
    await after(3_100);
    expect(p.app.get().questions).toEqual([]);
    expect(p.app.get().tasks).toMatchObject([{ text: "x", status: "working" }]);
    emit(p.app, step(1, "I'm working on it."));
    expect(p.app.get().tasks).toHaveLength(1);
    p.app.dispose();
    // The same, when its first step comes before the phone is sure that the question is gone.
    const q = await start(null);
    await q.app.sendTask("x", "do");
    back(q, { screen_session: true });
    emit(q.app, step(1, "I'm working on it."));
    await after(3_100);
    expect(q.app.get().tasks).toMatchObject([{ text: "x", status: "working", steps: [{ n: 1 }] }]);
    expect(q.app.get().questions).toEqual([]);
    q.app.dispose();
  });
  it("when its question is gone and nothing runs, this phone has no news of it", async () => {
    const p = await start(null);
    await p.app.sendTask("x", "do");
    back(p, {});
    await after(3_100);
    expect(p.app.get().questions).toEqual([]);
    expect(p.app.get().tasks).toMatchObject([{ status: "lost" }]);
    p.app.dispose();
  });
  // Jest calls timers that are due at the same moment in the order they were made. Android calls them in any order: here, the last one first.
  it("which of two timers comes first makes no difference to that", async () => {
    const make = globalThis.setTimeout;
    let n = 0;
    const lastFirst = jest.spyOn(globalThis, "setTimeout").mockImplementation(((f: () => void, ms = 0) => make(f, ms > 1_000 ? ms - ++n : ms)) as typeof setTimeout);
    const p = await start(null);
    await p.app.sendTask("x", "do");
    back(p, {});
    await after(3_200);
    lastFirst.mockRestore();
    expect(p.app.get().questions).toEqual([]);
    expect(p.app.get().tasks).toMatchObject([{ status: "lost" }]);
    p.app.dispose();
  });
  it.each([
    ["its time is up without a word from the computer", false],
    ["it went while this phone was asking who you are", true],
  ])("when its question is gone because %s, the phone asks how the computer is", async (_name, asking) => {
    const p = await start(null, computer((req) => (req.type === "subscribe" ? { ok: true, res: { type: "status", data: status() } } : nothing())));
    await p.app.sendTask("x", "do");
    if (asking) {
      let finish!: () => void;
      p.d.approvalKey.sign = () => new Promise((r) => (finish = () => r({ ok: false, error: "cancelled" })));
      const answering = p.app.answer("start x", true);
      await after(0);
      back(p, {});
      await after(10_000);
      expect(p.app.get().questions).toMatchObject([{ busy: "approve" }]);
      finish();
      await answering;
    } else {
      p.d.clock.t += 10 * 60_000 + 6_000;
      await after(1_000);
    }
    expect(p.app.get().questions).toEqual([]);
    await after(10_000);
    expect(p.app.get().tasks).toMatchObject([{ status: "lost" }]);
    p.app.dispose();
  });
  // Someone said no to both at the computer while the phone was away. The job on the screen makes the phone look twice.
  it.each([
    ["it looks again", undefined],
    ["the link's ten minutes are over", "expired"],
  ])("what this phone may have missed stays unknown while it asks who you are, also when %s", async (_name, then) => {
    const here = { ok: true, res: { type: "status", data: status() } } as const;
    const p = await start(null, (req) => (req.type === "subscribe" ? here : req.type === "ask" ? { ok: true, res: { type: "needs_approval", data: bills } } : computer()(req)));
    await p.app.sendTask("Put my bills in one folder", "ask");
    await p.app.sendTask("x", "do");
    let finish!: () => void;
    p.d.approvalKey.sign = () => new Promise((r) => (finish = () => r({ ok: false, error: "cancelled" })));
    back(p, {});
    const answering = p.app.answer("q9", true);
    await after(10_000);
    if (then) emit(p.app, closed("q9", then));
    expect(p.app.get().questions).toMatchObject([{ id: "q9", busy: "approve" }]);
    finish();
    await answering;
    expect(p.app.get().questions).toEqual([]);
    expect(p.app.get().tasks).toMatchObject([{ mode: "ask", status: "lost" }, { mode: "do", status: "lost" }]);
    expect(p.app.get().tasks[0]!.result).toBeUndefined();
    p.app.dispose();
  });
  it("a question that comes again after all is open, also while this phone asks who you are", async () => {
    const p = await start(null, (req) => (req.type === "ask" ? { ok: true, res: { type: "needs_approval", data: bills } } : computer()(req)));
    await p.app.sendTask("Put my bills in one folder", "ask");
    let finish!: () => void;
    p.d.approvalKey.sign = () => new Promise((r) => (finish = () => r({ ok: false, error: "cancelled" })));
    back(p, {});
    const answering = p.app.answer("q9", true);
    await after(4_000);
    emit(p.app, { type: "question", data: { ...bills, expires_in_secs: 500 } });
    finish();
    await answering;
    expect(p.app.get().questions).toMatchObject([{ id: "q9" }]);
    expect(p.app.get().questions[0]!.busy).toBeUndefined();
    expect(p.app.get().tasks).toMatchObject([{ status: "waiting" }]);
    p.app.dispose();
  });
  it("a yes whose answer got lost isn't the end of the job", async () => {
    const p = await start(null, (req) => (req.type === "approve" ? { ok: false, why: "Your computer didn't answer in time.", lost: true } : computer()(req)));
    await run(p, "x");
    expect(p.app.get().questions).toEqual([]);
    expect(p.app.get().tasks).toMatchObject([{ status: "working" }]);
    p.app.dispose();
  });

  // The computer does one job at a time, and counts its steps up.
  it("when the next job begins, the one before it is over", async () => {
    const p = await start("a");
    back(p, { protocol: 5 });
    await run(p, "b");
    expect(p.app.get().tasks).toMatchObject([{ text: "a", status: "lost" }, { text: "b", status: "working" }]);
    await after(120_000);
    expect(p.app.get().tasks[1]).toMatchObject({ status: "working" });
    p.app.dispose();
  });
  it("steps that start again at one are another job's", async () => {
    const p = await start("a");
    emit(p.app, step(6, "I'm working on it."));
    back(p, { screen_session: true });
    emit(p.app, step(1, "I'm working on it."));
    expect(p.app.get().tasks).toMatchObject([{ text: "a", status: "lost", steps: [{ n: 6 }] }, { mode: "computer", status: "working", steps: [{ n: 1 }] }]);
    p.app.dispose();
  });
  it("what the computer said before a job was asked for, or got its yes, says nothing about that job", async () => {
    const p = await start(null);
    back(p, {});
    await after(1_000);
    await run(p, "x");
    await after(10_000);
    expect(p.app.get().tasks).toMatchObject([{ status: "working" }]);
    p.app.dispose();
    const q = await start(null);
    await q.app.sendTask("x", "do");
    back(q, {});
    await after(1_000);
    await q.app.answer("start x", true);
    await after(10_000);
    expect(q.app.get().tasks).toMatchObject([{ status: "working" }]);
    q.app.dispose();
  });

  // Plutos 0.4.1 never says whether a job runs, but every job on its screen uses the cloud from start to end, and it says that.
  it("an older Plutos that uses the cloud may still be at it, however long it has been quiet", async () => {
    const pc = { cloud: true };
    const how = () => ({ protocol: 5, ...(pc.cloud && { cloud_in_use: true }) });
    const p = paired(computer((req) => (req.type === "subscribe" ? { ok: true, res: { type: "status", data: how() } } : nothing())), {}, how);
    await p.app.init();
    p.live(2);
    await run(p, "x");
    emit(p.app, step(1, "You moved the mouse, so I paused. Press Resume to carry on.", "paused"));
    back(p, how());
    p.sent.length = 0;
    await after(5 * 60_000);
    expect(p.app.get().tasks).toMatchObject([{ status: "waiting" }]); // and its Stop is still there
    expect(p.sent.length).toBeLessThanOrEqual(6); // it only asks once in a while
    pc.cloud = false;
    await after(64_000);
    expect(p.app.get().tasks).toMatchObject([{ status: "lost" }]);
    p.app.dispose();
  });
  it("an older Plutos that doesn't use the cloud has no job on its screen", async () => {
    const p = await start("x");
    emit(p.app, step(1, "I'm working on it."));
    back(p, { protocol: 5 });
    await after(3_100);
    expect(p.app.get().tasks).toMatchObject([{ status: "lost" }]);
    p.app.dispose();
  });
  // After an update the old link may go on beside the new Plutos. It leaves out what it doesn't know.
  it("an older link that says nothing about the screen isn't a computer with nothing on it", async () => {
    const p = await start("x");
    p.ev().onState("offline");
    p.live(2);
    p.ev().onStatus?.({ protocol: 6, cloud_in_use: true });
    await after(10_000);
    expect(p.app.get().tasks).toMatchObject([{ status: "working" }]);
    p.app.dispose();
  });
  it("the news of another job never goes to one this phone has lost, though each comes twice", async () => {
    const p = await start("x");
    emit(p.app, step(2, "I'm working on it."));
    back(p, { protocol: 5 });
    await after(64_000);
    expect(p.app.get().tasks).toMatchObject([{ text: "x", status: "lost" }]);
    twice(p.app, step(1, "I'm working on it."));
    twice(p.app, step(7, "Done. The window is open.", "done"));
    expect(p.app.get().tasks).toMatchObject([
      { text: "x", status: "lost" },
      { mode: "computer", status: "done", result: "Done. The window is open." },
    ]);
    expect(p.app.get().tasks[0]!.result).toBeUndefined();
    p.app.dispose();
  });
  // Plutos started again, or had too much to tell: the link passes on how it is now.
  it("news of how the computer is settles what went on, without end", async () => {
    const how = { ok: true, res: { type: "status", data: { protocol: 5 } } } as const;
    const p = await start("x", computer((req) => (req.type === "subscribe" ? how : nothing())));
    emit(p.app, step(1, "I'm working on it."));
    p.sent.length = 0;
    emit(p.app, { type: "status", data: { protocol: 5 } });
    await after(3_100);
    expect(p.app.get().tasks).toMatchObject([{ status: "lost" }]);
    expect(p.types().filter((t) => t === "subscribe")).toHaveLength(1);
    p.app.dispose();
  });
  it("a yes from somewhere else that began nothing doesn't say that it works for ever", async () => {
    const p = await start(null, computer((req) => (req.type === "subscribe" ? { ok: true, res: { type: "status", data: { protocol: 5 } } } : nothing())));
    await p.app.sendTask("x", "do");
    emit(p.app, closed("start x", "approved"));
    expect(p.app.get().tasks).toMatchObject([{ status: "working" }]);
    await after(7_000);
    expect(p.app.get().tasks).toMatchObject([{ status: "lost" }]);
    // One that did begin says so at once, and nothing is asked.
    await p.app.sendTask("y", "do");
    p.sent.length = 0;
    emit(p.app, closed("start y", "approved"));
    emit(p.app, step(0, "I'm working on it."));
    await after(7_000);
    expect(p.app.get().tasks.at(-1)).toMatchObject({ text: "y", status: "working" });
    expect(p.types()).not.toContain("subscribe");
    p.app.dispose();
  });
  it("a question that comes back makes its job wait for it again", async () => {
    const p = await start(null);
    await p.app.sendTask("x", "do");
    back(p, {});
    await after(3_100);
    expect(p.app.get().tasks).toMatchObject([{ status: "lost" }]);
    p.app.putAway(p.app.get().tasks[0]!.id);
    emit(p.app, asks("x"));
    expect(p.app.get().tasks).toMatchObject([{ status: "waiting", question: "start x" }]);
    expect(p.app.get().tasks[0]!.away).toBeFalsy();
    expect(p.app.get().tasks[0]!.endedAt).toBeUndefined();
    p.app.dispose();
  });
  it("shows a job that was already running when the phone connects", async () => {
    const p = await start(null);
    p.ev().onStatus?.(status({ screen_session: true }));
    expect(p.app.get().tasks).toMatchObject([{ mode: "computer", status: "working", text: "A job on your computer" }]);
    await after(3_100);
    expect(p.app.get().tasks).toHaveLength(1);
    p.app.dispose();
  });
  it("a question that is sent again stays; one that isn't goes, with its job", async () => {
    const p = await start(null, (req) => (req.type === "ask" ? { ok: true, res: { type: "needs_approval", data: { id: "mine", summary: "Delete 5 files?" } } } : nothing()));
    await p.app.sendTask("Tidy my Downloads folder", "ask");
    const other: Ev = { type: "question", data: { id: "other", summary: "Open Settings?", expires_in_secs: 500 } };
    emit(p.app, other);
    expect(p.app.get().questions).toHaveLength(2);
    back(p, {}, other);
    expect(p.app.get().questions).toHaveLength(2);
    await after(3_100);
    expect(p.app.get().questions.map((q) => q.id)).toEqual(["other"]);
    expect(p.app.get().tasks[0]).toMatchObject({ status: "lost" });
    expect(p.app.get().tasks[0]!.result).toBeUndefined();
    p.app.dispose();
  });
  it("a question left over from a job that was stopped goes too", async () => {
    // Plutos 0.4.1 drops it without a word.
    const p = await start("x", computer((req) => (req.type === "subscribe" ? { ok: true, res: { type: "status", data: { protocol: 5 } } } : nothing())));
    emit(p.app, { type: "question", data: { id: "click", summary: 'Click "Send"', approve_label: "Click", expires_in_secs: 600 } });
    p.sent.length = 0;
    emit(p.app, step(3, "Stopped. I won't do anything more.", "stopped"));
    await after(0);
    expect(p.types()).toContain("subscribe");
    await after(3_100);
    expect(p.app.get().questions).toEqual([]);
    expect(p.app.get().tasks).toMatchObject([{ status: "stopped" }]);
    p.app.dispose();
  });
});

/** A change that waits for a yes, and the computer it is on. */
const bills = { id: "q9", summary: "Move 6 bills into one folder?", details: ["Electricity.pdf"], approve_label: "Move them", where: "device" as const };
const refused = (message: string): Reply => ({ ok: true, res: { type: "refused", data: { message } } });

describe("a locked computer", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  const after = (ms: number) => jest.advanceTimersByTimeAsync(ms);
  const LOCKED = "Your computer is locked. Unlock it first, then answer.";
  /** A computer that can be locked. While it is, it says how it is and refuses everything else. */
  async function desk() {
    const pc = { locked: false, next: bills.id };
    const how = () => ({ protocol: 5, locked: pc.locked });
    const p = paired(
      computer((req) => {
        if (req.type === "subscribe") return { ok: true, res: { type: "status", data: how() } };
        if (pc.locked) return refused("I can do that after you unlock.");
        if (req.type === "ask") return { ok: true, res: { type: "needs_approval", data: { ...bills, id: pc.next } } };
        if (req.type === "approve") return done("Moved 6 files to Bills.");
        return nothing();
      }),
      {},
      how,
    );
    await p.app.init();
    p.live(2);
    const back = () => {
      p.ev().onState("offline");
      p.live(2);
      p.ev().onStatus?.(how() as never);
    };
    return { ...p, pc, back };
  }

  it("keeps its questions to itself, so the phone keeps the ones it knows, with their jobs", async () => {
    const p = await desk();
    await p.app.sendTask("Put my bills in one folder", "ask");
    await p.app.sendTask("Tidy my Downloads folder", "do");
    p.pc.locked = true;
    p.back();
    await after(120_000);
    expect(p.app.get().questions.map((q) => q.id)).toEqual(["q9", "start Tidy my Downloads folder"]);
    expect(p.app.get().tasks.map((t) => t.status)).toEqual(["waiting", "waiting"]);
    p.app.dispose();
  });
  it("takes no answer, and would use the question up: the phone looks first, and asks for no fingerprint", async () => {
    const p = await desk();
    const sign = jest.fn(p.d.approvalKey.sign);
    p.d.approvalKey.sign = sign;
    await p.app.sendTask("Put my bills in one folder", "ask");
    p.pc.locked = true;
    for (const yes of [true, false]) {
      await p.app.answer("q9", yes);
      expect(p.app.get().questions).toMatchObject([{ id: "q9", error: LOCKED }]);
      expect(p.app.get().questions[0]!.busy).toBeUndefined();
    }
    expect(sign).not.toHaveBeenCalled();
    expect(p.types()).not.toContain("approve");
    expect(p.types()).not.toContain("decline");
    expect(p.app.get().tasks).toMatchObject([{ status: "waiting" }]);
    // Unlocked again, the same question takes the answer.
    p.pc.locked = false;
    await p.app.answer("q9", true);
    expect(p.app.get().tasks).toMatchObject([{ status: "done", result: "Moved 6 files to Bills." }]);
    p.app.dispose();
  });
  it("never says when it's unlocked, so the phone asks now and then, and then looks again", async () => {
    const p = await desk();
    expect(p.app.get().locked).toBe(false);
    p.pc.locked = true;
    p.back();
    expect(p.app.get().locked).toBe(true);
    await after(0);
    p.sent.length = 0;
    await after(60_000);
    expect(p.app.get().locked).toBe(true);
    expect(p.types().every((t) => t === "subscribe")).toBe(true);
    expect(p.sent.length).toBeGreaterThanOrEqual(3);
    expect(p.sent.length).toBeLessThanOrEqual(5);
    // Another connection meanwhile: it still says so, and doesn't ask for what it wouldn't get.
    const said: boolean[] = [];
    const stop = p.app.subscribe(() => said.push(p.app.get().locked));
    p.sent.length = 0;
    p.back();
    await after(0);
    stop();
    expect(said).not.toContain(false);
    expect(p.types()).toEqual([]);
    p.pc.locked = false;
    p.d.clock.t += 76_000;
    await after(16_000);
    expect(p.app.get().locked).toBe(false);
    expect(p.types().filter((t) => t !== "subscribe")).toEqual(["history", "snapshot"]);
    p.sent.length = 0;
    await after(60_000);
    expect(p.types()).toEqual([]);
    p.app.dispose();
  });
  // Its link shows each phone the open questions once per connection, and takes answers only to those.
  it("once unlocked, shows the questions again before it takes an answer", async () => {
    const p = await desk();
    await p.app.sendTask("Put my bills in one folder", "ask");
    p.pc.locked = true;
    p.back();
    await after(0);
    p.pc.locked = false;
    p.sent.length = 0;
    await p.app.answer("q9", true);
    expect(p.types().filter((t) => t === "subscribe" || t === "approve")).toEqual(["subscribe", "approve"]);
    expect(p.app.get().locked).toBe(false);
    p.app.dispose();
  });
  it("a question doesn't go on saying that it's locked once it isn't", async () => {
    const p = await desk();
    await p.app.sendTask("Put my bills in one folder", "ask");
    p.pc.locked = true;
    await p.app.answer("q9", true);
    expect(p.app.get().questions).toMatchObject([{ error: LOCKED }]);
    p.pc.locked = false;
    const again: Ev = { type: "question", data: { ...bills, expires_in_secs: 500 } };
    await after(15_000);
    emit(p.app, again);
    expect(p.app.get().locked).toBe(false);
    expect(p.app.get().questions).toHaveLength(1);
    expect(p.app.get().questions[0]!.error).toBeUndefined();
    p.app.dispose();
  });
  // Someone answered at the computer while this phone was away, and then locked it.
  it("doesn't make the phone forget that it was away", async () => {
    const p = await desk();
    await p.app.sendTask("Put my bills in one folder", "ask");
    p.pc.locked = true;
    p.back();
    await after(60_000);
    expect(p.app.get().tasks).toMatchObject([{ status: "waiting" }]);
    p.pc.locked = false;
    await after(18_200);
    expect(p.app.get().questions).toEqual([]);
    expect(p.app.get().tasks).toMatchObject([{ status: "lost" }]);
    // That is settled then: a question that goes while this phone listens is being worked on.
    p.pc.next = "q10";
    await p.app.sendTask("Put my bills in one folder", "ask");
    p.pc.locked = true;
    await p.app.answer("q10", true);
    p.pc.locked = false;
    await after(18_200);
    expect(p.app.get().questions).toEqual([]);
    expect(p.app.get().tasks.at(-1)).toMatchObject({ status: "working" });
    p.app.dispose();
  });
  it("isn't what a new computer, or the demo, starts with", async () => {
    const p = await desk();
    p.pc.locked = true;
    p.back();
    await p.app.forget();
    expect(p.app.get().locked).toBe(false);
    p.sent.length = 0;
    await after(60_000);
    expect(p.types()).toEqual([]);
    p.app.dispose();
  });
});

describe("news that comes late", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  const after = (ms: number) => jest.advanceTimersByTimeAsync(ms);
  const job = (p: { app: App }) => p.app.get().tasks[0]!;
  // The link waits two minutes for an answer. Putting an app on the computer can take longer.
  const slow: Reply = { ok: false, why: "The assistant isn't answering right now.", lost: true };
  const how = { ok: true, res: { type: "status", data: { protocol: 5 } } } as const;
  /** An app waits for a yes; `then` answers it. */
  async function waiting(then: (req: Request) => Reply | Promise<Reply>) {
    const p = paired((req) => (req.type === "ask" ? { ok: true, res: { type: "needs_approval", data: bills } } : req.type === "subscribe" ? how : then(req)));
    await p.app.init();
    p.live(2);
    await p.app.sendTask("Put my bills in one folder", "ask");
    return p;
  }

  it.each([
    ["approved", "done", "Approved, and Plutos did it."],
    ["failed", "failed", "Approved, but it didn't work."],
  ])("a yes to something long goes on until the computer says how it went (%s)", async (end, status, result) => {
    const p = await waiting((req) => (req.type === "approve" ? slow : nothing()));
    await p.app.answer("q9", true);
    expect(p.app.get().questions).toEqual([]);
    expect(job(p)).toMatchObject({ status: "working" });
    expect(job(p).endedAt).toBeUndefined();
    await after(5 * 60_000);
    expect(job(p)).toMatchObject({ status: "working" });
    p.d.clock.t += 5 * 60_000;
    emit(p.app, closed("q9", end));
    expect(job(p)).toMatchObject({ status, result, endedAt: p.d.clock.t });
    p.app.dispose();
  });
  it.each([
    ["the connection was gone for a moment", true],
    ["Plutos started again", false],
  ])("it has no news of it when %s, until the computer says it after all", async (_name, gone) => {
    const p = await waiting((req) => (req.type === "approve" ? slow : nothing()));
    await p.app.answer("q9", true);
    if (gone) {
      p.ev().onState("offline");
      p.live(2);
      p.ev().onStatus?.({ protocol: 5 });
    } else emit(p.app, { type: "status", data: { protocol: 5 } });
    await after(3_100);
    expect(job(p)).toMatchObject({ status: "lost" });
    expect(job(p).result).toBeUndefined();
    emit(p.app, closed("q9", "approved"));
    expect(job(p)).toMatchObject({ status: "done", result: "Approved, and Plutos did it." });
    p.app.dispose();
  });
  // The computer tells that a question is answered only when the work is done. Until then this phone still shows it.
  it("a yes after one at the computer isn't called failed: it's at work", async () => {
    const p = await waiting((req) => (req.type === "approve" ? { ok: true, res: { type: "error", data: { message: "That request isn't waiting any more, so nothing was changed." } } } : nothing()));
    await p.app.answer("q9", true);
    expect(p.app.get().questions).toEqual([]);
    expect(p.app.get().tasks).toMatchObject([{ status: "working" }]);
    emit(p.app, closed("q9", "approved"));
    expect(job(p)).toMatchObject({ status: "done", result: "Approved somewhere else, and Plutos did it." });
    p.app.dispose();
  });
  it("a no after a yes at the computer is put right when the work is done", async () => {
    const p = await waiting((req) => (req.type === "decline" ? done("Okay, I won't do that.") : nothing()));
    await p.app.answer("q9", false);
    expect(job(p)).toMatchObject({ status: "stopped" });
    emit(p.app, closed("q9", "approved"));
    expect(job(p)).toMatchObject({ status: "done", result: "Approved somewhere else, and Plutos did it." });
    p.app.dispose();
  });
  it.each([
    ["approved", "done", "Approved somewhere else, and Plutos did it."],
    ["failed", "failed", "Approved somewhere else, but it didn't work."],
  ])("time that ran out while the work went on is put right too (%s)", async (end, status, result) => {
    const p = await waiting(nothing);
    emit(p.app, closed("q9", "expired"));
    expect(job(p)).toMatchObject({ status: "failed", result: "That question ran out of time. Ask again if you still want it." });
    emit(p.app, closed("q9", end));
    expect(job(p)).toMatchObject({ status, result });
    p.app.dispose();
  });
  it("a question that is gone while this phone was connected is being worked on", async () => {
    const p = await waiting((req) => (req.type === "approve" ? { ok: false, why: "That question was already answered." } : nothing()));
    await p.app.answer("q9", true);
    expect(p.app.get().questions).toMatchObject([{ error: "That question was already answered." }]);
    await after(3_100);
    expect(p.app.get().questions).toEqual([]);
    expect(job(p)).toMatchObject({ status: "working" });
    emit(p.app, closed("q9", "expired")); // the link counts ten minutes whatever happens at the computer
    expect(job(p)).toMatchObject({ status: "working" });
    emit(p.app, closed("q9", "approved"));
    expect(job(p)).toMatchObject({ status: "done", result: "Approved somewhere else, and Plutos did it." });
    p.app.dispose();
  });
  it("the link's ten minutes say nothing about a change whose question was gone before they were over", async () => {
    const p = await waiting(nothing);
    p.ev().onState("offline");
    p.live(2);
    p.ev().onStatus?.({ protocol: 5 });
    await after(3_100);
    expect(job(p)).toMatchObject({ status: "lost" });
    emit(p.app, closed("q9", "expired")); // someone said yes in the ninth minute, and it's still at it
    expect(job(p)).toMatchObject({ status: "lost" });
    expect(job(p).result).toBeUndefined();
    emit(p.app, closed("q9", "approved"));
    expect(job(p)).toMatchObject({ status: "done", result: "Approved somewhere else, and Plutos did it." });
    p.app.dispose();
  });
  it("a no that nobody confirms isn't work that goes on", async () => {
    const p = await waiting((req) => (req.type === "decline" ? slow : nothing()));
    await p.app.answer("q9", false);
    expect(p.app.get().questions).toEqual([]);
    expect(job(p)).toMatchObject({ status: "lost" });
    emit(p.app, closed("q9", "declined"));
    expect(job(p)).toMatchObject({ status: "stopped", result: "The answer was no, so nothing was changed." });
    p.app.dispose();
  });
  it.each([true, false])("an answer on a connection that turns out to be dead can be given again (yes: %s)", async (yes) => {
    const p = await waiting((req) => {
      if (req.type !== "approve" && req.type !== "decline") return nothing();
      p.ev().onState("offline");
      return { ok: false, why: "Your computer didn't answer in time.", lost: true };
    });
    await p.app.answer("q9", yes);
    expect(p.app.get().questions).toMatchObject([{ id: "q9", error: "Your computer didn't answer in time." }]);
    expect(p.app.get().questions[0]!.busy).toBeUndefined();
    expect(job(p)).toMatchObject({ status: "waiting" });
    p.app.dispose();
  });
  // That the question wasn't sent again says less than the computer's own word.
  it("what came while this phone was answering isn't replaced by a guess", async () => {
    let answer!: (r: Reply) => void;
    const p = await waiting((req) => (req.type === "approve" ? new Promise<Reply>((r) => (answer = r)) : nothing()));
    const answering = p.app.answer("q9", true);
    await after(0);
    emit(p.app, closed("q9", "approved"));
    emit(p.app, { type: "status", data: { protocol: 5 } });
    await after(3_100);
    answer({ ok: true, res: { type: "error", data: { message: "That request isn't waiting any more, so nothing was changed." } } });
    await answering;
    expect(job(p)).toMatchObject({ status: "done", result: "Approved somewhere else, and Plutos did it." });
    p.app.dispose();
  });
  it.each([
    [true, done("Moved 6 files to Bills."), "approved", "done", "Moved 6 files to Bills."],
    [true, { ok: true, res: { type: "error", data: { message: "The disk is full." } } } as Reply, "failed", "failed", "The disk is full."],
    [false, done("Okay, I won't do that."), "declined", "stopped", "Okay, I won't do that."],
  ])("never takes away what the computer itself said (yes: %s)", async (yes, reply, end, status, result) => {
    const p = await waiting((req) => (req.type === "approve" || req.type === "decline" ? reply : nothing()));
    await p.app.answer("q9", yes);
    p.d.clock.t += 1000;
    emit(p.app, closed("q9", end));
    expect(job(p)).toMatchObject({ status, result, endedAt: p.d.clock.t - 1000 });
    p.app.dispose();
  });
  it("doesn't begin a job again that the computer turned down", async () => {
    const p = paired((req) => (req.type === "approve" ? refused("I'm already using your computer for another job.") : computer()(req)));
    await p.app.init();
    p.live(2);
    await p.app.sendTask("x", "do");
    await p.app.answer("start x", true);
    emit(p.app, closed("start x", "approved"));
    expect(job(p)).toMatchObject({ status: "failed", result: "I'm already using your computer for another job." });
    p.app.dispose();
  });
});

describe("the last news of a job", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  it("counts more than a computer that still says one runs", async () => {
    const p = paired(computer((req) => (req.type === "subscribe" ? { ok: true, res: { type: "status", data: { protocol: 6, screen_session: true } } } : nothing())));
    await p.app.init();
    p.live();
    await run(p, "x");
    emit(p.app, { type: "question", data: { id: "other", summary: "Open Settings?", expires_in_secs: 600 } });
    emit(p.app, step(3, "Done.", "done"));
    await jest.advanceTimersByTimeAsync(10_000);
    expect(p.app.get().tasks).toMatchObject([{ status: "done" }]);
    p.app.dispose();
  });
});

describe("what Home needs", () => {
  const shot = { ok: true, res: { type: "snapshot", data: { width: 720, height: 450, jpeg_base64: "AAAA" } } } as const;
  const history = {
    ok: true,
    res: { type: "history", data: [{ at_unix: 100, summary: "Rename 1 file" }, { at_unix: 300, summary: "Set brightness to 80%", by: null }, { at_unix: 200, summary: "Move 4 files", by: "Asha's phone", change_id: "c4" }] },
  } as const;
  const reply = computer((req) => (req.type === "snapshot" ? shot : req.type === "history" ? history : { ok: false, why: "x" }));

  it("on connecting it asks for the changes, then one picture, one after the other", async () => {
    const p = paired(reply);
    await p.app.init();
    p.live();
    await soon();
    expect(p.types()).toEqual(["history", "snapshot"]);
    expect(p.app.get().earlier).toEqual([
      { at: 300_000, text: "Set brightness to 80%", by: null },
      { at: 200_000, text: "Move 4 files", by: "Asha's phone", change: "c4" },
      { at: 100_000, text: "Rename 1 file", by: null },
    ]);
    expect(p.app.get().shot).toMatchObject({ status: "ready", url: "data:image/jpeg;base64,AAAA" });
    // A blink of the connection doesn't look at the screen again.
    p.live();
    await soon();
    expect(p.types()).toEqual(["history", "snapshot", "history"]);
    p.app.dispose();
  });
  it("looks again after a picture that didn't come, however new the last one is", async () => {
    let locked = false;
    const p = paired((req) => (req.type === "snapshot" && locked ? { ok: true, res: { type: "refused", data: { message: "I can do that after you unlock." } } } : reply(req)));
    await p.app.init();
    p.live();
    await soon();
    locked = true;
    p.d.clock.t += 10_000;
    await p.app.refreshScreen();
    expect(p.app.get().shot).toMatchObject({ status: "error", message: "I can do that after you unlock." });
    locked = false;
    p.d.clock.t += 10_000;
    p.live();
    await soon();
    expect(p.app.get().shot).toMatchObject({ status: "ready", at: p.d.clock.t });
    p.app.dispose();
  });
  it("after a job it looks again, at the screen and at the changes", async () => {
    const p = paired(reply);
    await p.app.init();
    p.live();
    await soon();
    await run(p, "x");
    p.sent.length = 0;
    p.d.clock.t += 10_000;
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
    await run(p, "x");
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
  // The computer goes on offering Allow: only the person can end it there.
  const DIFFERENT =
    "The codes were different, so this phone isn't paired. Choose Deny on your computer too, then make a new code. If you already chose Allow there, remove the phone from its list.";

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
