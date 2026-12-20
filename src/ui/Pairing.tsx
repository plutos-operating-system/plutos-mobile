// Pairing, one step a page: name this phone, reach the computer, compare the
// numbers. And what to do when it didn't work.
import React from "react";
import { StyleSheet, TextInput, View } from "react-native";
import type { App, AppState } from "../state/app";
import { Panel, Place, Sky, useTight } from "./Hill";
import { Button, Mark, Quiet, T } from "./parts";
import { font, type, useLook } from "./theme";
import { useBack, useLarge } from "./useApp";

type Props = { app: App; state: AppState };

export function Invite({ app, state }: Props) {
  const k = useLook();
  const replaces = state.boot.name === "invite" ? state.boot.replaces : undefined;
  const large = useLarge();
  const tight = useTight();
  const no = () => app.dismissPairFailure();
  useBack(no);
  return (
    <Place id="invite" sky={<Sky name={replaces ? `Paired with ${replaces}` : "Not paired yet"} title="Pair with this computer?" />}>
      <Panel
        foot={
          !tight && (
            <View style={s.foot}>
              <Button label="Pair this phone" disabled={!state.phoneName.trim()} onPress={() => app.startPairing()} />
              <Quiet label="Not now" onPress={no} />
            </View>
          )
        }
      >
        {replaces && <T style={s.note}>This phone is paired with {replaces}. Pairing again replaces it.</T>}
        <T v="small" tone="quiet" nativeID="phone-name">
          This phone's name
        </T>
        <TextInput
          style={[type.sub, s.field, { color: k.ink, backgroundColor: k.soft }]}
          value={state.phoneName}
          onChangeText={(t) => app.setPhoneName(t)}
          maxLength={40}
          autoCorrect={false}
          autoComplete="off"
          returnKeyType="done"
          disableFullscreenUI={!large}
          accessibilityLabel="This phone's name"
          accessibilityLabelledBy="phone-name"
          selectionColor={k.main}
          cursorColor={k.main}
        />
        <T v="small" tone="quiet">
          Your computer shows this name when the phone asks for something.
        </T>
      </Panel>
    </Place>
  );
}

export function Pairing({ app, state }: Props) {
  const k = useLook();
  const b = state.boot.name === "pairing" ? state.boot : null;
  useBack(() => app.cancelPairing());
  if (b?.stage !== "code" || !b.code) {
    return (
      <Place id="reach" sky={<Sky name="Not paired yet" waiting title="Connecting to your computer" />}>
        <Panel foot={<Quiet label="Cancel" onPress={() => app.cancelPairing()} style={s.cancel} />}>
          <T>Setting up a private line between this phone and your computer.</T>
        </Panel>
      </Place>
    );
  }
  const digits = b.code.split("");
  return (
    <Place id="code" sky={<Sky name={b.computer || "Your computer"} on title="Do the codes match?" />}>
      <Panel
        line
        gap={16}
        foot={
          <View style={s.different}>
            <Quiet label="They're different" onPress={() => app.codesDiffer()} />
          </View>
        }
      >
        <View style={s.code} accessible accessibilityRole="image" accessibilityLabel={`Code ${digits.join(" ")}`}>
          {digits.map((d, i) => (
            <T key={i} v="code" style={s.digit} maxFontSizeMultiplier={1.15}>
              {d}
            </T>
          ))}
        </View>
        <T style={s.compare}>Your computer shows four numbers too. If they're the same, choose Allow there.</T>
        <View style={s.waiting} accessible accessibilityRole="text">
          <Mark v="small" color={k.mint} live />
          <T v="small" tone="quiet" style={s.shrink}>
            Waiting for your computer
          </T>
        </View>
      </Panel>
    </Place>
  );
}

const PROBLEMS = {
  unreadable: "That isn't a Plutos code. Scan it again, or make a new one on your computer.",
  unpaired: "Pairing didn't finish, so this phone isn't paired any more. Scan the code on your computer again.",
  newer: "That code is from a newer Plutos. Update this app, then scan it again.",
} as const;

/** Pairing, or the scan before it, didn't work: why, and the way on. */
export function PairFailed({ app, state, onScan }: Props & { onScan(): void }) {
  const b = state.boot;
  const scan = b.name === "welcome";
  const problem = scan && b.problem && b.problem !== "none" ? b.problem : "unreadable";
  const why = b.name === "pair-failed" ? b.reason : PROBLEMS[problem];
  const again = b.name === "pair-failed" && b.again;
  const back = () => app.dismissPairFailure();
  useBack(back);
  return (
    <Place id="failed" sky={<Sky name="Not paired" title="Pairing didn't work" />}>
      <Panel
        foot={
          <View style={s.foot}>
            {again ? <Button label="Try again" onPress={() => app.retryPairing()} /> : <Button label={scan ? "Scan again" : "Scan the new code"} onPress={onScan} />}
            <Quiet label="Back" onPress={back} />
          </View>
        }
      >
        <View accessible accessibilityRole="alert">
          <T>{why}</T>
        </View>
      </Panel>
    </Place>
  );
}

const s = StyleSheet.create({
  shrink: { flexShrink: 1 },
  foot: { paddingTop: 18, paddingBottom: 8 },
  cancel: { marginTop: 6, marginBottom: 6 },
  note: { marginBottom: 16 },
  field: { minHeight: 52, marginTop: 7, marginBottom: 10, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 14, fontFamily: font.medium, lineHeight: undefined },
  code: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 26, paddingTop: 4 },
  digit: { fontVariant: ["tabular-nums"] },
  compare: { marginTop: 16 },
  waiting: { flexDirection: "row", gap: 9, marginTop: 16 },
  different: { paddingBottom: 4 },
});
