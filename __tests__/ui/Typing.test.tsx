import React from "react";
import { act, render, screen } from "@testing-library/react-native";
import { DeviceEventEmitter, Text, useWindowDimensions } from "react-native";
import { Ask } from "../../src/ui/panels/Ask";
import { Invite } from "../../src/ui/Pairing";
import { fake } from "../../tests/ui/fixtures";

// On its side with the keyboard open, a phone has about 110 points left for the
// panel: enough for what is typed and its buttons, and for nothing else.

jest.mock("react-native/Libraries/Utilities/useWindowDimensions");
const size = (width: number, height: number, fontScale = 1) => (useWindowDimensions as unknown as jest.Mock).mockReturnValue({ width, height, scale: 2, fontScale });
const keyboard = (open: boolean) => act(async () => DeviceEventEmitter.emit(open ? "keyboardWillShow" : "keyboardWillHide", {}));

const ask = (text = "") => <Ask draft={{ text, screen: true }} onDraft={() => {}} onSend={() => {}} live taken={false} row={<Text>Plutos has a question</Text>} />;
const IDEA = { name: "Tidy my Downloads folder" };

test("asking on its side: the ideas and the row give way to the keyboard, and come back", async () => {
  size(844, 390);
  await render(ask());
  expect(screen.getByRole("button", IDEA)).toBeOnTheScreen();
  await keyboard(true);
  expect(screen.queryByRole("button", IDEA)).toBeNull();
  expect(screen.queryByText("Plutos has a question")).toBeNull();
  expect(screen.getByLabelText("Ask Plutos")).toBeOnTheScreen();
  expect(screen.getByRole("switch", { name: "Use the screen" })).toBeOnTheScreen();
  expect(screen.getByRole("button", { name: "Send" })).toBeOnTheScreen();
  await keyboard(false);
  expect(screen.getByRole("button", IDEA)).toBeOnTheScreen();
});

test("upright there is room for them beside the keyboard", async () => {
  size(390, 844);
  await render(ask());
  await keyboard(true);
  expect(screen.getByRole("button", IDEA)).toBeOnTheScreen();
  expect(screen.getByText("Plutos has a question")).toBeOnTheScreen();
});

test("naming the phone on its side: the buttons give way to the keyboard, and come back", async () => {
  size(844, 390);
  const f = fake({ boot: { name: "invite" }, phoneName: "Asha's phone" });
  await render(<Invite app={f.app} state={f.state} />);
  await keyboard(true);
  expect(screen.getByLabelText("This phone's name")).toBeOnTheScreen();
  expect(screen.queryByRole("button", { name: "Pair this phone" })).toBeNull();
  await keyboard(false);
  expect(screen.getByRole("button", { name: "Pair this phone" })).toBeOnTheScreen();
});

// Android can cover the app with a typing page of its own on its side. It hides the
// switch, so the app does without, except where the text is too large for this panel.
test.each([
  [1, true],
  [2, false],
])("text at %s times: typing stays in the app: %s", async (scale, stays) => {
  size(844, 390, scale);
  const f = fake({ boot: { name: "invite" }, phoneName: "Asha's phone" });
  await render(
    <>
      {ask()}
      <Invite app={f.app} state={f.state} />
    </>,
  );
  for (const field of ["Ask Plutos", "This phone's name"]) expect(screen.getByLabelText(field).props.disableFullscreenUI).toBe(stays);
});
