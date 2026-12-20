import React from "react";
import { Alert, BackHandler } from "react-native";
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { Home } from "../../src/ui/Home";
import type { AppState } from "../../src/state/app";
import { base, ended, fake, job, question, states, steps, T0 } from "../../tests/ui/fixtures";

// Android's back button: the screens' own handlers, newest first, as the phone asks them.
type Back = Parameters<typeof BackHandler.addEventListener>[1];
let handlers: Back[] = [];
const back = async () => {
  let used = false;
  await act(async () => {
    used = [...handlers].reverse().some((h) => h({} as never) === true);
  });
  return used;
};

beforeEach(() => {
  jest.useFakeTimers({ now: T0 });
  handlers = [];
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((_e, h) => {
    handlers.push(h);
    return { remove: () => (handlers = handlers.filter((x) => x !== h)) };
  });
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

/** Draws Home over `state` and keeps it current, like Root does. */
async function home(state: Partial<AppState>) {
  const f = fake(state);
  const view = await render(<Home app={f.app} state={f.state} />);
  const set = async (p: Partial<AppState>) => {
    f.set(p);
    await view.rerender(<Home app={f.app} state={f.state} />);
  };
  return { ...f, set };
}
const title = () => screen.getAllByRole("header")[0]!;
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const noButton = (name: string | RegExp) => expect(screen.queryByRole("button", { name })).toBeNull();
const press = (name: string | RegExp) => fireEvent.press(button(name));

describe("at rest", () => {
  test("says that nothing needs you, with the screen and the last thing that happened", async () => {
    await home(states.rest!);
    expect(title()).toHaveTextContent("Nothing needs you");
    expect(screen.getByText("Your computer is on.")).toBeOnTheScreen();
    expect(screen.getByText("Dell XPS")).toBeOnTheScreen();
    expect(screen.getByText("Picture taken 12 seconds ago")).toBeOnTheScreen();
    expect(screen.getByText("Set brightness to 80%")).toBeOnTheScreen();
    expect(screen.getByText("Done at 8:20 AM")).toBeOnTheScreen();
    expect(button("Ask Plutos")).toBeOnTheScreen();
    expect(await back()).toBe(false); // the phone's back button leaves the app
  });

  test("on a computer with no changes yet there is no last line", async () => {
    await home({ ...states.rest, earlier: [] });
    expect(button(/^See the screen/)).toBeOnTheScreen();
    expect(screen.queryByText(/^Done at/)).toBeNull();
  });

  test("without a connection it says so, and nothing can be asked", async () => {
    const h = await home(states.connecting!);
    expect(title()).toHaveTextContent("Connecting to your computer");
    expect(screen.getByText("Waiting for your computer")).toBeOnTheScreen();
    noButton("Ask Plutos");
    await h.set({ conn: "live" });
    expect(title()).toHaveTextContent("Nothing needs you");
    expect(button("Ask Plutos")).toBeOnTheScreen();
  });

  test("a locked computer says so, and what is still there can be looked at", async () => {
    const h = await home(states.locked!);
    expect(title()).toHaveTextContent("Your computer is locked");
    expect(screen.getByText("Unlock it to go on.")).toBeOnTheScreen();
    expect(screen.getByText("Set brightness to 80%")).toBeOnTheScreen();
    await h.set({ locked: false });
    expect(title()).toHaveTextContent("Nothing needs you");
  });

  test("a phone that can only look says that instead", async () => {
    await home({ ...states.rest, ...states["look-only"] });
    expect(screen.getByText("This phone can only look")).toBeOnTheScreen();
    noButton("Ask Plutos");
    expect(button(/^See the screen/)).toBeOnTheScreen();
  });
});

describe("asking", () => {
  test("typing and Send starts a job that uses the screen", async () => {
    const h = await home({});
    await press("Ask Plutos");
    expect(title()).toHaveTextContent("What should Plutos do?");
    expect(button("Send")).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText("Ask Plutos"), "Tidy my Downloads folder");
    await press("Send");
    expect(h.calls.sendTask).toHaveBeenCalledWith("Tidy my Downloads folder", "do");
    expect(title()).toHaveTextContent("Nothing needs you"); // closed again
    await press("Ask Plutos");
    expect(screen.getByLabelText("Ask Plutos")).toHaveDisplayValue("");
  });

  test("an idea fills the field, and with the switch off it is asked in words", async () => {
    const h = await home({});
    await press("Ask Plutos");
    const use = screen.getByRole("switch", { name: "Use the screen" });
    expect(use).toBeChecked();
    await fireEvent.press(use);
    expect(use).not.toBeChecked();
    await press("Put my bills in one folder");
    expect(screen.getByLabelText("Ask Plutos")).toHaveDisplayValue("Put my bills in one folder");
    noButton("Tidy my Downloads folder"); // the ideas make room
    await press("Send");
    expect(h.calls.sendTask).toHaveBeenCalledWith("Put my bills in one folder", "ask");
  });

  test("what was typed survives closing, a lost connection and a question", async () => {
    const h = await home({});
    await press("Ask Plutos");
    await fireEvent.changeText(screen.getByLabelText("Ask Plutos"), "Add up my hol");
    await h.set({ conn: "unreachable" });
    expect(screen.queryByLabelText("Ask Plutos")).toBeNull();
    await h.set({ conn: "live", questions: [question()] });
    expect(title()).toHaveTextContent("What should Plutos do?");
    expect(screen.getByLabelText("Ask Plutos")).toHaveDisplayValue("Add up my hol");
    await press("Plutos has a question");
    expect(title()).toHaveTextContent("Plutos has a question");
    await h.set({ questions: [] });
    await press("Ask Plutos");
    expect(screen.getByLabelText("Ask Plutos")).toHaveDisplayValue("Add up my hol");
    await press("Close");
    await press("Ask Plutos");
    expect(screen.getByLabelText("Ask Plutos")).toHaveDisplayValue("Add up my hol");
    expect(await back()).toBe(true);
    expect(title()).toHaveTextContent("Nothing needs you");
  });

  test("only one job at a time can use the screen", async () => {
    const h = await home(states.working!);
    await press("Ask Plutos");
    const use = screen.getByRole("switch", { name: "Use the screen" });
    expect(use).not.toBeChecked();
    expect(use).toBeDisabled();
    expect(screen.getByText("Another job is using it")).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText("Ask Plutos"), "When is my electricity bill due?");
    await press("Send");
    expect(h.calls.sendTask).toHaveBeenCalledWith("When is my electricity bill due?", "ask");
  });

  test("can't send while the connection is gone", async () => {
    const h = await home({});
    await press("Ask Plutos");
    await fireEvent.changeText(screen.getByLabelText("Ask Plutos"), "hello");
    await h.set({ conn: "offline" });
    expect(button("Send")).toBeDisabled();
    expect(screen.getByText("Waiting for your computer")).toBeOnTheScreen();
  });

  test("the field has the same test id on both phones", async () => {
    await home({});
    await press("Ask Plutos");
    expect(screen.getByTestId("task-field")).toBe(screen.getByLabelText("Ask Plutos"));
  });
});

