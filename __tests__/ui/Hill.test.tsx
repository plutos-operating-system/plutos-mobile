import React from "react";
import { Text, useWindowDimensions } from "react-native";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { headroom, Hill, Place, rise, sideways, Sky } from "../../src/ui/Hill";
import { Screen } from "../../src/ui/Screen";
import { fake, states, T0 } from "../../tests/ui/fixtures";

jest.mock("react-native/Libraries/Utilities/useWindowDimensions");
const size = (width: number, height: number) => (useWindowDimensions as unknown as jest.Mock).mockReturnValue({ width, height, scale: 2, fontScale: 1 });

test("the hill rises for a tall panel, a little, and never for a small one", () => {
  expect(rise(null, 844)).toBe(0);
  expect(rise(700, 844)).toBe(0);
  expect(rise(591, 844)).toBe(0);
  const some = rise(480, 844);
  expect(some).toBeGreaterThan(50);
  expect(some).toBeLessThan(70);
  expect(rise(100, 844)).toBeCloseTo(0.12 * 844, 0); // no further than this
  expect(rise(100, 0)).toBe(0);
});

test("the tree never comes up behind the words", () => {
  // The smallest phone: the tree starts at 256 of 640.
  const up = headroom(230, 360, 640);
  expect(up).toBeGreaterThan(0);
  expect(256 * (1 + up / (0.853 * 640)) - up).toBeCloseTo(240, 0); // where the tree is then: 10 under the words
  expect(rise(280, 640)).toBeGreaterThan(up);
  expect(rise(280, 640, up)).toBe(up);
  expect(headroom(300, 360, 640)).toBe(0); // long words in large text: the hill stays where it is
  expect(rise(480, 844, headroom(150, 390, 844))).toBe(rise(480, 844)); // an ordinary phone has room enough
});

test("only a phone on its side puts the words beside the panel", () => {
  expect(sideways(844, 390)).toBe(true);
  expect(sideways(390, 844)).toBe(false);
  expect(sideways(1180, 820)).toBe(false); // a tablet has room for both
  expect(sideways(390, 360)).toBe(true);
});

test.each([
  ["upright", 390, 844],
  ["on its side", 844, 390],
])("%s: the words, the panel and what is under it are all there", async (_n, w, h) => {
  size(w, h);
  const away = jest.fn();
  await render(
    <Hill>
      <Place id="x" sky={<Text>Done</Text>} under={<Text>Ask Plutos</Text>} onHill={away}>
        <Text>Your 6 bills are in the Bills folder.</Text>
      </Place>
    </Hill>,
  );
  for (const t of ["Done", "Ask Plutos", "Your 6 bills are in the Bills folder."]) expect(screen.getByText(t)).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId("hill", { includeHiddenElements: true }));
  expect(away).toHaveBeenCalledTimes(1);
});

// The layout engine keeps the size a View had in a column when the same View then
// stands in a row: turned with a panel open, the app showed a strip 14 points wide.
test.each([
  ["a panel", () => <Place id="x" sky={<Text>Done</Text>} children={<Text>Your 6 bills are in the Bills folder.</Text>} />],
  ["the picture", () => <Screen state={fake(states.rest!).state} now={T0} onClose={() => {}} onTake={() => {}} onStop={async () => {}} />],
])("%s is laid out from the start again when the phone turns", async (_n, page) => {
  size(390, 844);
  const view = await render(page());
  const before = screen.getByTestId("page");
  await view.rerender(page());
  expect(screen.getByTestId("page")).toBe(before);
  size(844, 390);
  await view.rerender(page());
  expect(screen.getByTestId("page")).not.toBe(before);
});

test.each([
  ["upright, the way out is in the corner", 390, 844, ["Demo computer", "Leave the demo", "Nothing needs you"]],
  ["on its side it is under the words, so the computer's name has room", 844, 390, ["Demo computer", "Nothing needs you", "Leave the demo"]],
])("%s", async (_n, w, h, order) => {
  size(w, h);
  await render(<Sky name="Demo computer" title="Nothing needs you" way={<Text>Leave the demo</Text>} />);
  expect(screen.getAllByText(/./).map((t) => t.props.children)).toEqual(order);
});
