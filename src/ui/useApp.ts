import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, Animated, BackHandler, Easing, Keyboard, Platform, useWindowDimensions } from "react-native";
import type { App, AppState } from "../state/app";
import { motion } from "./theme";

/** The app's state, kept current: the screen redraws whenever it changes. */
export function useAppState(app: App): AppState {
  return useSyncExternalStore(app.subscribe, app.get);
}

/** A clock that ticks every `ms`, for "7 min left" and "taken 12 seconds ago". */
export function useNow(ms = 1000): number {
  const [t, setT] = useState(() => Date.now());
  useEffect(() => {
    setT(Date.now());
    const id = setInterval(() => setT(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return t;
}

/** Whether the phone's text is so large that two things don't fit side by side. */
export function useLarge(): boolean {
  return useWindowDimensions().fontScale > 1.3;
}

// ----------------------------------------------------------------- motion

// Until the phone has said, nothing moves.
let still = true;

/** Whether the phone asks for no motion. */
export function useStill(): boolean {
  const [on, setOn] = useState(still);
  useEffect(() => {
    let alive = true;
    const set = (v: boolean) => {
      still = v;
      if (alive) setOn(v);
    };
    AccessibilityInfo.isReduceMotionEnabled().then(set, () => {});
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", set);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return on;
}

/** The panel's and the hill's way of moving: off at once, then a long soft landing. */
export const landing = Easing.bezier(0.05, 0.7, 0.1, 1);
export const drift = Easing.bezier(0.2, 0, 0, 1);

/** Goes from 0 to 1 once, when it is first drawn. */
export function useArrival(ms: number): Animated.Value {
  const reduce = useStill();
  const [v] = useState(() => new Animated.Value(still ? 1 : 0));
  const first = useRef(true);
  useEffect(() => {
    if (!first.current) return;
    first.current = false;
    if (reduce) v.setValue(1);
    else Animated.timing(v, { toValue: 1, duration: ms, easing: landing, useNativeDriver: true }).start();
  }, [ms, reduce, v]);
  return v;
}

/** A slow breath from 1 down and back, for a dot beside something that goes on. */
export function useBreath(on: boolean): Animated.Value {
  const reduce = useStill();
  const [v] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (!on || reduce) {
      v.setValue(1);
      return;
    }
    const half = { duration: motion.breath / 2, easing: Easing.inOut(Easing.ease), useNativeDriver: true };
    const loop = Animated.loop(Animated.sequence([Animated.timing(v, { toValue: 0.35, ...half }), Animated.timing(v, { toValue: 1, ...half })]));
    loop.start();
    return () => loop.stop();
  }, [on, reduce, v]);
  return v;
}

// ------------------------------------------------------------- the phone

/** Android's back button closes what is open; with nothing to close, the phone leaves the app. */
export function useBack(close: (() => void) | null) {
  const latest = useRef(close);
  latest.current = close;
  const on = close !== null;
  useEffect(() => {
    if (!on) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!latest.current) return false;
      latest.current();
      return true;
    });
    return () => sub.remove();
  }, [on]);
}

export function useKeyboard(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const ios = Platform.OS === "ios";
    const show = Keyboard.addListener(ios ? "keyboardWillShow" : "keyboardDidShow", () => setOpen(true));
    const hide = Keyboard.addListener(ios ? "keyboardWillHide" : "keyboardDidHide", () => setOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return open;
}
