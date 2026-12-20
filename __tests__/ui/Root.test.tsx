import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { AppState as Lifecycle, BackHandler, type AppStateStatus } from "react-native";
import { Root } from "../../src/ui/Root";
import { fake, states } from "../../tests/ui/fixtures";

test("follows the app through its boot states", async () => {
  const f = fake({ boot: { name: "loading" } });
  await render(<Root app={f.app} />);
  expect(screen.getByLabelText("Loading")).toBeOnTheScreen();
  const seen: [string, string][] = [
    ["welcome", "Control your computer from here"],
    ["welcome-bad-code", "Pairing didn't work"],
    ["invite", "Pair with this computer?"],
    ["pairing-connecting", "Connecting to your computer"],
    ["pairing-code", "Do the codes match?"],
    ["pair-failed", "Pairing didn't work"],
    ["rest-empty", "Nothing needs you"],
    ["unreachable", "Can't reach your computer"],
  ];
  for (const [name, text] of seen) {
    await act(async () => f.set({ boot: { name: "main" }, conn: "live", ...states[name] }));
    expect(screen.getByText(text)).toBeOnTheScreen();
  }
});

test.each([
  ["welcome", "Scan the code"],
  ["welcome-bad-code", "Scan again"],
  ["pair-failed", "Scan the new code"],
])("%s: %s opens the scanner; Cancel and the back button return", async (name, scan) => {
  let back: Parameters<typeof BackHandler.addEventListener>[1] | undefined;
  const spy = jest.spyOn(BackHandler, "addEventListener").mockImplementation((_e, h) => {
    back = h;
    return { remove: () => (back = undefined) };
  });
  const f = fake(states[name]);
  await render(<Root app={f.app} />);
  await fireEvent.press(screen.getByRole("button", { name: scan }));
  expect(screen.getByText("Point at the code")).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByText("Point at the code")).toBeNull();
  await fireEvent.press(screen.getByRole("button", { name: scan }));
  await act(async () => {
    expect(back?.({} as never)).toBe(true);
  });
  expect(screen.queryByText("Point at the code")).toBeNull();
  spy.mockRestore();
});

test("going to the background and coming back tell the app", async () => {
  let handler: ((s: AppStateStatus) => void) | undefined;
  const spy = jest.spyOn(Lifecycle, "addEventListener").mockImplementation((_type, h) => {
    handler = h as (s: AppStateStatus) => void;
    return { remove() {} };
  });
  const f = fake(states.rest);
  await render(<Root app={f.app} />);
  await act(async () => handler?.("background"));
  expect(f.calls.sleep).toHaveBeenCalled();
  expect(f.calls.wake).not.toHaveBeenCalled();
  await act(async () => handler?.("active"));
  expect(f.calls.wake).toHaveBeenCalled();
  spy.mockRestore();
});
