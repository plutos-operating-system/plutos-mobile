// The pieces every panel is built from: text, the one blue button, the quiet
// words beside it, rows, lines and dots.
import React from "react";
import { Animated, Image, Pressable, StyleSheet, Text, View, type PressableProps, type StyleProp, type TextProps, type TextStyle, type ViewStyle } from "react-native";
import type { Shot } from "../state/app";
import { IconGo, IconUp } from "./icons";
import { SHADOW, TOUCH, type, useLook } from "./theme";
import { useBreath, useLarge } from "./useApp";
import { ago } from "./when";

// ------------------------------------------------------------------- text

const LARGE: (keyof typeof type)[] = ["sky", "skySide", "question", "title", "titleLong", "button", "code"];

/** Text in Inter. It is ink unless told otherwise, and grows with the phone's text size. */
export function T({ v = "text", tone = "ink", style, ...rest }: TextProps & { v?: keyof typeof type; tone?: "ink" | "quiet" | "bad" }) {
  const k = useLook();
  return <Text maxFontSizeMultiplier={LARGE.includes(v) ? 1.4 : undefined} {...rest} style={[type[v] as TextStyle, { color: k[tone] }, style]} />;
}

// ---------------------------------------------------------------- buttons

type Press = Omit<PressableProps, "children" | "style"> & { label: string; style?: StyleProp<ViewStyle> };

const pressing = (disabled: PressableProps["disabled"], pressed: boolean): ViewStyle | undefined => (disabled ? { opacity: 0.45 } : pressed ? { opacity: 0.65 } : undefined);

/** The one blue button of a panel; red only to confirm something that can't be taken back. */
export function Button({ label, disabled, bad, style, ...rest }: Press & { bad?: boolean }) {
  const k = useLook();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      style={({ pressed }) => [s.button, { backgroundColor: bad ? k.bad : k.main }, pressing(disabled, pressed), style]}
      {...rest}
    >
      <T v="button" style={[s.centre, { color: k.onMain }]}>
        {label}
      </T>
    </Pressable>
  );
}

/** The other way on, in quiet words under the button. */
export function Quiet({ label, disabled, color, style, ...rest }: Press & { color?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      style={({ pressed }) => [s.quiet, pressing(disabled, pressed), style]}
      {...rest}
    >
      <T v="strong" style={[s.centre, s.semibold, !!color && { color }]}>
        {label}
      </T>
    </Pressable>
  );
}

/** Words that can be pressed, at the foot of a panel. */
export function Words({ label, tone = "ink", white, disabled, style, ...rest }: Press & { tone?: "ink" | "quiet" | "bad"; white?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      hitSlop={{ left: 8, right: 8 }}
      style={({ pressed }) => [s.words, pressing(disabled, pressed), style]}
      {...rest}
    >
      <T v="words" tone={tone} style={white && s.white}>
        {label}
      </T>
    </Pressable>
  );
}

/** The blue round with the arrow: sends what was typed. */
export function Round({ size, ...look }: { size: number; style?: StyleProp<ViewStyle> }) {
  const k = useLook();
  return (
    <View style={[s.round, { width: size, height: size, borderRadius: size / 2, backgroundColor: k.main }, look.style]}>
      <IconUp color={k.onMain} />
    </View>
  );
}

// ------------------------------------------------------------ small pieces

export function Dot({ color, live = false }: { color: string; live?: boolean }) {
  const breath = useBreath(live);
  return <Animated.View style={[s.dot, { backgroundColor: color, opacity: breath }]} importantForAccessibility="no" />;
}

/** A dot in the middle of the first line beside it, however large that text is. */
export function Mark({ v = "text", color, live }: { v?: keyof typeof type; color: string; live?: boolean }) {
  return (
    <View style={s.mark}>
      <T v={v} style={s.noWidth}>
        {" "}
      </T>
      <Dot color={color} live={live} />
    </View>
  );
}

export function Hair({ style }: { style?: StyleProp<ViewStyle> }) {
  const k = useLook();
  return <View style={[s.hair, { backgroundColor: k.line }, style]} />;
}

/** The last words of a panel, side by side; under each other when the text is large. */
export function Feet({ children }: { children: React.ReactNode }) {
  return <View style={s.feet}>{children}</View>;
}

/** One line that leads somewhere. Its note goes under it when the text is large. */
export function Row({ label, text, note, onPress, dot, line }: { label: string; text: string; note?: string; onPress(): void; dot?: string; line?: boolean }) {
  const k = useLook();
  const large = useLarge();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [s.row, line && [s.lined, { borderTopColor: k.line }], pressing(false, pressed)]}
    >
      {dot && <Dot color={dot} />}
      <View style={s.rowText}>
        <T v="name" numberOfLines={2}>
          {text}
        </T>
        {large && note && (
          <T v="small" tone="quiet">
            {note}
          </T>
        )}
      </View>
      {note ? (
        !large && (
          <T v="small" tone="quiet" style={s.rowNote}>
            {note}
          </T>
        )
      ) : (
        <IconGo color={k.quiet} />
      )}
    </Pressable>
  );
}

