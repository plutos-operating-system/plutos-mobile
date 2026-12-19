// The blue look on the phone: the desktop's brand (blue #1F4FC4, light blue
// #8FB0FF on dark, mint #7BDCC0 for done and connected) on navy surfaces, as
// in the "Phone app" design. Dark always: this is the app people open in bed
// to check a task.
//
// Contrast on ground (#131A2A): text 15.2:1, quiet 9.4:1, accent 10.6:1,
// primary 8.1:1, bad 7.8:1. On surface (#1C2436): text 13.6:1, quiet 8.4:1,
// accent 9.5:1, primary 7.2:1, bad 7.0:1. Ground on primary 8.1:1 (a primary
// button); text on brand 6.2:1 (your message). All meet WCAG AA.

export const color = {
  /** The brand blue: your message and the app's mark. Never text on dark. */
  brand: "#1F4FC4",
  /** Light blue: the primary button, the send key and the chosen tab's mark. */
  primary: "#8FB0FF",
  brandDeep: "#183E9C",
  text: "#EAF0FC",
  /** Mint: done, connected, working and "on this computer". */
  accent: "#7BDCC0",
  surface: "#1C2436",
  ground: "#131A2A",
  /** The tab bar: the same step up as a card. */
  raise: "#1C2436",
  quiet: "#B4BFD6",
  /** Hairlines on dark: text at 10%. */
  line: "rgba(234, 240, 252, 0.1)",
  lineStrong: "rgba(234, 240, 252, 0.3)",
  bad: "#FF8E88",
  badFill: "rgba(255, 142, 136, 0.12)",
  badLine: "rgba(255, 142, 136, 0.35)",
  accentFill: "rgba(123, 220, 192, 0.14)",
  cloudFill: "#24346B",
  cloudText: "#8FB0FF",
  placeholder: "#B4BFD6",
} as const;

/** One file per weight (see scripts/fonts.py): React Native picks fonts by name. */
export const font = {
  regular: "Inter-Regular",
  medium: "Inter-Medium",
  semibold: "Inter-SemiBold",
  bold: "Inter-Bold",
  /** Unbounded: the three largest steps only (20px and up) and the code digits. */
  heading: "Unbounded-SemiBold",
  headingMedium: "Unbounded-Medium",
  headingBold: "Unbounded-Bold",
} as const;

/**
 * The Heart type scale (px), with its tracking turned into points. The phone
 * reads body text at 16 like #56 (Heart's 14 is for a desktop at arm's
 * length). Every size grows with the phone's text size setting.
 */
const track = (px: number, em: number) => Math.round(px * em * 100) / 100;
export const type = {
  caption: { fontSize: 12, lineHeight: 16, letterSpacing: track(12, 0.01) },
  footnote: { fontSize: 13, lineHeight: 18, letterSpacing: track(13, -0.003) },
  small: { fontSize: 14, lineHeight: 20, letterSpacing: track(14, -0.006) },
  body: { fontSize: 16, lineHeight: 23, letterSpacing: track(16, -0.008) },
  headline: { fontSize: 17, lineHeight: 22, letterSpacing: track(17, -0.013) },
  title: { fontSize: 20, lineHeight: 25, letterSpacing: track(20, -0.017) },
  bootTitle: { fontSize: 26, lineHeight: 31, letterSpacing: track(26, -0.025) },
  largeTitle: { fontSize: 28, lineHeight: 34, letterSpacing: track(28, -0.021) },
  display: { fontSize: 34, lineHeight: 40, letterSpacing: track(34, -0.022) },
} as const;

export const radius = {
  small: 12,
  field: 14,
  button: 16,
  card: 22,
  composer: 24,
  pill: 999,
} as const;

export const space = {
  xs: 4,
  s: 8,
  m: 12,
  l: 16,
  xl: 22,
  xxl: 28,
} as const;

/** Motion, from the tokens: fast for presses, base for things arriving, a slow breath for working dots. */
export const motion = {
  fast: 120,
  base: 200,
  slow: 280,
  loop: 1400,
} as const;

/** The smallest a control is drawn, so a thumb can hit it (Apple's 44, Android's 48). */
export const TOUCH = 48;
