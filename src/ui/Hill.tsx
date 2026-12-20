// The page everything is on: the Heart Hill wallpaper, white words in its sky,
// and one panel low on it. The hill rises a little for a tall panel, so the
// heart stays in sight, and dims when the computer is out of reach.
import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { Dot, Hair, T } from "./parts";
import { DIM, motion, SHADOW, SKY_DOT, TOUCH, useLook } from "./theme";
import { drift, useArrival, useKeyboard, useStill } from "./useApp";

const PICTURES = {
  day: { up: require("../../assets/hill/up-day.jpg"), wide: require("../../assets/hill/wide-day.jpg") },
  night: { up: require("../../assets/hill/up-night.jpg"), wide: require("../../assets/hill/wide-night.jpg") },
};

/** A phone on its side has no room under the sky: the panel goes beside it. */
export const sideways = (width: number, height: number) => width > height && height < 500;

/** On its side with the keyboard open, there is only room for what is being typed and its buttons. */
export function useTight(): boolean {
  const { width, height } = useWindowDimensions();
  return useKeyboard() && sideways(width, height);
}

/** The picture grows as it rises: from its top edge, by 1 / (0.853 of its height) for each point. */
const GROW = 0.853;

/** How far the hill rises for a panel whose top edge is at `top`, with no more than `most` to go. */
export function rise(top: number | null, height: number, most = Infinity): number {
  if (top === null || height <= 0) return 0;
  return Math.min(0.12 * height, most, Math.max(0, 0.55 * (0.7 * height - top)));
}

/** How far it can rise before the tree is behind the words, which end at `words`. */
export function headroom(words: number, width: number, height: number): number {
  const picture = Math.max(height, (width * 16) / 9); // it covers the screen, and is cut at both ends if that is wider
  const tree = (height - picture) / 2 + 0.4 * picture;
  return Math.max(0, (tree - 10 - words) / (1 - tree / (GROW * height)));
}

type Is = { top: number | null; words: number; dim: boolean };
const Tell = createContext<(is: Is) => void>(() => {});

/** The wallpaper, once, behind every screen. */
export function Hill({ children }: { children: React.ReactNode }) {
  const k = useLook();
  const still = useStill();
  const screen = useWindowDimensions();
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  const { width, height } = box ?? screen;
  const [is, setIs] = useState<Is>({ top: null, words: 0, dim: false });
  const side = sideways(width, height);
  const up = side ? 0 : rise(is.top, height, headroom(is.words, width, height));
  const [raise] = useState(() => new Animated.Value(0));
  const [veil] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const go = (v: Animated.Value, toValue: number) => {
      if (still) v.setValue(toValue);
      else Animated.timing(v, { toValue, duration: motion.hill, easing: drift, useNativeDriver: true }).start();
    };
    go(raise, up);
    go(veil, is.dim ? 1 : 0);
  }, [up, is.dim, still, raise, veil]);
  // It grows from its top edge. Scaling goes from the middle, so part of that is a smaller move up.
  const most = Math.max(1, 0.12 * height);
  const grow = GROW * Math.max(1, height);
  const transform = [
    { translateY: raise.interpolate({ inputRange: [0, most], outputRange: [0, -most + (most / grow) * (height / 2)] }) },
    { scale: raise.interpolate({ inputRange: [0, most], outputRange: [1, 1 + most / grow] }) },
  ];
  const picture = PICTURES[k.night ? "night" : "day"][width > height ? "wide" : "up"];
  return (
    <Tell.Provider value={setIs}>
      <View style={[s.fill, { backgroundColor: k.sky }]} onLayout={(e) => setBox(e.nativeEvent.layout)}>
        <Animated.Image source={picture} resizeMode="cover" fadeDuration={0} accessible={false} style={[s.picture, { transform }]} />
        {side && <Shade night={k.night} />}
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: DIM, opacity: veil }]} />
        {children}
      </View>
    </Tell.Provider>
  );
}

/** On its side the words lie over the hill too: a soft shade keeps them readable. */
function Shade({ night }: { night: boolean }) {
  const c = night ? "#021233" : "#123A88";
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id="shade" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={c} stopOpacity="0.66" />
            <Stop offset="0.24" stopColor={c} stopOpacity="0.5" />
            <Stop offset="0.52" stopColor={c} stopOpacity="0" />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#shade)" />
      </Svg>
    </View>
  );
}

interface PlaceProps {
  /** What is shown: with a new one, the panel comes in again. */
  id: string;
  sky: React.ReactNode;
  /** The panel. Without one, only the sky speaks. */
  children?: React.ReactNode;
  /** Under the panel: "Ask Plutos", or a note in its place. */
  under?: React.ReactNode;
  dim?: boolean;
  /** Another panel waits behind this one: its edge shows. */
  more?: boolean;
  /** A tap on the hill. The panel's own Close does the same, so screen readers don't hear of this one. */
  onHill?: () => void;
}