describe("a job", () => {
  test("shows its steps as sentences, the last one as happening now", async () => {
    await home(states.working!);
    expect(title()).toHaveTextContent("Plutos is working");
    expect(screen.getByText("Put my bills in one folder")).toBeOnTheScreen();
    expect(screen.getByLabelText("Looking in Downloads, done")).toBeOnTheScreen();
    expect(screen.getByLabelText("Found 6 bills, done")).toBeOnTheScreen();
    expect(screen.getByLabelText("Making a Bills folder, now")).toBeOnTheScreen();
    expect(await back()).toBe(false);
  });

  test("Stop stops it, once", async () => {
    const h = await home(states.working!);
    await press("Stop");
    expect(h.calls.stopTask).toHaveBeenCalledTimes(1);
    await h.set(states.stopping!);
    expect(button("Stopping…")).toBeDisabled();
    await h.set(states.working!);
    expect(button("Stop")).toBeEnabled();
    await h.set({ conn: "offline" });
    expect(button("Stop")).toBeDisabled();
  });

  test("a Stop that didn't get through says so, here and over the picture", async () => {
    await home(states["stop-failed"]!);
    expect(title()).toHaveTextContent("Plutos is working");
    expect(screen.getByRole("alert")).toHaveTextContent("It may still be running. Your computer didn't answer in time.");
    expect(button("Stop")).toBeEnabled();
    await press("See the screen");
    expect(within(screen.getByLabelText("The computer's screen")).getByRole("alert")).toHaveTextContent("It may still be running. Your computer didn't answer in time.");
  });

  // It may have begun long before this phone heard of it.
  test("before any step it only says that it's at work; a plain question has no Stop", async () => {
    const h = await home({ tasks: [job()] });
    expect(screen.getByText("Working on it")).toBeOnTheScreen();
    expect(button("Stop")).toBeOnTheScreen();
    await h.set({ tasks: [job({ mode: "ask" })] });
    expect(screen.getByText("Working on it")).toBeOnTheScreen();
    noButton("Stop");
  });

  test("a phone that can only look sees it, but can't stop it", async () => {
    await home({ ...states.working, level: "view_only" });
    expect(button("See the screen")).toBeOnTheScreen();
    noButton("Stop");
  });

  test("paused at the computer, it says what the computer says", async () => {
    await home(states.paused!);
    expect(title()).toHaveTextContent("Plutos is waiting for you");
    expect(screen.getByText("At your computer.")).toBeOnTheScreen();
    expect(screen.getByText("You moved the mouse, so I paused. Press Resume to carry on.")).toBeOnTheScreen();
    expect(button("Stop")).toBeOnTheScreen();
  });

  test("a short break in the connection keeps it there", async () => {
    const h = await home(states.working!);
    await h.set({ conn: "offline" });
    expect(title()).toHaveTextContent("Plutos is working");
    expect(screen.getByText("Waiting for your computer")).toBeOnTheScreen();
    noButton("Ask Plutos");
  });

  test("another job that still runs is one row away, and back", async () => {
    const long = job({ id: "a", steps });
    const h = await home({ tasks: [long, ended({ id: "b", text: "When is my electricity bill due?", mode: "ask", result: "On 28 December." })] });
    expect(title()).toHaveTextContent("Here's your answer");
    await press("Still working: Put my bills in one folder");
    expect(title()).toHaveTextContent("Plutos is working");
    await press("Here's your answer: When is my electricity bill due?");
    expect(screen.getByText("On 28 December.")).toBeOnTheScreen();
    await press("Still working: Put my bills in one folder");
    expect(await back()).toBe(true);
    expect(title()).toHaveTextContent("Here's your answer");
    await press("Close");
    expect(h.calls.putAway).toHaveBeenCalledWith("b");
  });
});

