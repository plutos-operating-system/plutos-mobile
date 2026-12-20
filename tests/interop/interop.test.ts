// The proof that the phone app's Noise code and the real pikko-link agree:
// pair with a real pikko-linkd through a real plutos-relay (tag v0.1.0), then
// send an allowed request and see it reach (a pretend) agentd, send a
// forbidden one and see it refused, answer a question, and get removed.
import { toBase64 } from "../../src/link/bytes";
import { randomSecret, rawStaticKey } from "../../src/noise/noise";
import { WebSocket as NodeWS } from "./node-ws";
import { LinkClient, type ConnState } from "../../src/link/client";
import { pair } from "../../src/link/pairing";
import { parseQr } from "../../src/link/qrlink";
import type { Ev, Hello } from "../../src/link/protocol";
import { answerMessage } from "../../src/native/approvalKey";
import { App } from "../../src/state/app";
import { Rig, waitFor } from "./rig";
import { SoftApprovalKey } from "./softkey";

// What the store needs from the phone itself. Nothing here uses it.
jest.mock("react-native-keychain", () => ({}));
jest.mock("react-native-device-info", () => ({ getDeviceName: async () => "Pixel" }));

let rig: Rig;
beforeAll(async () => {
  rig = await Rig.start();
}, 600_000); // the first run compiles the relay and the link
afterAll(async () => {
  await rig?.stop();
});
/** What a test opened. One that fails leaves it open, and then this program would never end. */
const opened: { dispose(): void }[] = [];
afterEach(() => {
  for (const o of opened.splice(0)) o.dispose();
});

async function pairPhone(name: string) {
  const qr = parseQr(`https://phone.invalid/#${await rig.qrFragment()}`, { allowLocalWs: true });
  if (!qr.ok) throw new Error("the QR link did not parse");
  const secret = randomSecret();
  const key = rawStaticKey(secret);
  const approval = new SoftApprovalKey();
  let phoneCode = "";
  const done = pair(qr.link, name, key, await approval.create(), { onCode: (c) => (phoneCode = c) }, { WS: NodeWS });
  // The computer shows the same name and the same code.
  let shown: Record<string, any> = {};
  await waitFor("the pairing request on the computer", async () => {
    shown = await rig.control({ cmd: "pair_status" });
    return shown.state === "request";
  });
  expect(shown.name).toBe(name);
  expect(shown.code).toBe(phoneCode);
  expect(phoneCode).toMatch(/^\d{4}$/);
  // Nothing is stored before Allow.
  expect((await rig.control({ cmd: "phones" })).phones).toHaveLength(0);
  expect(await rig.allow(phoneCode)).toBe(true);
  const paired = await done;
  return { qr: qr.link, key, paired, approval, secret, name };
}

/** The app itself, without its screens, as a phone that was paired before. */
async function open(p: Awaited<ReturnType<typeof pairPhone>>) {
  const app = new App({
    load: async () => ({
      version: 2,
      linkKey: toBase64(p.secret),
      approvalKey: "",
      computerKey: toBase64(p.qr.computerKey),
      room: p.paired.room,
      relay: p.qr.relay,
      computerName: p.paired.name,
      level: p.paired.level,
      pairedAt: Date.now(),
      phoneName: p.name,
    }),
    save: async () => {},
    forget: async () => {},
    WS: NodeWS,
    now: () => Date.now(),
    deviceName: async () => p.name,
    approvalKey: p.approval,
    clientTimings: { backoff: [200] },
  });
  opened.push(app);
  await app.init();
  return app;
}

function connect(p: Awaited<ReturnType<typeof pairPhone>>, over: Partial<ConstructorParameters<typeof LinkClient>[0]> = {}) {
  const states: ConnState[] = [];
  const events: Ev[] = [];
  let hello: Hello | null = null;
  const client = new LinkClient(
    { relay: p.qr.relay, room: p.paired.room, computerKey: p.qr.computerKey, key: p.key, WS: NodeWS, ...over },
    { onState: (s) => states.push(s), onHello: (h) => (hello = h), onEvent: (e) => events.push(e) },
  );
  opened.push({ dispose: () => client.stop() });
  client.start();
  return { client, states, events, hello: () => hello };
}