/** Where a screen's words and panel go, upright and on its side, with the keyboard open or not. */
export function Place({ id, sky, children, under, dim = false, more = false, onHill }: PlaceProps) {
  const k = useLook();
  const tell = useContext(Tell);
  const inset = useSafeAreaInsets();
  const keyboard = useKeyboard();
  const { width, height } = useWindowDimensions();
  const side = sideways(width, height);
  const [top, setTop] = useState<number | null>(null);
  const [words, setWords] = useState(0);
  const has = !!children;
  useEffect(() => tell({ top: has ? top : null, words, dim }), [tell, has, top, words, dim]);

  const below = keyboard ? 12 : Math.max(16, inset.bottom + (Platform.OS === "android" ? 10 : 0));
  const panel = has && (
    <View style={[s.low, !side && s.lowUp]} onLayout={(e) => setTop(e.nativeEvent.layout.y)}>
      {more && <View style={[s.more, { backgroundColor: k.panel }]} />}
      <Arrive key={id}>{children}</Arrive>
    </View>
  );
  const foot = under && <View style={!side && s.lowUp}>{under}</View>;
  return (
    // Android draws edge to edge, so its window doesn't make room for the
    // keyboard: the page does it itself, as on an iPhone.
    <KeyboardAvoidingView style={s.fill} behavior="padding">
      {onHill && <Pressable testID="hill" style={StyleSheet.absoluteFill} onPress={onHill} accessible={false} importantForAccessibility="no-hide-descendants" />}
      {/* Two keys, so that neither takes over the other's Views: the layout engine would keep their old sizes. */}
      {side ? (
        <View
          key="across"
          testID="page"
          pointerEvents="box-none"
          style={[s.across, { paddingLeft: Math.max(40, inset.left + 12), paddingRight: inset.right + 12, paddingTop: Math.max(16, inset.top + 4), paddingBottom: below }]}
        >
          <View pointerEvents="box-none" style={s.skySide}>
            {sky}
          </View>
          <View pointerEvents="box-none" style={s.middle}>
            {panel}
            {foot}
          </View>
        </View>
      ) : (
        <View key="column" testID="page" pointerEvents="box-none" style={[s.column, { paddingTop: inset.top + 17, paddingBottom: below }]}>
          <View pointerEvents="box-none" style={s.sky} onLayout={(e) => setWords(e.nativeEvent.layout.y + e.nativeEvent.layout.height)}>
            {sky}
          </View>
          <View pointerEvents="none" style={s.air} />
          {panel}
          {foot}
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

/** A panel comes up the last bit of the way, once. */
function Arrive({ children }: { children: React.ReactNode }) {
  const v = useArrival(motion.panel);
  return (
    <Animated.View style={[s.shrink, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }] }]}>{children}</Animated.View>
  );
}

// ---------------------------------------------------------------- the sky

interface SkyProps {
  /** The computer's name, or how this phone stands. */
  name?: string;
  /** Mint while the computer is there, grey when not. */
  on?: boolean;
  /** Waiting for the computer: the dot breathes. */
  waiting?: boolean;
  /** In the place of the name: the word "plutos" on the first screen. */
  mark?: React.ReactNode;
  corner?: React.ReactNode;
  /** Words that lead out of here: in the corner, or under the others on its side, where the row is short. */
  way?: React.ReactNode;
  title: string;
  sub?: string;
}

export function Sky({ name, on = false, waiting = false, mark, corner, way, title, sub }: SkyProps) {
  const { width, height } = useWindowDimensions();
  const side = sideways(width, height);
  const said = sub ? `${title}. ${sub}` : title;
  useEffect(() => {
    // Android reads the live region below by itself.
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(said);
  }, [said]);
  return (
    <>
      <View style={s.top} pointerEvents="box-none">
        {mark ?? (
          <>
            <Dot color={on ? SKY_DOT.on : SKY_DOT.off} live={waiting} />
            <T v="name" style={[s.white, s.name]} numberOfLines={1} maxFontSizeMultiplier={1.4}>
              {name}
            </T>
          </>
        )}
        <View style={s.corner}>
          {corner}
          {!side && way}
        </View>
      </View>
      <Fade key={title}>
        <View accessibilityLiveRegion="polite">
          <T v={side ? "skySide" : "sky"} style={[s.white, s.title]} accessibilityRole="header" textBreakStrategy="balanced" lineBreakStrategyIOS="push-out">
            {title}
          </T>
          {sub && (
            <T v="sub" style={[s.white, s.sub]} maxFontSizeMultiplier={1.6}>
              {sub}
            </T>
          )}
        </View>
      </Fade>
      {side && way && <View style={s.way}>{way}</View>}
    </>
  );
}

function Fade({ children }: { children: React.ReactNode }) {
  const v = useArrival(motion.words);
  return (
    <Animated.View pointerEvents="none" style={{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }}>
      {children}
    </Animated.View>
  );
}

/** The icon at the top right. */
export function Corner({ label, onPress, children }: { label: string; onPress(): void; children: React.ReactNode }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [s.icon, pressed && s.pressed]}>
      {children}
    </Pressable>
  );
}

