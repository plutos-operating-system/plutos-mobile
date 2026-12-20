import { render, screen } from "@testing-library/react-native";
import React from "react";
import { useWindowDimensions } from "react-native";
import { Question } from "../../src/ui/panels/Question";
import { question, startQuestion, T0 } from "../../tests/ui/fixtures";

jest.mock("react-native/Libraries/Utilities/useWindowDimensions");
const size = (width: number, height: number, fontScale = 1) => (useWindowDimensions as unknown as jest.Mock).mockReturnValue({ width, height, scale: 2, fontScale });

const show = (q = question()) =>
  render(<Question q={q} now={T0} live can onAnswer={() => {}} onPairAgain={() => {}} onSee={() => {}} onStop={() => {}} />);

// With little height the two answers share a row, so that what they are about stays in sight.
test.each([
  ["a usual phone", 411, 914, 1, "column"],
  ["a small phone", 360, 640, 1, "row"],
  ["a phone on its side", 844, 390, 1, "row"],
  ["a small phone with large text", 360, 640, 2, "column"],
])("the answers on %s", async (_name, w, h, text, way) => {
  size(w, h, text);
  await show(startQuestion());
  const answers = screen.getByTestId("answers");
  expect(answers).toContainElement(screen.getByRole("button", { name: "Start" }));
  expect(answers).toContainElement(screen.getByRole("button", { name: "Not now" }));
  if (way === "row") expect(answers).toHaveStyle({ flexDirection: "row-reverse" });
  else expect(answers).not.toHaveStyle({ flexDirection: "row-reverse" });
});

test("a question that only takes a no here keeps it on its own line", async () => {
  size(360, 640);
  await show(question({ onComputer: true }));
  expect(screen.queryByRole("button", { name: "Move them" })).toBeNull();
  expect(screen.getByTestId("answers")).not.toHaveStyle({ flexDirection: "row-reverse" });
});
