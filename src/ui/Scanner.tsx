// Scans the QR code the computer shows. The first code ends the scan: it goes
// to the app once, then the scanner closes. iOS scans with the camera's own
// object output; Android has none, so it uses the app's own QR reader
// (modules/qr-scanner, ZXing), which reads codes on the phone and sends
// nothing anywhere. If neither can run here, the screen says so and the paste
// field takes over: the screen itself never fails.
import React, { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { KeyboardAvoidingView, Linking, Platform, Pressable, StyleSheet, TextInput, View } from "react-native";
import { Camera, isScannedCode, useCameraDevice, useCameraPermission, VisionCamera, type CameraOutput, type ScannedObject } from "react-native-vision-camera";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import type { App } from "../state/app";
import { T, Words } from "./parts";
import { day, GROUND, night, type } from "./theme";
import { useBack } from "./useApp";

type QrPackage = typeof import("plutos-qr-scanner");

// The output that reports QR codes on this platform, or null when it can't be
// made here. The QR reader is loaded only on Android: it is not linked into
// the iOS app.
export function makeScanOutput(onCode: (text: string) => void): CameraOutput | null {
  try {
    if (Platform.OS === "android") {
      const { createQrOutput } = require("plutos-qr-scanner") as QrPackage;
      // A frame it can't read is skipped there; the next one is tried.
      return createQrOutput((text) => {
        if (text) onCode(text);
      });
    }
    const output = VisionCamera.createObjectOutput({ enabledObjectTypes: ["qr"] });
    output.setOnObjectsScannedCallback((objects: ScannedObject[]) => {
      for (const o of objects) {
        if (isScannedCode(o) && o.value) {
          onCode(o.value);
          return;
        }
      }
    });
    return output;
  } catch {
    return null;
  }
}

// Anything the camera view throws ends the scan, not the screen.
class Guard extends Component<{ onFail(): void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function Scanner({ app, onClose }: { app: App; onClose(): void }) {
  const inset = useSafeAreaInsets();
  const { hasPermission, canRequestPermission, requestPermission } = useCameraPermission();
  const device = useCameraDevice("back");
  const done = useRef(false);
  const [link, setLink] = useState("");
  useBack(onClose);

  useEffect(() => {
    if (!hasPermission && canRequestPermission) requestPermission().catch(() => {});
    // Ask once, when the scanner opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const use = useCallback(
    (text: string) => {
      if (done.current) return;
      done.current = true;
      app.useScannedLink(text);
      onClose();
    },
    [app, onClose],
  );

  const latestUse = useRef(use);
  latestUse.current = use;
  // Made once per scanner; a failure here only turns scanning off.
  const output = useMemo(() => makeScanOutput((text) => latestUse.current(text)), []);
  const [failed, setFailed] = useState(false);
  const canScan = hasPermission && !!device && !!output && !failed;

  const why = !hasPermission
    ? "Plutos needs the camera to scan the code. Allow it in this phone's settings."
    : !device
      ? "No camera found on this phone."
      : "This phone can't scan codes here. Paste the link instead.";

  return (
    <View style={s.cover} accessibilityViewIsModal>
      {canScan && (
        <>
          <Guard onFail={() => setFailed(true)}>
            <Camera style={StyleSheet.absoluteFill} device={device} isActive outputs={[output]} />
          </Guard>
          <Edges />
          <View style={s.frame} pointerEvents="none">
            <View style={[s.mark, s.tl]} />
            <View style={[s.mark, s.tr]} />
            <View style={[s.mark, s.bl]} />
            <View style={[s.mark, s.br]} />
          </View>
        </>
      )}
      <KeyboardAvoidingView behavior="padding" style={s.fill} pointerEvents="box-none">
        <View style={[s.page, { paddingTop: inset.top + 17, paddingBottom: Math.max(16, inset.bottom + 10) }]} pointerEvents="box-none">
          <View accessible accessibilityRole="header">
            <T v="sky" style={s.white}>
              {canScan ? "Point at the code" : "Scan the code"}
            </T>
          </View>
          <T v="sub" style={[s.white, s.sub]}>
            {canScan ? "It's on your computer's screen." : why}
          </T>
          <View style={s.gap} pointerEvents="none" />
          {!hasPermission && <White label="Open Settings" onPress={() => Linking.openSettings().catch(() => {})} />}
          {/* Debug builds always offer it (the emulator flows need it); release
              builds offer it whenever the camera can't scan. */}
          {(__DEV__ || !canScan) && (
            <View style={s.paste}>
              <TextInput
                style={[type.text, s.input]}
                value={link}
                onChangeText={setLink}
                placeholder="Paste a link"
                placeholderTextColor={night.quiet}
                accessibilityLabel="Paste a link"
                autoCapitalize="none"
                autoCorrect={false}
              />
              <Words white label="Use this link" onPress={() => link.trim() && use(link)} style={s.use} />
            </View>
          )}
          <White label="Cancel" onPress={onClose} />
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

/** The picture fades into black behind the words at the top and the button below. */
function Edges() {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id="edges" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={GROUND} stopOpacity="1" />
            <Stop offset="0.18" stopColor={GROUND} stopOpacity="1" />
            <Stop offset="0.38" stopColor={GROUND} stopOpacity="0" />
            <Stop offset="0.74" stopColor={GROUND} stopOpacity="0" />
            <Stop offset="0.92" stopColor={GROUND} stopOpacity="1" />
            <Stop offset="1" stopColor={GROUND} stopOpacity="1" />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#edges)" />
      </Svg>
    </View>
  );
}

/** A white button, as everything here is on black. */
function White({ label, onPress }: { label: string; onPress(): void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [s.button, pressed && s.pressed]}>
      <T v="button" style={s.buttonText}>
        {label}
      </T>
    </Pressable>
  );
}

const CORNER = 34;
const s = StyleSheet.create({
  fill: { flex: 1 },
  cover: { ...StyleSheet.absoluteFill, backgroundColor: GROUND },
  page: { flex: 1, paddingHorizontal: 24, width: "100%", maxWidth: 464, alignSelf: "center" },
  white: { color: "#FFFFFF" },
  sub: { marginTop: 8 },
  gap: { flex: 1 },
  frame: { position: "absolute", width: 252, height: 252, left: "50%", top: "51%", marginLeft: -126, marginTop: -126 },
  mark: { position: "absolute", width: CORNER, height: CORNER, borderColor: "#FFFFFF" },
  tl: { left: 0, top: 0, borderLeftWidth: 3, borderTopWidth: 3, borderTopLeftRadius: 16 },
  tr: { right: 0, top: 0, borderRightWidth: 3, borderTopWidth: 3, borderTopRightRadius: 16 },
  bl: { left: 0, bottom: 0, borderLeftWidth: 3, borderBottomWidth: 3, borderBottomLeftRadius: 16 },
  br: { right: 0, bottom: 0, borderRightWidth: 3, borderBottomWidth: 3, borderBottomRightRadius: 16 },
  paste: { flexDirection: "row", alignItems: "center", gap: 14, marginBottom: 12 },
  input: { flex: 1, minHeight: 48, borderRadius: 14, paddingHorizontal: 14, color: "#FFFFFF", backgroundColor: night.panel, lineHeight: undefined },
  use: { paddingHorizontal: 4 },
  button: { minHeight: 54, marginTop: 8, borderRadius: 15, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center", paddingHorizontal: 20, paddingVertical: 8 },
  buttonText: { color: day.ink, textAlign: "center" },
  pressed: { opacity: 0.8 },
});
