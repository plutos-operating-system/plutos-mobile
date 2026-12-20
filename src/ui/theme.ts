// The look is "On the hill": the Heart Hill wallpaper is the page, white words
// in its sky, and one quiet panel with one blue button. Day and night follow
// the phone.
//
// Contrast by day, on white: ink 18.3:1, quiet 5.2:1, blue 7.1:1, bad 5.5:1.
// At night, on the panel: text 15.7:1, quiet 6.8:1, blue 8.1:1, bad 7.8:1.
// White on the sky is 5.6:1 or more where the words are (measured on the
// pictures); on its side a soft shade behind the words keeps it above 4.5:1.
import { useColorScheme, type TextStyle } from "react-native";

export interface Look {
  night: boolean;
  /** The wallpaper's sky, behind it until it is drawn. The launch screen has the same. */
  sky: string;
  panel: string;
  ink: string;
  quiet: string;
  line: string;
  /** A field, or a picture that isn't there yet. */
  soft: string;
  /** The one button. */
  main: string;
  onMain: string;
  /** Dots only, always with a word beside them: mint for going on, coral for "needs your OK". */
  mint: string;
  coral: string;
  rest: string;
  bad: string;
}

export const day: Look = {
  night: false,
  sky: "#195CAA",
  panel: "#FFFFFF",
  ink: "#12151C",
  quiet: "#666D7C",
  line: "#E8EAEF",
  soft: "#F5F6F8",
  main: "#1F4FC4",
  onMain: "#FFFFFF",
  mint: "#178A6C",
  coral: "#E5484D",
  rest: "#C9CED8",
  bad: "#C2333A",
};

export const night: Look = {
  night: true,
  sky: "#021233",
  panel: "#171B23",
  ink: "#F2F4F8",
  quiet: "#9AA3B2",
  line: "#2A303C",
  soft: "#0E1116",
  main: "#8FB0FF",
  onMain: "#12151C",
  mint: "#7BDCC0",
  coral: "#FF8E88",
  rest: "#4A5160",
  bad: "#FF8E88",
};

/** Day or night, as the phone is set. */
export function useLook(): Look {
  return useColorScheme() === "dark" ? night : day;
}

/** Around the computer's picture and the camera. */
export const GROUND = "#0E1116";
/** The dots in the sky: the same by day and at night. */
export const SKY_DOT = { on: night.mint, off: day.rest } as const;
/** Over the hill when the computer is out of reach. */
export const DIM = "rgba(11, 18, 38, 0.52)";
export const SHADOW = "0 24px 60px rgba(9, 20, 55, 0.32)";

/** One file per weight (see scripts/fonts.py): React Native picks fonts by name. */
export const font = {
  regular: "Inter-Regular",
  medium: "Inter-Medium",
  semibold: "Inter-SemiBold",
} as const;

const style = (fontSize: number, lineHeight: number, fontFamily: string = font.regular, tracking = 0): TextStyle => ({
  fontFamily,
  fontSize,
  lineHeight,
  letterSpacing: Math.round(fontSize * tracking * 100) / 100,
});

/** Every size grows with the phone's text size; the largest only to 1.4 times (`T` sees to it). */
export const type = {
  sky: style(36, 40, font.semibold, -0.02),
  skySide: style(32, 36, font.semibold, -0.02),
  question: style(25, 31, font.semibold, -0.015),
  title: style(21, 26, font.semibold, -0.015),
  titleLong: style(19, 24, font.semibold, -0.015),
  answer: style(18, 27),
  sub: style(17, 24),
  button: style(17, 22, font.semibold),
  text: style(16, 24),
  strong: style(16, 22, font.medium),
  words: style(15, 20, font.semibold),
  name: style(15, 20, font.medium),
  small: style(14, 20),
  day: style(14, 20, font.semibold),
  code: style(68, 75, font.semibold, -0.03),
} as const;

/** How long things take to arrive, in ms. */
export const motion = { panel: 320, words: 280, hill: 900, breath: 2400 } as const;

/** The smallest a control is drawn, so a thumb can hit it. */
export const TOUCH = 44;