/** "See the screen", with the last picture of it, small. */
export function SeeRow({ shot, now, onPress }: { shot: Shot; now: number; onPress(): void }) {
  const k = useLook();
  const url = "url" in shot ? shot.url : undefined;
  const at = "at" in shot ? shot.at : undefined;
  const note = url && at !== undefined ? `Picture taken ${ago(now - at)}` : shot.status === "loading" ? "Taking a picture…" : "No picture yet";
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`See the screen. ${note}`} onPress={onPress} style={({ pressed }) => [s.see, pressing(false, pressed)]}>
      <View style={[s.thumb, { backgroundColor: k.soft }]}>{url && <Image source={{ uri: url }} style={s.fill} resizeMode="cover" accessible={false} />}</View>
      <View style={s.rowText}>
        <T v="strong" style={s.semibold}>
          See the screen
        </T>
        <T v="small" tone="quiet">
          {note}
        </T>
      </View>
      <IconGo color={k.quiet} />
    </Pressable>
  );
}

/** A switch with its name, and why it can't be used when it can't. */
export function Toggle({ label, note, on, disabled, onChange }: { label: string; note?: string; on: boolean; disabled?: boolean; onChange(on: boolean): void }) {
  const k = useLook();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={note}
      accessibilityState={{ checked: on, disabled: !!disabled }}
      disabled={disabled}
      onPress={() => onChange(!on)}
      style={s.toggle}
    >
      {/* Drawn here, so it looks the same on both phones; the row is what is pressed. */}
      <View style={[s.track, { backgroundColor: on ? k.main : k.rest }, disabled && s.off]}>
        <View style={[s.knob, { backgroundColor: on ? k.onMain : k.panel }, on && s.knobOn]} />
      </View>
      <View style={s.shrink}>
        <T v="name" tone={disabled ? "quiet" : "ink"}>
          {label}
        </T>
        {note && (
          <T v="small" tone="quiet">
            {note}
          </T>
        )}
      </View>
    </Pressable>
  );
}

// ---------------------------------------------------------- under the panel

/** "Ask Plutos": looks like a field, opens the panel with the real one. */
export function Pill({ onPress }: { onPress(): void }) {
  const k = useLook();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Ask Plutos"
      onPress={onPress}
      style={({ pressed }) => [s.pill, s.pillAsk, { backgroundColor: k.panel }, pressed && s.pressed]}
    >
      <T v="sub" tone="quiet" maxFontSizeMultiplier={1.4} style={s.rowText}>
        Ask Plutos
      </T>
      <Round size={44} />
    </Pressable>
  );
}

/** In the pill's place when nothing can be asked. */
export function Note({ children }: { children: string }) {
  const k = useLook();
  return (
    <View style={[s.pill, { backgroundColor: k.panel }]} accessible accessibilityRole="text">
      <T tone="quiet">{children}</T>
    </View>
  );
}

const s = StyleSheet.create({
  fill: { width: "100%", height: "100%" },
  shrink: { flexShrink: 1 },
  pressed: { opacity: 0.92 },
  white: { color: "#FFFFFF" },
  centre: { textAlign: "center" },
  semibold: { fontFamily: type.words.fontFamily },
  button: { minHeight: 54, borderRadius: 15, alignItems: "center", justifyContent: "center", paddingHorizontal: 20, paddingVertical: 8 },
  quiet: { minHeight: 48, alignItems: "center", justifyContent: "center", paddingHorizontal: 20, paddingVertical: 6 },
  words: { minHeight: TOUCH, justifyContent: "center", paddingVertical: 4 },
  round: { alignItems: "center", justifyContent: "center" },
  dot: { width: 8, height: 8, borderRadius: 4 },
  mark: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start" },
  noWidth: { width: 0 },
  hair: { height: 1 },
  lined: { borderTopWidth: 1 },
  feet: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: 20, paddingVertical: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 50, paddingVertical: 8 },
  rowText: { flex: 1 },
  rowNote: { flexShrink: 0 },
  see: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 60 },
  thumb: { width: 96, height: 60, borderRadius: 8, overflow: "hidden" },
  toggle: { flexDirection: "row", alignItems: "center", gap: 11, minHeight: 48, flex: 1 },
  track: { width: 44, height: 26, borderRadius: 13, justifyContent: "center", paddingHorizontal: 3 },
  off: { opacity: 0.5 },
  knob: { width: 20, height: 20, borderRadius: 10 },
  knobOn: { alignSelf: "flex-end" },
  pill: { minHeight: 58, marginTop: 12, paddingHorizontal: 22, paddingVertical: 7, borderRadius: 29, flexDirection: "row", alignItems: "center", boxShadow: SHADOW },
  pillAsk: { paddingRight: 7, gap: 12 },
});
