import { DemoComputer } from "../../src/demo/computer";
import type { ClientEvents } from "../../src/link/client";
import type { Ev } from "../../src/link/protocol";

function make() {
  const events: Ev[] = [];
  const states: string[] = [];
  const ev: ClientEvents = { onState: (s) => states.push(s), onHello: () => {}, onEvent: (e) => events.push(e) };
  return { events, states, demo: new DemoComputer(ev) };
}

/** Asks for a job on the screen and says yes to its first question. Leaves only what comes after. */
async function run(demo: DemoComputer, events: Ev[], goal: string) {
  const a = await demo.request({ type: "do", goal });
  const id = a.ok && a.res.type === "needs_approval" ? a.res.data.id : "";
  const yes = await demo.request({ type: "approve", id, sig: "" });
  events.length = 0;
  return yes;
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe("the demo computer", () => {
  // As a real one: nothing happens on the screen before the yes.
  it("asks before it uses the screen, and begins after the yes", async () => {
    const { events, demo } = make();
    demo.start();
    const a = await demo.request({ type: "do", goal: "Tidy my Downloads folder" });
    const q = a.ok && a.res.type === "needs_approval" ? a.res.data : null;
    expect(q).toMatchObject({
      summary: "Use your computer to: Tidy my Downloads folder",
      details: ["Tidy my Downloads folder. I'll look at your screen, then work towards this step by step. You can stop me any time."],
      approve_label: "Start",
      where: "device",
    });
    expect(events).toMatchObject([{ type: "question", data: { id: q!.id, approve_label: "Start" } }]);
    jest.advanceTimersByTime(60_000);
    expect(events).toHaveLength(1);
    const st = await demo.request({ type: "status" });
    expect(st.ok && st.res.type === "status" && st.res.data.screen_session).toBe(false);
    const yes = await demo.request({ type: "approve", id: q!.id, sig: "" });
    expect(yes).toEqual({ ok: true, res: { type: "session", data: { phase: "starting", text: "Starting.", step: 0 } } });
    expect(events.at(-1)).toEqual({ type: "question_closed", data: { id: q!.id, how: "approved" } });
    jest.advanceTimersByTime(1200);
    expect(events.at(-1)).toMatchObject({ type: "progress", data: { text: "Opening Downloads" } });
  });

  // Only a link of version 3 or later passes on whether something uses the screen.
  it("has a link that says whether a job is on the screen", () => {
    const hello = jest.fn();
    new DemoComputer({ onState: () => {}, onHello: hello, onEvent: () => {} }).start();
    expect(hello).toHaveBeenCalledWith({ protocol: 3, name: "Demo computer", level: "view_and_approve" });
  });

  it("counts its steps up to the end, as a real one does", async () => {
    const { events, demo } = make();
    for (const yes of [true, false]) {
      await run(demo, events, "Tidy my Downloads folder");
      jest.advanceTimersByTime(3 * 1200);
      const q = events.find((e) => e.type === "question");
      await demo.request({ type: yes ? "approve" : "decline", id: q?.type === "question" ? q.data.id : "", sig: "" });
      const steps = events.flatMap((e) => (e.type === "progress" ? [e.data.step] : []));
      expect(steps).toEqual([1, 2, 3, 3]);
    }
    await run(demo, events, "When is my electricity bill due?");
    jest.advanceTimersByTime(60_000);
    expect(events.map((e) => (e.type === "progress" ? e.data.step : null))).toEqual([1, 2, 2]);
    await run(demo, events, "Tidy my Downloads folder");
    jest.advanceTimersByTime(1200);
    await demo.request({ type: "stop" });
    expect(events.at(-1)).toMatchObject({ type: "progress", data: { phase: "stopped", step: 1 } });
  });

  it("does nothing after a no", async () => {
    const { events, demo } = make();
    const a = await demo.request({ type: "do", goal: "Can you tidy up?" });
    expect(a.ok && a.res.type === "needs_approval" && a.res.data.details?.[0]).toMatch(/^Can you tidy up\? I'll look/);
    const id = a.ok && a.res.type === "needs_approval" ? a.res.data.id : "";
    const no = await demo.request({ type: "decline", id, sig: "" });
    expect(no.ok && no.res.type === "done" && no.res.data.message).toBe("Okay, I won't do that.");
    jest.advanceTimersByTime(60_000);
    expect(events.map((e) => e.type)).toEqual(["question", "question_closed"]);
  });

  it("shows three steps, then asks before deleting", async () => {
    const { events, demo } = make();
    demo.start();
    const a = await run(demo, events, "Tidy my Downloads folder");
    expect(a.ok).toBe(true);
    jest.advanceTimersByTime(3 * 1200);
    expect(events.map((e) => e.type)).toEqual(["progress", "progress", "progress", "question"]);
    expect(events.slice(0, 3).map((e) => (e.type === "progress" ? e.data.text : ""))).toEqual([
      "Opening Downloads",
      "Looking for files you no longer need",
      "Sorting the rest into folders",
    ]);
    const q = events[3]!;
    expect(q.type === "question" && q.data.summary).toBe("Delete 5 files?");
    expect(q.type === "question" && q.data.details).toEqual(["5 old installers in Downloads"]);
    expect(q.type === "question" && q.data.approve_label).toBe("Delete");
    expect(q.type === "question" && q.data.where).toBe("device");
    const p = await demo.request({ type: "pending" });
    expect(p.ok && p.res.type === "pending" && p.res.data.length).toBe(1);
  });

  it("approve answers ok and closes the question", async () => {
    const { events, demo } = make();
    await run(demo, events, "tidy up");
    jest.advanceTimersByTime(3 * 1200);
    const q = events.find((e) => e.type === "question")!;
    const id = q.type === "question" ? q.data.id : "";
    const a = await demo.request({ type: "approve", id, sig: "" });
    expect(a.ok).toBe(true);
    expect(events.some((e) => e.type === "question_closed" && e.data.id === id && e.data.how === "approved")).toBe(true);
    const p = await demo.request({ type: "pending" });
    expect(p.ok && p.res.type === "pending" && p.res.data).toEqual([]);
  });

  it("decline stops the task", async () => {
    const { events, demo } = make();
    await run(demo, events, "x");
    jest.advanceTimersByTime(3 * 1200);
    const q = events.find((e) => e.type === "question")!;
    await demo.request({ type: "decline", id: q.type === "question" ? q.data.id : "", sig: "" });
    const last = events[events.length - 1]!;
    expect(last.type === "progress" && last.data.phase).toBe("stopped");
  });

  it.each([
    ["Put my bills in one folder", "Found 6 bills", "Move 6 bills into one folder?", "Your 6 bills are in the Bills folder."],
    ["Add up my holiday budget", "Adding up travel, hotel and food", "Save the changes to Holiday budget?", "The total is 1,240"],
    ["Something else entirely", "Opening Downloads", "Delete 5 files?", "Your Downloads folder is tidy"],
  ])("%s: its own steps, question and ending", async (goal, step, question, ending) => {
    const { events, demo } = make();
    await run(demo, events, goal);
    jest.advanceTimersByTime(3 * 1200);
    expect(events.some((e) => e.type === "progress" && e.data.text === step)).toBe(true);
    const q = events.find((e) => e.type === "question")!;
    expect(q.type === "question" && q.data.summary).toBe(question);
    await demo.request({ type: "approve", id: q.type === "question" ? q.data.id : "", sig: "" });
    const last = events[events.length - 1]!;
    expect(last.type === "progress" && last.data.phase).toBe("done");
    expect(last.type === "progress" && last.data.text).toContain(ending);
  });

  it("refuses a second task until the first one ends", async () => {
    const { events, demo } = make();
    await run(demo, events, "Tidy my Downloads folder");
    const second = await demo.request({ type: "do", goal: "Put my bills in one folder" });
    expect(second.ok && second.res.type).toBe("refused");
    await demo.request({ type: "stop" });
    const third = await run(demo, events, "Put my bills in one folder");
    expect(third.ok && third.res.type).toBe("session");
  });

  it("takes a new task after a question nobody answered runs out", async () => {
    const { events, demo } = make();
    await run(demo, events, "Tidy my Downloads folder");
    jest.advanceTimersByTime(3 * 1200 + 600_000);
    const last = events[events.length - 1]!;
    expect(last.type === "progress" && last.data.phase).toBe("stopped");
    const next = await run(demo, events, "Put my bills in one folder");
    expect(next.ok && next.res.type).toBe("session");
  });

  it("snapshot answers with a picture", async () => {
    const { demo } = make();
    const a = await demo.request({ type: "snapshot" });
    expect(a.ok && a.res.type === "snapshot" && a.res.data.width).toBe(720);
    expect(a.ok && a.res.type === "snapshot" && a.res.data.jpeg_base64.length).toBeGreaterThan(1000);
  });

  it("goes live on start and honours the step timing", async () => {
    const events: Ev[] = [];
    const d = new DemoComputer({ onState: () => {}, onHello: () => {}, onEvent: (e) => events.push(e) }, { stepMs: 10 });
    d.start();
    expect(d.state).toBe("live");
    await run(d, events, "x");
    jest.advanceTimersByTime(30);
    expect(events.length).toBe(4);
    d.stop();
  });

  it("says what a real computer says in a question: at most a few lines, then how many more", async () => {
    const { events, demo } = make();
    await run(demo, events, "Put my bills in one folder");
    jest.advanceTimersByTime(3 * 1200);
    const q = events.find((e) => e.type === "question")!;
    expect(q.type === "question" && q.data.details).toEqual(["Electricity.pdf", "Water.pdf", "Internet.pdf", "and 3 more"]);
  });

  it("takes one job at a time, also when two wait for their yes", async () => {
    const { events, demo } = make();
    const a = await demo.request({ type: "do", goal: "Tidy my Downloads folder" });
    const b = await demo.request({ type: "do", goal: "Put my bills in one folder" });
    const id = (x: typeof a) => (x.ok && x.res.type === "needs_approval" ? x.res.data.id : "");
    await demo.request({ type: "approve", id: id(a), sig: "" });
    const second = await demo.request({ type: "approve", id: id(b), sig: "" });
    expect(second).toEqual({ ok: true, res: { type: "refused", data: { message: "I'm already using your computer for another job." } } });
    jest.advanceTimersByTime(1200);
    expect(events.filter((e) => e.type === "progress")).toHaveLength(1);
  });

  it("sends an open question again with the time it has left", async () => {
    const { events, demo } = make();
    await demo.request({ type: "do", goal: "Tidy my Downloads folder" });
    jest.advanceTimersByTime(4 * 60_000);
    events.length = 0;
    await demo.request({ type: "subscribe" });
    jest.advanceTimersByTime(0);
    expect(events).toMatchObject([{ type: "question", data: { approve_label: "Start", expires_in_secs: 360 } }]);
  });

  it("says that there is nothing to stop, as a real one does", async () => {
    const { demo } = make();
    const a = await demo.request({ type: "stop" });
    expect(a.ok && a.res.type === "done" && a.res.data.message).toBe("I'm not using your computer right now.");
  });

  it("stopping says that nothing was changed yet", async () => {
    const { events, demo } = make();
    await run(demo, events, "Put my bills in one folder");
    jest.advanceTimersByTime(1200);
    await demo.request({ type: "stop" });
    const last = events[events.length - 1]!;
    expect(last.type === "progress" && last.data).toMatchObject({ phase: "stopped", text: "Stopped. Nothing was moved." });
  });

  // Like the real one: a plain question never uses the screen, so it has no steps.
  it("answers a plain question in words, with no steps, even while a job runs", async () => {
    const { events, demo } = make();
    await run(demo, events, "Put my bills in one folder");
    const asked = demo.request({ type: "ask", text: "When is my electricity bill due?" });
    await jest.advanceTimersByTimeAsync(1200);
    const a = await asked;
    expect(a.ok && a.res.type === "done" && a.res.data.message).toBe("On 28 December. I read it in Electricity.pdf, in your Downloads folder.");
    expect(events.map((e) => e.type)).toEqual(["progress"]); // the job's own first step
    const other = demo.request({ type: "ask", text: "Who won the match?" });
    await jest.advanceTimersByTimeAsync(1200);
    const b = await other;
    expect(b.ok && b.res.type === "done" && b.res.data.message).toBe("This is a pretend computer, so it can't look that up. Pair your own to ask it anything.");
  });

  it("answers a question that came as a job on the screen, and asks for nothing", async () => {
    const { events, demo } = make();
    await run(demo, events, "When is my electricity bill due?");
    jest.advanceTimersByTime(3 * 1200);
    expect(events).toEqual([
      { type: "progress", data: { phase: "running", step: 1, text: "Looking in Downloads" } },
      { type: "progress", data: { phase: "running", step: 2, text: "Reading Electricity.pdf" } },
      { type: "progress", data: { phase: "done", step: 2, text: "On 28 December. I read it in Electricity.pdf, in your Downloads folder." } },
    ]);
    const s = await demo.request({ type: "status" });
    expect(s.ok && s.res.type === "status" && s.res.data.screen_session).toBe(false);
  });

  it("says that it is pretend when it can't know the answer", async () => {
    const { events, demo } = make();
    await run(demo, events, "What will the weather be?");
    jest.advanceTimersByTime(1200);
    expect(events.map((e) => e.type === "progress" && [e.data.phase, e.data.text])).toEqual([
      ["done", "This is a pretend computer, so it can't look that up. Pair your own to ask it anything."],
    ]);
  });

  it.each(["Can you tidy my Downloads folder?", "Could you please put my bills in one folder?"])("takes a polite request as a request: %s", async (goal) => {
    const { events, demo } = make();
    await run(demo, events, goal);
    jest.advanceTimersByTime(3 * 1200);
    expect(events.at(-1)?.type).toBe("question");
  });

  it("asks first when a plain request would change something", async () => {
    const { events, demo } = make();
    const asked = demo.request({ type: "ask", text: "Put my bills in one folder" });
    await jest.advanceTimersByTimeAsync(1200);
    const a = await asked;
    const q = a.ok && a.res.type === "needs_approval" ? a.res.data : null;
    expect(q?.summary).toBe("Move 6 bills into one folder?");
    const yes = await demo.request({ type: "approve", id: q!.id, sig: "" });
    expect(yes.ok && yes.res.type === "done" && yes.res.data.message).toBe("Done. Your 6 bills are in the Bills folder.");
    expect(events.some((e) => e.type === "progress")).toBe(false);
    const again = demo.request({ type: "ask", text: "Tidy my Downloads folder" });
    await jest.advanceTimersByTimeAsync(1200);
    const b = await again;
    const id = b.ok && b.res.type === "needs_approval" ? b.res.data.id : "";
    const no = await demo.request({ type: "decline", id, sig: "" });
    expect(no.ok && no.res.type === "done" && no.res.data.message).toBe("Okay, I won't do that.");
  });

  it("a phone that subscribes again is sent what is still waiting", async () => {
    const { events, demo } = make();
    await run(demo, events, "Put my bills in one folder");
    jest.advanceTimersByTime(3 * 1200);
    events.length = 0;
    const a = await demo.request({ type: "subscribe" });
    expect(a.ok && a.res.type === "status" && a.res.data.screen_session).toBe(true);
    jest.advanceTimersByTime(0);
    expect(events.map((e) => e.type)).toEqual(["question"]);
  });
});
