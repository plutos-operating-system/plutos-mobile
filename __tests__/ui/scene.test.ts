import type { AppState, Task } from "../../src/state/app";
import { earlier, lastThing, linesOf, said, sceneOf, sky, type Pick } from "../../src/ui/scene";
import { base, ended, job, question, states, T0 } from "../../tests/ui/fixtures";

const at = (over: Partial<AppState>, pick: Partial<Pick> = {}) => {
  const s: AppState = { ...base, ...over };
  const scene = sceneOf(s, { open: null, job: null, question: null, ...pick });
  return { scene, sky: sky(scene, s) };
};
const MIN = 60_000;

describe("the sky says how things are", () => {
  test.each<[string, Partial<AppState>, Partial<Pick>, string, string | undefined]>([
    ["at rest", states.rest!, {}, "Nothing needs you", "Your computer is on."],
    ["the demo", states.demo!, {}, "Nothing needs you", "A pretend computer, to try things on."],
    ["a locked computer", states.locked!, {}, "Your computer is locked", "Unlock it to go on."],
    ["one that was locked when the connection dropped", { ...states.locked, conn: "offline" }, {}, "Connecting to your computer", undefined],
    ["a question on a locked computer", { ...states.question, locked: true }, {}, "Plutos has a question", "Your computer is locked."],
    ["a job that runs on a locked computer", { ...states.working, locked: true }, {}, "Plutos is working", undefined],
    ["no connection yet", states.connecting!, {}, "Connecting to your computer", undefined],
    ["the connection dropped", { conn: "offline" }, {}, "Connecting to your computer", undefined],
    ["out of reach", states.unreachable!, {}, "Can't reach your computer", undefined],
    ["asking", {}, { open: "ask" }, "What should Plutos do?", undefined],
    ["a job runs", states.working!, {}, "Plutos is working", undefined],
    ["paused at the computer", states.paused!, {}, "Plutos is waiting for you", "At your computer."],
    ["one question", states.question!, {}, "Plutos has a question", undefined],
    ["two questions", states["questions-two"]!, {}, "Plutos has 2 questions", undefined],
    ["done", states.done!, {}, "Done", undefined],
    ["stopped", states.stopped!, {}, "Stopped", undefined],
    ["it didn't work", states.failed!, {}, "Plutos couldn't finish", undefined],
    ["an answer", states.answer!, {}, "Here's your answer", undefined],
    ["no news of it", states.lost!, {}, "This phone lost track of it", undefined],
    ["no news of a change that needed a yes", { tasks: [ended({ mode: "ask", question: "q1", status: "lost", result: undefined })] }, {}, "This phone lost track of it", undefined],
    ["an answer that never came", { tasks: [ended({ mode: "ask", status: "lost", result: "The connection dropped." })] }, {}, "No answer came back", undefined],
    ["a change that needed a yes", { tasks: [ended({ mode: "ask", question: "q1" })] }, {}, "Done", undefined],
    ["the list of changes", {}, { open: "earlier" }, "Earlier", undefined],
    ["this phone", {}, { open: "phone" }, "This phone", undefined],
  ])("%s", (_name, state, pick, title, sub) => {
    expect(at(state, pick).sky).toEqual({ title, sub });
  });
});

