import React from "react";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { Welcome } from "../../src/ui/Welcome";
import { fake, states } from "../../tests/ui/fixtures";

test("says where the code is, and has both ways in", async () => {
  const f = fake(states.welcome);
  const onScan = jest.fn();
  await render(<Welcome app={f.app} onScan={onScan} />);
  expect(screen.getByRole("image", { name: "plutos" })).toBeOnTheScreen();
  expect(screen.getByRole("header")).toHaveTextContent("Control your computer from here");
  expect(screen.getByText("On your computer, open Settings, then Control from your phone. It shows a code to scan.")).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole("button", { name: "Try the demo" }));
  expect(f.calls.startDemo).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByRole("button", { name: "Scan the code" }));
  expect(onScan).toHaveBeenCalledTimes(1);
});