// --------------------------------------------------------------- the panel

interface PanelProps {
  /** Stays in sight above the part that scrolls. */
  head?: React.ReactNode;
  children?: React.ReactNode;
  /** Stays in sight below it: the buttons. */
  foot?: React.ReactNode;
  /** A line above the foot. Without it there is one only while the part that scrolls goes on below. */
  line?: boolean;
  /** Room under the last line of the part that scrolls. */
  gap?: number;
  /** The tallest the scrolling part gets, at the ordinary text size. */
  most?: number;
  /** Keeps the newest line in sight, as steps are added. */
  follow?: boolean;
}

export function Panel({ head, children, foot, line = false, gap = foot ? 0 : 20, most, follow = false }: PanelProps) {
  const k = useLook();
  const still = useStill();
  const { fontScale } = useWindowDimensions();
  const body = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [room, setRoom] = useState(0);
  const [need, setNeed] = useState(0);
  const [under, setUnder] = useState(false);
  const cut = need > room + 1 && room > 0;
  return (
    <View style={[s.panel, { backgroundColor: k.panel }]}>
      <View style={s.clip}>
        {head && <View style={s.head}>{head}</View>}
        {head && cut && under && <Hair style={s.rule} />}
        {children && (
          <ScrollView
            ref={body}
            style={[s.body, most !== undefined && { maxHeight: most * Math.max(1, fontScale) }]}
            contentContainerStyle={[s.inner, !head && s.innerTop, { paddingBottom: gap }]}
            keyboardShouldPersistTaps="handled"
            alwaysBounceVertical={false}
            overScrollMode="never"
            onScroll={(e) => setUnder(e.nativeEvent.contentOffset.y > 1)}
            scrollEventThrottle={32}
            onLayout={(e: LayoutChangeEvent) => setRoom(e.nativeEvent.layout.height)}
            onContentSizeChange={(_w, h) => {
              setNeed(h);
              if (follow) body.current?.scrollToEnd({ animated: !still });
            }}
          >
            {children}
          </ScrollView>
        )}
        {foot && (line || cut) && <Hair style={s.rule} />}
        {foot && <View style={[s.foot, !children && s.shrink]}>{foot}</View>}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  pressed: { opacity: 0.6 },
  picture: { position: "absolute", left: 0, top: 0, width: "100%", height: "100%" },
  column: { flex: 1, width: "100%", maxWidth: 464, alignSelf: "center" },
  across: { flex: 1, flexDirection: "row" },
  sky: { paddingHorizontal: 24 },
  skySide: { width: 206, marginRight: 12, paddingTop: 14 },
  middle: { flexGrow: 0, flexShrink: 1, flexBasis: 368, justifyContent: "flex-end" },
  air: { flexGrow: 1, flexShrink: 1, minHeight: 14 },
  low: { flexShrink: 1 },
  lowUp: { marginHorizontal: 12 },
  more: { position: "absolute", top: -13, left: 12, right: 12, height: 60, borderRadius: 22, opacity: 0.72 },
  white: { color: "#FFFFFF" },
  // The row is as tall as a thumb needs, without pushing the words apart.
  top: { flexDirection: "row", alignItems: "center", gap: 9, minHeight: TOUCH, marginVertical: -11, marginRight: -11 },
  name: { flexShrink: 1 },
  corner: { marginLeft: "auto" },
  way: { alignItems: "flex-start", marginTop: 6, marginLeft: -11 },
  icon: { width: TOUCH, height: TOUCH, alignItems: "center", justifyContent: "center" },
  // Its lines are closer than the font's own: without the extra room, Android cuts the tail of a last "g".
  title: { marginTop: 18, paddingBottom: 6, marginBottom: -6 },
  sub: { marginTop: 8 },
  panel: { flexShrink: 1, borderRadius: 24, boxShadow: SHADOW },
  clip: { flexShrink: 1, borderRadius: 24, overflow: "hidden" },
  head: { paddingHorizontal: 20, paddingTop: 20 },
  body: { flexGrow: 0, flexShrink: 1 },
  inner: { paddingHorizontal: 20 },
  innerTop: { paddingTop: 20 },
  foot: { paddingHorizontal: 20 },
  rule: { marginHorizontal: 20 },
});
