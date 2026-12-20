import React from "react";
import { BackHandler } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Invite, PairFailed, Pairing } from "../../src/ui/Pairing";
import { fake, states } from "../../tests/ui/fixtures";

const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));

test("the two screens' numbers are compared before anything is paired", async () => {
  const f = fake(states["pairing-code"]);
  await render(<Pairing app={f.app} state={f.state} />);
  expect(screen.getByRole("header")).toHaveTextContent("Do the codes match?");
  expect(screen.getByText("Dell XPS")).toBeOnTheScreen();
  expect(screen.getByRole("image", { name: "Code 4 8 2 1" })).toBeOnTheScreen();
  expect(screen.getByText("Your computer shows four numbers too. If they're the same, choose Allow there.")).toBeOnTheScreen();
  expect(screen.getByText("Waiting for your computer")).toBeOnTheScreen();
  await press("They're different");
  expect(f.calls.codesDiffer).toHaveBeenCalledTimes(1);
  expect(f.calls.cancelPairing).not.toHaveBeenCalled();
});

test("while connecting it says so and can be cancelled, also with the back button", async () => {
  let back: Parameters<typeof BackHandler.addEventListener>[1] | undefined;
  const spy = jest.spyOn(BackHandler, "addEventListener").mockImplementation((_e, h) => {
    back = h;
    return { remove() {} };
  });
  const f = fake(states["pairing-connecting"]);
  await render(<Pairing app={f.app} state={f.state} />);
  expect(screen.getByRole("header")).toHaveTextContent("Connecting to your computer");
  expect(screen.getByText("Setting up a private line between this phone and your computer.")).toBeOnTheScreen();
  await press("Cancel");
  expect(f.calls.cancelPairing).toHaveBeenCalledTimes(1);
  await act(async () => {
    expect(back?.({} as never)).toBe(true);
  });
  expect(f.calls.cancelPairing).toHaveBeenCalledTimes(2);
  spy.mockRestore();
});

test("the phone gets a name, and pairs", async () => {
  const f = fake(states["invite-replaces"]);
  await render(<Invite app={f.app} state={f.state} />);
  expect(screen.getByRole("header")).toHaveTextContent("Pair with this computer?");
  expect(screen.getByText("This phone is paired with Dell XPS. Pairing again replaces it.")).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByLabelText("This phone's name"), "Asha's phone");
  expect(f.calls.setPhoneName).toHaveBeenCalledWith("Asha's phone");
  await press("Pair this phone");
  expect(f.calls.startPairing).toHaveBeenCalled();
  await press("Not now");
  expect(f.calls.dismissPairFailure).toHaveBeenCalled();
});

test("a phone with no name can't pair", async () => {
  const f = fake({ ...states.invite, phoneName: "  " });
  await render(<Invite app={f.app} state={f.state} />);
  expect(screen.getByText("Not paired yet")).toBeOnTheScreen();
  expect(screen.getByRole("button", { name: "Pair this phone" })).toBeDisabled();
});

test("a failure says why, and how to go on", async () => {
  const f = fake(states["pair-failed"]);
  const onScan = jest.fn();
  const { rerender } = await render(<PairFailed app={f.app} state={f.state} onScan={onScan} />);
  expect(screen.getByRole("header")).toHaveTextContent("Pairing didn't work");
  expect(screen.getByRole("alert")).toHaveTextContent(/The computer didn't answer/);
  await press("Scan the new code");
  expect(onScan).toHaveBeenCalledTimes(1);
  await press("Back");
  expect(f.calls.dismissPairFailure).toHaveBeenCalled();
  f.set({ boot: { name: "pair-failed", reason: "This phone couldn't get online. Check its connection and try again.", again: true } });
  await rerender(<PairFailed app={f.app} state={f.state} onScan={onScan} />);
  await press("Try again");
  expect(f.calls.retryPairing).toHaveBeenCalled();
});

test.each([
  ["unreadable", "That isn't a Plutos code. Scan it again, or make a new one on your computer."],
  ["newer", "That code is from a newer Plutos. Update this app, then scan it again."],
  ["unpaired", "Pairing didn't finish, so this phone isn't paired any more. Scan the code on your computer again."],
] as const)("a scan that went wrong (%s) is the same page", async (problem, words) => {
  const f = fake({ boot: { name: "welcome", problem } });
  const onScan = jest.fn();
  await render(<PairFailed app={f.app} state={f.state} onScan={onScan} />);
  expect(screen.getByRole("header")).toHaveTextContent("Pairing didn't work");
  expect(screen.getByRole("alert")).toHaveTextContent(words);
  await press("Scan again");
  expect(onScan).toHaveBeenCalledTimes(1);
});