describe("what comes first", () => {
  test("a question never takes over while the person types, reads Earlier or This phone", () => {
    for (const open of ["ask", "earlier", "phone"] as const) expect(at(states.question!, { open }).scene.name).toBe(open);
  });
  test("a computer out of reach does, but not over Earlier or This phone", () => {
    expect(at({ ...states.working, conn: "unreachable" }).scene.name).toBe("off");
    expect(at({ conn: "unreachable" }, { open: "ask" }).scene.name).toBe("off");
    expect(at({ conn: "unreachable" }, { open: "phone" }).scene.name).toBe("phone");
  });
  test("a short break in the connection keeps what was there", () => {
    expect(at({ ...states.working, conn: "offline" }).sky.title).toBe("Plutos is working");
    expect(at({ ...states.question, conn: "connecting" }).sky.title).toBe("Plutos has a question");
  });
  test("a phone that can only look can't ask", () => {
    expect(at(states["look-only"]!, { open: "ask" }).scene.name).toBe("rest");
  });
  test("the demo has nothing to show about this phone", () => {
    expect(at(states.demo!, { open: "phone" }).scene.name).toBe("rest");
  });
  test("the question picked, or the one that came first, with the next one beside it", () => {
    const two = states["questions-two"]!;
    expect(at(two).scene).toMatchObject({ name: "question", q: { id: "q1" }, other: { id: "q2" } });
    expect(at(two, { question: "q2" }).scene).toMatchObject({ q: { id: "q2" }, other: { id: "q1" } });
    expect(at(two, { question: "gone" }).scene).toMatchObject({ q: { id: "q1" } });
    expect(at(states.question!).scene).toMatchObject({ q: { id: "q1" }, other: undefined });
  });
  test("the last job that isn't put away, or the one picked, and the others beside it", () => {
    const long = job({ id: "a", steps: [] });
    const answer = ended({ id: "b", mode: "ask" });
    const old = ended({ id: "c", away: true });
    expect(at({ tasks: [old, long, answer] }).scene).toMatchObject({ name: "end", job: { id: "b" }, others: [{ id: "a" }] });
    expect(at({ tasks: [old, long, answer] }, { job: "a" }).scene).toMatchObject({ name: "job", job: { id: "a" }, others: [{ id: "b" }] });
    expect(at({ tasks: [old, long, answer] }, { job: "c" }).scene).toMatchObject({ job: { id: "b" } });
    expect(at({ tasks: [old] }).scene.name).toBe("rest");
  });
});

describe("the lines under a question", () => {
  const lines = (summary: string, ...details: string[]) => linesOf(question({ summary, details }));
  test("don't say again what the question just said", () => {
    const rest = "I'll look at your screen, then work towards this step by step. You can stop me any time.";
    const cloud = "This uses a cloud model. It will see your screen (with passwords hidden).";
    expect(lines("Use your computer to: Put my bills in one folder", `Put my bills in one folder. ${rest}`, cloud)).toEqual([rest, cloud]);
    expect(lines("Use your computer to: When is it due?", `When is it due? ${rest}`)).toEqual([rest]);
    expect(lines("Use your computer to: Write to Sam: I'm late!", `Write to Sam: I'm late! ${rest}`)).toEqual([rest]);
  });
  test("are left as they are otherwise", () => {
    expect(lines("Move 6 bills into one folder?", "Electricity.pdf", "and 3 more")).toEqual(["Electricity.pdf", "and 3 more"]);
    expect(lines("Use your computer to: Tidy", "Tidying takes a while.")).toEqual(["Tidying takes a while."]);
    expect(lines("Open: notes", "notes")).toEqual(["notes"]);
  });
});

describe("the sentence under a job that ended", () => {
  const s = (over: Partial<Task>) => said(ended(over));
  test("doesn't say again what the sky says", () => {
    expect(s({})).toBe("Your 6 bills are in the Bills folder.");
    expect(s({ status: "stopped", result: "Stopped. Nothing was moved." })).toBe("Nothing was moved.");
    expect(s({ result: "Done." })).toBe("");
    expect(s({ status: "stopped", result: "Stopped." })).toBe("");
    expect(s({ result: undefined })).toBe("");
  });
  test("keeps everything else as the computer said it", () => {
    expect(s({ result: "Done for today. See you." })).toBe("Done for today. See you.");
    expect(s({ status: "failed", result: "The disk is full." })).toBe("The disk is full.");
  });
  // It may have ended, or wait at the computer: the phone can't tell.
  test("a job this phone lost track of never claims that it ended, nor why there is no news", () => {
    expect(s({ status: "lost", result: undefined })).toBe("There's no news of how it went. Look at your computer to be sure.");
    expect(s({ status: "lost", result: "Your computer didn't answer in time." })).toBe("Your computer didn't answer in time.");
  });
  test("when only one part was done, it says so", () => {
    const rest = "That was one part of what you asked. Ask again for the rest.";
    expect(s({ partly: true, result: "Moved 6 files to Bills." })).toBe(`Moved 6 files to Bills. ${rest}`);
    expect(s({ partly: true, status: "stopped", result: "Okay, I won't do that." })).toBe(`Okay, I won't do that. ${rest}`);
    expect(s({ partly: true, result: "Done." })).toBe(rest);
    expect(s({ partly: true, status: "lost", result: undefined })).toBe("There's no news of how it went. Look at your computer to be sure.");
  });
});