describe("the phone app against the real link and relay", () => {
  it("pairs, connects with IK, sends an allowed request, and a refused one stays refused", async () => {
    const phone = await pairPhone("Pixel 8");
    expect(phone.paired.name).toBe("Test PC");
    expect(phone.paired.level).toBe("view_and_approve");
    const stored = (await rig.control({ cmd: "phones" })).phones;
    expect(stored).toHaveLength(1);
    expect(stored[0].name).toBe("Pixel 8");

    const c = connect(phone);
    await waitFor("the connection to go live", () => c.client.state === "live");
    expect(c.hello()?.name).toBe("Test PC");
    expect(c.hello()?.level).toBe("view_and_approve");

    // An allowed request reaches agentd, stamped with the phone's name.
    const asked = await c.client.request({ type: "ask", text: "make my timetable" });
    expect(asked.ok).toBe(true);
    if (asked.ok) expect(asked.res.type).toBe("needs_approval");
    const reached = rig.agentd.phoneRequests().filter((r) => r.request.type === "ask");
    expect(reached).toHaveLength(1);
    expect(reached[0]!.from).toBe("Pixel 8");
    expect(reached[0]!.request.text).toBe("make my timetable");

    // The question arrives as an event; answering it closes it.
    await waitFor("the question event", () => c.events.some((e) => e.type === "question"));
    const q = c.events.find((e) => e.type === "question");
    if (q?.type !== "question") throw new Error("no question");
    expect(q.data.summary).toBe("Delete 5 files?");
    // An approve whose signature covers a different question is refused, and never reaches agentd.
    const room = phone.paired.room;
    const other = "00000000-0000-4000-8000-000000000000";
    const wrongId = await phone.approval.sign(answerMessage(room, other, true), "x");
    const wrongAnswer = await phone.approval.sign(answerMessage(room, q.data.id, false), "x");
    const seenBefore = rig.agentd.seen.length;
    for (const bad of [wrongId, wrongAnswer]) {
      if (!bad.ok) throw new Error("the rig key did not sign");
      const refused = await c.client.request({ type: "approve", id: q.data.id, sig: bad.sig });
      expect(refused.ok).toBe(false);
      if (!refused.ok) expect(refused.why).toBe("That answer couldn't be checked. Try again.");
    }
    expect(rig.agentd.seen.length).toBe(seenBefore);
    expect(c.events.some((e) => e.type === "question_closed")).toBe(false);

    // The right signature goes through.
    const good = await phone.approval.sign(answerMessage(room, q.data.id, true), "Delete 5 files?");
    if (!good.ok) throw new Error("the rig key did not sign");
    const ok = await c.client.request({ type: "approve", id: q.data.id, sig: good.sig });
    expect(ok.ok).toBe(true);
    expect(rig.agentd.phoneRequests().some((r) => r.request.type === "approve" && r.request.id === q.data.id)).toBe(true);
    await waitFor("the question to close", () => c.events.some((e) => e.type === "question_closed"));

    // A job on the screen asks first. Its details come with the question, and after the yes its steps.
    const job = await c.client.request({ type: "do", goal: "open the settings page" });
    if (!job.ok || job.res.type !== "needs_approval") throw new Error("a job on the screen didn't ask first");
    const start = job.res.data;
    expect(start).toMatchObject({ summary: "Use your computer to: open the settings page", approve_label: "Start", where: "cloud", not_run: [] });
    expect(start.details?.at(-1)).toBe("This uses a cloud model. It will see your screen (with passwords hidden).");
    await waitFor("the same question as an event", () => c.events.some((e) => e.type === "question" && e.data.id === start.id));
    const told = c.events.find((e) => e.type === "question" && e.data.id === start.id);
    expect(told?.type === "question" && told.data.details).toEqual(start.details);
    const startYes = await phone.approval.sign(answerMessage(room, start.id, true), start.summary);
    if (!startYes.ok) throw new Error("the rig key did not sign");
    const begun = await c.client.request({ type: "approve", id: start.id, sig: startYes.sig });
    expect(begun.ok && begun.res.type === "session" && begun.res.data.phase).toBe("starting");
    await waitFor("its steps", () => c.events.some((e) => e.type === "progress" && e.data.step === 2));
    const stopped = await c.client.request({ type: "stop" });
    expect(stopped.ok && stopped.res.type === "done" && stopped.res.data.message).toBe("Stopped. I won't do anything more.");
    await waitFor("the news that it stopped", () => c.events.some((e) => e.type === "session" && e.data.phase === "stopped"));

    // A request that is not on the allow-list is refused, and never reaches agentd.
    const before = rig.agentd.seen.length;
    for (const type of ["set_tier", "set_cloud_key", "Ask", "ask ", "invoke", "undo", "look", "on_behalf"]) {
      const r = await c.client.request({ type, text: "x", id: "x" } as never);
      expect({ type, ok: r.ok }).toEqual({ type, ok: false });
      if (!r.ok) expect(r.why).toBe("That isn't something a phone can do.");
    }
    expect(rig.agentd.seen.length).toBe(before);
    expect(rig.agentd.phoneRequests().some((r) => ["set_tier", "set_cloud_key", "Ask", "ask ", "invoke", "undo", "look", "on_behalf"].includes(r.request.type))).toBe(false);

    // A picture comes back.
    const shot = await c.client.request({ type: "snapshot" });
    expect(shot.ok && shot.res.type === "snapshot").toBe(true);

    // The person lowers this phone to view-only: the same connection is now refused task requests.
    const id = stored[0].id as string;
    expect((await rig.control({ cmd: "set_level", id, level: "view_only" })).ok).toBe(true);
    const denied = await c.client.request({ type: "ask", text: "again" });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.why).toBe("This phone can only look, not change anything.");
    expect((await c.client.request({ type: "status" })).ok).toBe(true);

    // Removing the phone ends its connection, and nothing it sends is answered.
    expect(await rig.remove(id)).toBe(true);
    await waitFor("the end of the connection", () => c.client.state === "unreachable");
    c.client.stop();

    // A fresh connection by the removed phone gets no reply at all.
    const again = connect(phone, { replyMs: 600, unreachableAfter: 1, backoff: [60_000] });
    await waitFor("the unreachable state", () => again.client.state === "unreachable");
    expect(again.hello()).toBeNull();
    again.client.stop();
  });

  it("shows a connected phone a question raised on the computer by itself", async () => {
    // agentd's question ids are UUIDs; the link skips an event it can't read,
    // so the pretend agentd refuses to send any other id (the e2e rig once did).
    expect(() => rig.agentd.emit({ type: "question", data: { id: "e2e-question", summary: "x", expires_in_secs: 600 } })).toThrow(/UUIDs/);

    const phone = await pairPhone("Pixel 9");
    const c = connect(phone);
    await waitFor("the connection to go live", () => c.client.state === "live");
    // A round trip after the subscribe the client sends on connect: the link now forwards events.
    expect((await c.client.request({ type: "status" })).ok).toBe(true);

    const q = rig.agentd.raise({ summary: "Empty the bin?", details: ["12 files"], approve_label: "Empty", where: "device" });
    await waitFor("the raised question", () => c.events.some((e) => e.type === "question" && e.data.id === q.id));
    const ev = c.events.find((e) => e.type === "question" && e.data.id === q.id);
    if (ev?.type !== "question") throw new Error("no question");
    expect(ev.data.summary).toBe("Empty the bin?");
    expect(ev.data.details).toEqual(["12 files"]);
    expect(ev.data.where).toBe("device");
    c.client.stop();
    const id = (await rig.control({ cmd: "phones" })).phones.find((p: { name: string }) => p.name === "Pixel 9").id as string;
    expect(await rig.remove(id)).toBe(true);
  });

  // What the app says about a job rests on how the real link behaves here.
  it("a locked computer takes no answer and keeps its questions, and the app loses neither", async () => {
    const phone = await pairPhone("Pixel 10");
    const answers = (id: string) => rig.agentd.phoneRequests().filter((r) => r.request.type === "approve" && r.request.id === id).length;
    const app = await open(phone);
    const job = () => app.get().tasks.at(-1)!;
    const asked = (a: App, id: string) => a.get().questions.find((q) => q.id === id);
    await waitFor("the connection to go live", () => app.get().conn === "live");
    await app.sendTask("tidy up", "ask");
    const first = job().question!;
    rig.agentd.locked = true;
    await app.answer(first, true);
    expect(asked(app, first)).toMatchObject({ error: "Your computer is locked. Unlock it first, then answer." });
    expect(job()).toMatchObject({ status: "waiting" });
    expect(answers(first)).toBe(0);
    rig.agentd.locked = false;
    await app.answer(first, true);
    expect(answers(first)).toBe(1);
    expect(asked(app, first)).toBeUndefined();
    expect(job()).toMatchObject({ status: "done" });

    // The app is closed and opened again: the link has nothing to show it until the computer is unlocked.
    await app.sendTask("tidy up", "ask");
    const second = job().question!;
    app.dispose();
    rig.agentd.locked = true;
    const later = await open(phone);
    await waitFor("the news that it is locked", () => later.get().locked);
    await new Promise((r) => setTimeout(r, 500));
    expect(later.get().questions).toEqual([]);
    rig.agentd.locked = false;
    await waitFor("the question, once it is unlocked", () => asked(later, second) !== undefined, 20_000);
    expect(later.get().locked).toBe(false);
    await later.answer(second, true);
    expect(answers(second)).toBe(1);
    expect(asked(later, second)).toBeUndefined();
    later.dispose();

    // Why the app looks first: an answer that comes while it is locked is turned down, and the link takes no second one.
    const link = connect(phone);
    await waitFor("a connection without the app", () => link.client.state === "live");
    const raised = await link.client.request({ type: "ask", text: "tidy up" });
    if (!raised.ok || raised.res.type !== "needs_approval") throw new Error("no question");
    const { id } = raised.res.data;
    const yes = await phone.approval.sign(answerMessage(phone.paired.room, id, true), "x");
    if (!yes.ok) throw new Error("the rig key did not sign");
    rig.agentd.locked = true;
    const early = await link.client.request({ type: "approve", id, sig: yes.sig });
    expect(early.ok && early.res).toMatchObject({ type: "refused", data: { message: "I can do that after you unlock." } });
    rig.agentd.locked = false;
    expect(await link.client.request({ type: "approve", id, sig: yes.sig })).toEqual({ ok: false, why: "That question was already answered." });
    link.client.stop();
    expect(await rig.remove((await rig.control({ cmd: "phones" })).phones[0].id)).toBe(true);
  });

  it("when Plutos starts again, the app learns that its job is gone", async () => {
    const phone = await pairPhone("Pixel 11");
    const app = await open(phone);
    const job = () => app.get().tasks[0]!;
    await waitFor("the connection to go live", () => app.get().conn === "live");
    await app.sendTask("open the settings page", "do");
    await app.answer(job().question!, true);
    await waitFor("its steps", () => job().steps.at(-1)?.n === 2);
    expect(job()).toMatchObject({ status: "working" });
    rig.agentd.restart();
    // The link asks Plutos anew after two seconds, and the app gives the news three more.
    await waitFor("the end of the job", () => job().status === "lost");
    app.dispose();
    expect(await rig.remove((await rig.control({ cmd: "phones" })).phones[0].id)).toBe(true);
  });

  // At a shutdown the link tells its phones what it also tells one that is removed. When the computer falls asleep,
  // or loses its network, it tells nothing: the relay keeps the phone's line open, and only hints that the other side left.
  it.each([
    ["shuts down", "SIGTERM"],
    ["is cut off", "SIGKILL"],
  ] as const)("when the computer %s the app notices, and it's back when the computer is", async (how, signal) => {
    const phone = await pairPhone(`Pixel that ${how}`);
    const app = await open(phone);
    await waitFor("the connection to go live", () => app.get().conn === "live");
    await rig.stopLink(signal);
    try {
      await waitFor("the app to notice", () => app.get().conn !== "live");
    } finally {
      await rig.startLink();
    }
    await waitFor("the connection to be back", () => app.get().conn === "live", 30_000);
    expect(await rig.remove((await rig.control({ cmd: "phones" })).phones[0].id)).toBe(true);
  });

  it("refuses a pairing with the wrong secret and never stores the phone", async () => {
    const qr = parseQr(`https://phone.invalid/#${await rig.qrFragment()}`, { allowLocalWs: true });
    if (!qr.ok) throw new Error("bad qr");
    const bad = { ...qr.link, secret: qr.link.secret.map((b) => (b + 1) % 256) };
    const key = rawStaticKey(randomSecret());
    // With the wrong secret, message 3 fails on the computer: it never shows a request.
    const attempt = pair(bad, "Intruder", key, await new SoftApprovalKey().create(), { onCode: () => {} }, { allowMs: 1500, WS: NodeWS });
    await expect(attempt).rejects.toMatchObject({ reason: "denied" });
    expect((await rig.control({ cmd: "pair_status" })).state).not.toBe("request");
    expect((await rig.control({ cmd: "phones" })).phones).toHaveLength(0);
    await rig.control({ cmd: "pair_cancel" });
  });
});