describe("a question", () => {
  test("shows what it is about, how long is left, and both answers", async () => {
    const h = await home(states.question!);
    expect(title()).toHaveTextContent("Plutos has a question");
    expect(screen.getByRole("header", { name: "Move 6 bills into one folder?" })).toBeOnTheScreen();
    for (const line of ["Needs your OK, on this computer", "7 min left", "Electricity.pdf", "and 3 more"]) expect(screen.getByText(line)).toBeOnTheScreen();
    await press("Move them");
    expect(h.calls.answer).toHaveBeenCalledWith("q1", true);
    await press("Not now");
    expect(h.calls.answer).toHaveBeenLastCalledWith("q1", false);
  });

  test("before Plutos uses the screen, it says what it will do, what it may cost, and Start", async () => {
    const h = await home(states.start!);
    expect(screen.getByRole("header", { name: "Use your computer to: Put my bills in one folder" })).toBeOnTheScreen();
    for (const line of ["Needs your OK, in the cloud", "9 min left", "This uses a cloud model. It will see your screen (with passwords hidden).", "about ₹8–15 for this task"]) expect(screen.getByText(line)).toBeOnTheScreen();
    noButton("Stop"); // nothing runs yet: "Not now" is the way out
    expect(button("See the screen")).toBeOnTheScreen();
    await press("Start");
    expect(h.calls.answer).toHaveBeenCalledWith("start", true);
  });

  test("while a job runs, the screen and Stop stay within reach", async () => {
    const h = await home(states.question!);
    await press("Stop");
    expect(h.calls.stopTask).toHaveBeenCalledTimes(1);
    await h.set({ tasks: [job({ steps, stopping: true })] });
    expect(button("Stopping…")).toBeDisabled();
    await h.set({ tasks: [job({ steps, stopError: "It may still be running. The connection dropped." })] });
    expect(screen.getByRole("alert")).toHaveTextContent("It may still be running. The connection dropped.");
    await press("See the screen");
    const cover = within(screen.getByLabelText("The computer's screen"));
    expect(h.calls.watch).toHaveBeenLastCalledWith(true);
    await fireEvent.press(cover.getByRole("button", { name: "Stop" }));
    expect(h.calls.stopTask).toHaveBeenCalledTimes(2);
  });

  test("Stop is about the job on the screen, not the newest one", async () => {
    const h = await home({ tasks: [job({ id: "a", steps }), job({ id: "b", mode: "ask", status: "waiting", question: "q1" })], questions: [question()] });
    expect(button("Stop")).toBeOnTheScreen();
    await press("See the screen");
    const cover = within(screen.getByLabelText("The computer's screen"));
    await fireEvent.press(cover.getByRole("button", { name: "Stop" }));
    expect(h.calls.stopTask).toHaveBeenCalledTimes(1);
  });

  test("with nothing on the screen there is no Stop, but the screen can be seen", async () => {
    await home(states["question-asked"]!);
    noButton("Stop");
    expect(button("See the screen")).toBeOnTheScreen();
  });

  test("closing the picture leads back to the same question", async () => {
    await home(states["questions-two"]!);
    await press("See the other question");
    await press("See the screen");
    await press("Close the picture");
    expect(screen.getByRole("header", { name: "Send the holiday budget to Sam?" })).toBeOnTheScreen();
  });

  test("the time left runs, in seconds at the end", async () => {
    await home({ questions: [question({ deadline: T0 + 61_000 })] });
    expect(screen.getByText("1 min left")).toBeOnTheScreen();
    await act(async () => jest.advanceTimersByTime(2_000));
    expect(screen.getByText("59 s left")).toBeOnTheScreen();
  });

  test("while an answer is on its way neither can be pressed", async () => {
    const h = await home({ questions: [question({ busy: "approve" })] });
    expect(button("One moment…")).toBeDisabled();
    expect(button("Not now")).toBeDisabled();
    await h.set({ questions: [question({ busy: "decline" })] });
    expect(button("Move them")).toBeDisabled();
    expect(button("One moment…")).toBeDisabled();
  });

  test("without a connection the answers wait", async () => {
    await home({ ...states.question, conn: "offline" });
    expect(button("Move them")).toBeDisabled();
    expect(button("Not now")).toBeDisabled();
    expect(screen.getByText("Waiting for your computer")).toBeOnTheScreen();
  });

  test("an answer that didn't go through says why", async () => {
    await home({ questions: [question({ error: "That question was already answered." })] });
    expect(screen.getByRole("alert")).toHaveTextContent("That question was already answered.");
    noButton("Pair again");
  });

  test("a key that can never sign again offers to pair again, which forgets this computer", async () => {
    const h = await home({ questions: [question({ error: "Your phone's security settings changed. Pair this phone again.", pairAgain: true })] });
    await press("Pair again");
    expect(h.calls.forget).toHaveBeenCalled();
  });

  test("one that only the computer can allow has no yes, but a no is fine", async () => {
    const h = await home({ questions: [question({ onComputer: true })] });
    noButton("Move them");
    expect(screen.getByText("You can only say yes to this one at your computer.")).toBeOnTheScreen();
    await press("Not now");
    expect(h.calls.answer).toHaveBeenCalledWith("q1", false);
  });

  test("a phone that can only look can't answer", async () => {
    await home(states["question-look-only"]!);
    expect(screen.getByText("This phone can only look. Answer on your computer.")).toBeOnTheScreen();
    noButton("Move them");
    noButton("Not now");
    noButton("Stop");
    expect(button("See the screen")).toBeOnTheScreen(); // looking is what it can do
  });

  test("two questions: one at a time, the other one press away", async () => {
    const h = await home(states["questions-two"]!);
    expect(title()).toHaveTextContent("Plutos has 2 questions");
    await press("See the other question");
    expect(screen.getByRole("header", { name: "Send the holiday budget to Sam?" })).toBeOnTheScreen();
    expect(screen.getByText("Needs your OK, in the cloud")).toBeOnTheScreen();
    expect(screen.getByText("45 s left")).toBeOnTheScreen();
    await press("Send");
    expect(h.calls.answer).toHaveBeenCalledWith("q2", true);
  });
});

