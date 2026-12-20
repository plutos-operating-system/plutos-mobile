import { ago, clock, dayOf, left } from "../../src/ui/when";

// jest.config.js sets the time zone, so these don't depend on where they run.
const at = (s: string) => new Date(`${s}Z`).getTime();
const now = at("2026-12-20T10:00:00");

test("the time, in the phone's own way", () => {
  expect(clock(at("2026-12-20T09:41:00"))).toBe("9:41 AM");
});

test("a day is Today, Yesterday or its date, with the year only when it's another one", () => {
  expect(dayOf(at("2026-12-20T00:01:00"), now)).toBe("Today");
  expect(dayOf(at("2026-12-19T23:59:00"), now)).toBe("Yesterday");
  expect(dayOf(at("2026-12-17T12:00:00"), now)).toBe("17 December");
  expect(dayOf(at("2025-12-31T12:00:00"), now)).toBe("31 December 2025");
  // The first of a month and the first of a year.
  expect(dayOf(at("2026-11-30T12:00:00"), at("2026-12-01T10:00:00"))).toBe("Yesterday");
  expect(dayOf(at("2026-12-31T12:00:00"), at("2027-01-01T10:00:00"))).toBe("Yesterday");
});

test("the time left is in whole minutes, and in seconds only at the end", () => {
  expect(left(600_000)).toBe("10 min left");
  expect(left(7 * 60_000 + 59_000)).toBe("7 min left");
  expect(left(60_000)).toBe("1 min left");
  expect(left(59_900)).toBe("59 s left");
  expect(left(0)).toBe("0 s left");
  expect(left(-5)).toBe("0 s left");
});

test("how long ago", () => {
  expect(ago(3_000)).toBe("just now");
  expect(ago(12_000)).toBe("12 seconds ago");
  expect(ago(61_000)).toBe("a minute ago");
  expect(ago(5 * 60_000)).toBe("5 minutes ago");
  expect(ago(59.8 * 60_000)).toBe("an hour ago");
  expect(ago(3 * 3600_000)).toBe("3 hours ago");
  expect(ago(30 * 3600_000)).toBe("more than a day ago");
  expect(ago(-5_000)).toBe("just now");
});