describe("Earlier", () => {
  const as = base.paired!.as!;
  const texts = (s: Partial<AppState>) => earlier({ ...base, ...s }, T0).map((d) => [d.day, ...d.rows.map((r) => r.text)]);

  test("this phone's jobs and the computer's changes, newest first, by day", () => {
    const s: Partial<AppState> = {
      tasks: [job({ id: "now" }), ended({ id: "a", endedAt: T0 - 5 * MIN })],
      earlier: [
        { at: T0 - 100 * MIN, text: "Set brightness to 80%", by: null },
        { at: T0 - 24 * 60 * MIN, text: "Rename 1 file", by: "Sam's tablet" },
        { at: T0 - 24 * 60 * MIN - 1, text: "Move 4 files", by: as },
      ],
    };
    expect(texts(s)).toEqual([
      ["Today", "Put my bills in one folder", "Set brightness to 80%"],
      ["Yesterday", "Rename 1 file", "Move 4 files"],
    ]);
    expect(earlier({ ...base, ...s }, T0).flatMap((d) => d.rows.map((r) => r.sub))).toEqual([
      "Your 6 bills are in the Bills folder.",
      "Changed at your computer",
      "Asked from Sam's tablet",
      `Asked from ${as}`, // two phones can have the same name, so never "this phone"
    ]);
  });
  test("a change that belongs to one of this phone's jobs isn't listed twice", () => {
    const done = ended({ at: T0 - 10 * MIN, endedAt: T0 - 5 * MIN, change: "c1" });
    const change = (id?: string) => ({ at: T0 - 5 * MIN - 1, text: "Move 6 files", by: as, change: id });
    expect(texts({ tasks: [done], earlier: [change("c1")] })).toEqual([["Today", "Put my bills in one folder"]]);
    // The name and the time prove nothing: another phone can have the same name.
    expect(texts({ tasks: [done], earlier: [change("c2")] })).toEqual([["Today", "Put my bills in one folder", "Move 6 files"]]);
    expect(texts({ tasks: [done], earlier: [change()] })).toEqual([["Today", "Put my bills in one folder", "Move 6 files"]]);
    expect(texts({ tasks: [ended({ status: "lost" })], earlier: [change()] })[0]).toHaveLength(3);
  });
  test("a long list stops at a hundred", () => {
    const many = Array.from({ length: 150 }, (_, i) => ({ at: T0 - i * 1000, text: `Change ${i}`, by: null }));
    expect(earlier({ ...base, earlier: many }, T0).flatMap((d) => d.rows)).toHaveLength(100);
  });
});

describe("the last thing that happened, on Home", () => {
  test("says what and when", () => {
    expect(lastThing({ ...base, ...states.rest }, T0)).toEqual({ text: "Set brightness to 80%", when: "Done at 8:20 AM" });
    const away = (over: Partial<Task>) => lastThing({ ...base, tasks: [ended({ away: true, ...over })] }, T0)?.when;
    expect(away({})).toBe("Done at 9:59 AM");
    expect(away({ status: "stopped" })).toBe("Stopped at 9:59 AM");
    expect(away({ status: "failed" })).toBe("Ended at 9:59 AM");
    expect(away({ status: "lost" })).toBe("Lost track at 9:59 AM");
    expect(away({ endedAt: T0 - 24 * 60 * MIN })).toBe("Yesterday");
    expect(away({ endedAt: T0 - 4 * 24 * 60 * MIN })).toBe("10 December");
  });
  test("is the newest of both lists, and nothing on a new computer", () => {
    const s = { ...base, ...states.rest, tasks: [ended({ away: true })] };
    expect(lastThing(s, T0)?.text).toBe("Put my bills in one folder");
    expect(lastThing(base, T0)).toBeNull();
    expect(lastThing({ ...base, questions: [question()] }, T0)).toBeNull();
  });
});