describe("how it ended", () => {
  test("done: what was asked, when, what came of it, and the screen after", async () => {
    const h = await home(states.done!);
    expect(title()).toHaveTextContent("Done");
    expect(screen.getByText("Put my bills in one folder")).toBeOnTheScreen();
    expect(screen.getByText("9:59 AM")).toBeOnTheScreen();
    expect(screen.getByText("Your 6 bills are in the Bills folder.")).toBeOnTheScreen();
    expect(button(/^See the screen/)).toBeOnTheScreen();
    expect(button("Ask Plutos")).toBeOnTheScreen();
    await press("Close");
    expect(h.calls.putAway).toHaveBeenCalledWith("t1");
  });

  test("a tap on the hill puts it away, and so does the back button", async () => {
    const h = await home(states.done!);
    await fireEvent.press(screen.getByTestId("hill", { includeHiddenElements: true }));
    expect(h.calls.putAway).toHaveBeenCalledTimes(1);
    expect(await back()).toBe(true);
    expect(h.calls.putAway).toHaveBeenCalledTimes(2);
  });

  test("the assistant's own words can be reported; its stops can't", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const h = await home(states.done!);
    await press("Report this answer");
    expect(alert).toHaveBeenCalledWith("Report this answer?", expect.any(String), expect.any(Array));
    await h.set(states.answer!);
    expect(title()).toHaveTextContent("Here's your answer");
    expect(button("Report this answer")).toBeOnTheScreen();
    await h.set(states.stopped!);
    expect(screen.getByText("Nothing was moved.")).toBeOnTheScreen();
    noButton("Report this answer");
  });

  test("one that didn't work can be asked again, with its own words", async () => {
    await home(states.failed!);
    expect(title()).toHaveTextContent("Plutos couldn't finish");
    expect(button("Report this answer")).toBeOnTheScreen();
    await press("Ask again");
    expect(title()).toHaveTextContent("What should Plutos do?");
    expect(screen.getByLabelText("Ask Plutos")).toHaveDisplayValue("Put my bills in one folder");
    expect(screen.getByRole("switch", { name: "Use the screen" })).toBeChecked();
  });

  test("asking a plain question again leaves the screen alone", async () => {
    await home({ tasks: [ended({ mode: "ask", status: "lost", result: "The connection dropped." })] });
    expect(title()).toHaveTextContent("No answer came back");
    await press("Ask again");
    expect(screen.getByRole("switch", { name: "Use the screen" })).not.toBeChecked();
  });

  test("only one part of it done says so", async () => {
    await home(states.partly!);
    expect(title()).toHaveTextContent("Done");
    expect(screen.getByText("Moved 6 files to Bills. That was one part of what you asked. Ask again for the rest.")).toBeOnTheScreen();
  });

  test("a job this phone has no news of says so, and shows the screen", async () => {
    await home(states.lost!);
    expect(title()).toHaveTextContent("This phone lost track of it");
    expect(screen.getByText("There's no news of how it went. Look at your computer to be sure.")).toBeOnTheScreen();
    expect(button(/^See the screen/)).toBeOnTheScreen();
    noButton("Report this answer");
  });

  test("a job started on the computer can't be asked again from here", async () => {
    await home({ tasks: [ended({ mode: "computer", status: "failed", text: "A job on your computer" })] });
    noButton("Ask again");
  });
});

