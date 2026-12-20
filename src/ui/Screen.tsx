// The computer's screen on black: stills, with the private parts covered by the
// computer before they leave it. While it is open, each step brings a new one.
import React, { useRef } from "react";
import { Animated, Image, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { AppState, Task } from "../state/app";
import { onScreen } from "../state/task";
import { Corner, sideways } from "./Hill";
import { IconClose } from "./icons";
import { Dot, Quiet, T } from "./parts";
import { AT_IT, StopButton, StopError } from "./panels/Job";
import { canAsk, questions, word } from "./scene";
import { GROUND, night, SKY_DOT } from "./theme";
import { useArrival } from "./useApp";
import { ago } from "./when";

interface Props {
  state: AppState;
  /** The job on the computer's screen, or else the one on Home. */
  job?: Task;
  now: number;
  onClose(): void;
  onTake(): void;
  onStop(): void;
}

function doing(job: Task | undefined): string {
  if (!job || (job.mode === "ask" && job.status === "working")) return "Your computer's screen";
  return job.status === "working" ? (job.steps.at(-1)?.text ?? AT_IT) : word(job);
}

export function Screen({ state, job, now, onClose, onTake, onStop }: Props) {
  const inset = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const side = sideways(width, height);
  const v = useArrival(380);
  const shot = state.shot;
  const running = onScreen(state);
  const url = "url" in shot ? shot.url : undefined;
  const at = "at" in shot ? shot.at : undefined;
  const loading = shot.status === "loading";
  // While a new picture is on its way, the last one keeps its shape.
  const ratio = useRef(16 / 10);
  if (shot.status === "ready" && shot.width > 0 && shot.height > 0) ratio.current = shot.width / shot.height;

  const picture = url ? (
    <Image
      source={{ uri: url }}
      style={[{ aspectRatio: ratio.current }, side ? s.pictureSide : s.picture]}
      resizeMode="contain"
      accessible
      accessibilityRole="image"
      accessibilityLabel="Your computer's screen. Private parts are covered."
    />
  ) : null;
  const words = (
    <>
      {state.questions.length > 0 ? (
        <Pressable accessibilityRole="button" accessibilityLabel={questions(state)} onPress={onClose} style={s.question}>
          <Dot color={night.coral} />
          <T v="title" style={s.white}>
            {questions(state)}
          </T>
        </Pressable>
      ) : (
        <T v={side ? "titleLong" : "title"} style={s.white} accessibilityLiveRegion="polite">
          {doing(job)}
        </T>
      )}
      {shot.status === "error" ? (
        <View accessible accessibilityRole="alert">
          <T v="small" style={s.bad}>
            {shot.message}
          </T>
        </View>
      ) : (
        <T v="small" style={s.grey}>
          {at === undefined ? "Private parts of the screen are covered." : `Taken ${ago(now - at)}. Private parts are covered.`}
        </T>
      )}
      <StopError job={job} style={s.bad} />
    </>
  );
  const buttons = (
    <>
      <Take label={loading ? "Taking a picture…" : url ? "Take a new picture" : "Take a picture"} disabled={loading || state.conn !== "live"} onPress={onTake} />
      {running && canAsk(state) && <StopButton as={White} job={running} live={state.conn === "live"} onStop={onStop} />}
    </>
  );
  const close = (
    <Corner label="Close the picture" onPress={onClose}>
      <IconClose color="#FFFFFF" />
    </Corner>
  );

  return (
    <Animated.View
      accessibilityViewIsModal
      accessibilityLabel="The computer's screen"
      style={[s.cover, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [60, 0] }) }] }]}
    >
      {/* Two keys, as in Place: neither takes over the other's Views. */}
      {side ? (
        <View key="across" testID="page" style={[s.across, { paddingLeft: Math.max(16, inset.left), paddingRight: Math.max(16, inset.right), paddingTop: Math.max(12, inset.top), paddingBottom: Math.max(12, inset.bottom) }]}>
          <View style={s.stage}>{picture}</View>
          <View style={s.beside}>
            <View style={s.right}>{close}</View>
            <View style={s.words}>{words}</View>
            {buttons}
          </View>
        </View>
      ) : (
        <View key="down" testID="page" style={[s.down, { paddingTop: inset.top + 17, paddingBottom: Math.max(16, inset.bottom + 6) }]}>
          <View style={s.top}>
            <Dot color={state.conn === "live" && !state.demo ? SKY_DOT.on : SKY_DOT.off} />
            <T v="name" style={[s.white, s.name]} numberOfLines={1}>
              {state.computerName}
            </T>
            {close}
          </View>
          <View style={s.middle}>
            {picture}
            <View style={s.words}>{words}</View>
          </View>
          {buttons}
        </View>
      )}
    </Animated.View>
  );
}

function Take({ label, disabled, onPress }: { label: string; disabled: boolean; onPress(): void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [s.take, disabled ? s.off : pressed && s.pressed]}
    >
      <T v="button" style={s.takeText}>
        {label}
      </T>
    </Pressable>
  );
}

function White({ label, disabled, onPress }: { label: string; disabled: boolean; onPress(): void }) {
  return <Quiet label={label} disabled={disabled} onPress={onPress} color="#FFFFFF" />;
}

const s = StyleSheet.create({
  cover: { ...StyleSheet.absoluteFill, backgroundColor: GROUND },
  white: { color: "#FFFFFF" },
  grey: { color: night.quiet },
  bad: { color: night.bad },
  off: { opacity: 0.45 },
  pressed: { opacity: 0.65 },
  down: { flex: 1, paddingHorizontal: 24 },
  top: { flexDirection: "row", alignItems: "center", gap: 9, minHeight: 44, marginVertical: -11, marginRight: -11 },
  name: { flex: 1 },
  middle: { flex: 1, justifyContent: "center", paddingVertical: 18 },
  picture: { alignSelf: "stretch", marginHorizontal: -24, maxHeight: "80%" },
  words: { gap: 5, marginTop: 22, marginBottom: 18 },
  question: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 },
  take: { minHeight: 54, borderRadius: 15, alignItems: "center", justifyContent: "center", paddingHorizontal: 16, paddingVertical: 8, backgroundColor: night.main },
  takeText: { color: night.onMain, textAlign: "center" },
  across: { flex: 1, flexDirection: "row", gap: 20 },
  stage: { flex: 1, alignItems: "center", justifyContent: "center" },
  pictureSide: { height: "100%", maxWidth: "100%", borderRadius: 12 },
  beside: { width: 186, justifyContent: "flex-end" },
  right: { alignItems: "flex-end", marginBottom: "auto" },
});