describe("out of reach", () => {
  test("says so, can try again, and forgets only when you are sure", async () => {
    const h = await home(states.unreachable!);
    expect(title()).toHaveTextContent("Can't reach your computer");
    expect(screen.getByText("It may be switched off, or this phone may have been removed from it.")).toBeOnTheScreen();
    noButton("Ask Plutos");
    await press("Try again");
    expect(h.calls.wake).toHaveBeenCalled();
    expect(button("Trying…")).toBeDisabled();
    await act(async () => jest.advanceTimersByTime(10_000));
    expect(button("Try again")).toBeEnabled();
    await press("Forget this computer");
    expect(h.calls.forget).not.toHaveBeenCalled();
    await press("Keep it");
    expect(button("Try again")).toBeOnTheScreen();
    await press("Forget this computer");
    expect(screen.getByText("You'll have to pair again to use it from this phone.")).toBeOnTheScreen();
    await press("Forget it");
    expect(h.calls.forget).toHaveBeenCalledTimes(1);
  });
});

describe("Earlier and This phone", () => {
  test("the last line opens Earlier, which asks for the newest list", async () => {
    const h = await home({ ...states.rest, tasks: [ended({ away: true, endedAt: T0 - 24 * 3600_000 })] });
    await press(/^Set brightness to 80%/);
    expect(h.calls.loadEarlier).toHaveBeenCalled();
    expect(title()).toHaveTextContent("Earlier");
    expect(screen.getByRole("header", { name: "Today" })).toBeOnTheScreen();
    expect(screen.getByText("Changed at your computer")).toBeOnTheScreen();
    expect(screen.getByRole("header", { name: "Yesterday" })).toBeOnTheScreen();
    expect(screen.getByText("Your 6 bills are in the Bills folder.")).toBeOnTheScreen();
    noButton("Ask Plutos");
    await press("Close");
    expect(title()).toHaveTextContent("Nothing needs you");
  });

  test("This phone says what it may do and since when", async () => {
    const h = await home({});
    await press("This phone");
    expect(title()).toHaveTextContent("This phone");
    for (const [what, is] of [["Name", "Asha's phone"], ["Paired with", "Dell XPS"], ["Since", "10 December"], ["It can", "Ask, and answer questions"]]) {
      expect(screen.getByLabelText(`${what}: ${is}`)).toBeOnTheScreen();
    }
    await press("Forget this computer");
    expect(h.calls.forget).not.toHaveBeenCalled();
    await press("Forget it");
    expect(h.calls.forget).toHaveBeenCalledTimes(1);
  });

  test("an older pairing has no name to show; a phone that can only look says so", async () => {
    await home({ paired: { at: T0 }, level: "view_only" });
    await press("This phone");
    expect(screen.queryByLabelText(/^Name/)).toBeNull();
    expect(screen.getByLabelText("It can: Only look")).toBeOnTheScreen();
    expect(screen.getByLabelText("Since: Today")).toBeOnTheScreen();
    expect(await back()).toBe(true);
    expect(title()).toHaveTextContent("Nothing needs you");
  });

  test("a question that comes meanwhile waits in a row", async () => {
    const h = await home({});
    await press("This phone");
    await h.set({ questions: [question()] });
    expect(title()).toHaveTextContent("This phone");
    await press("Plutos has a question");
    expect(title()).toHaveTextContent("Plutos has a question");
  });
});

describe("the demo", () => {
  test("says it is pretend, and can be left from every quiet moment", async () => {
    const h = await home(states.demo!);
    expect(screen.getByText("Demo computer")).toBeOnTheScreen();
    expect(screen.getByText("A pretend computer, to try things on.")).toBeOnTheScreen();
    noButton("This phone");
    await press("Leave the demo");
    expect(h.calls.leaveDemo).toHaveBeenCalledTimes(1);
    await h.set(states.working!);
    expect(button("Leave the demo")).toBeOnTheScreen();
    await h.set(states.question!);
    expect(button("Leave the demo")).toBeOnTheScreen();
  });
});

describe("the computer's screen", () => {
  const closed = () => expect(screen.queryByRole("image", { name: /Private parts are covered/ })).toBeNull();

  test("opens from Home, takes new pictures while it is open, and closes", async () => {
    const h = await home(states.rest!);
    await press(/^See the screen/);
    expect(h.calls.watch).toHaveBeenLastCalledWith(true);
    const pic = screen.getByRole("image", { name: "Your computer's screen. Private parts are covered." });
    expect(pic.props.source).toEqual({ uri: "data:image/jpeg;base64,AAAA" });
    expect(screen.getByText("Your computer's screen")).toBeOnTheScreen(); // whether something runs there, the phone may not know yet
    expect(screen.getByText("Taken 12 seconds ago. Private parts are covered.")).toBeOnTheScreen();
    await press("Take a new picture");
    expect(h.calls.refreshScreen).toHaveBeenCalledWith();
    await press("Close the picture");
    closed();
    expect(h.calls.watch).toHaveBeenLastCalledWith(false);
    await press(/^See the screen/);
    expect(await back()).toBe(true);
    closed();
  });

  test("while a job runs it says the step, and can stop it", async () => {
    const h = await home(states.working!);
    await press("See the screen");
    const cover = within(screen.getByLabelText("The computer's screen"));
    expect(cover.getByText("Making a Bills folder")).toBeOnTheScreen();
    await fireEvent.press(cover.getByRole("button", { name: "Stop" }));
    expect(h.calls.stopTask).toHaveBeenCalledTimes(1);
    await h.set(states.done!);
    expect(cover.getByText("Done")).toBeOnTheScreen();
  });

  test("says why there is no picture, and can't take one while away or busy", async () => {
    const h = await home({ shot: { status: "error", message: "Screen access is off on your computer. Turn it on in Plutos settings." } });
    expect(screen.getByText("No picture yet")).toBeOnTheScreen();
    await press(/^See the screen/);
    expect(screen.getByRole("alert")).toHaveTextContent("Screen access is off on your computer. Turn it on in Plutos settings.");
    await h.set({ shot: { status: "loading" } });
    expect(button("Taking a picture…")).toBeDisabled();
    await h.set({ shot: { status: "none" }, conn: "offline" });
    expect(button("Take a picture")).toBeDisabled();
  });

  test("a question that comes meanwhile is a row that leads to it", async () => {
    const h = await home(states.working!);
    await press("See the screen");
    await h.set({ questions: [question()] });
    await fireEvent.press(within(screen.getByLabelText("The computer's screen")).getByRole("button", { name: "Plutos has a question" }));
    closed();
    expect(screen.getByRole("header", { name: "Move 6 bills into one folder?" })).toBeOnTheScreen();
  });
});

test("the fixtures are a whole state", () => {
  expect(Object.keys(base).sort()).toEqual(Object.keys(fake().state).sort());
});
