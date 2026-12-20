import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import type { AppState } from "../../state/app";
import { Panel } from "../Hill";
import { Button, Hair, Quiet, T, Words } from "../parts";
import { canAsk } from "../scene";
import { useLook } from "../theme";
import { dayOf } from "../when";

/** Forgetting takes two presses: one by mistake changes nothing. */
export function Sure({ onForget, onKeep }: { onForget(): void; onKeep(): void }) {
  return (
    <View style={s.sure}>
      <T>You'll have to pair again to use it from this phone.</T>
      <Button bad label="Forget it" onPress={onForget} style={s.forget} />
      <Quiet label="Keep it" onPress={onKeep} />
    </View>
  );
}

/** What the computer knows this phone as, and what it may do. */
export function Phone({ state, now, onForget, row }: { state: AppState; now: number; onForget(): void; row?: React.ReactNode }) {
  const k = useLook();
  const [sure, setSure] = useState(false);
  const rows: [string, string | undefined][] = [
    ["Name", state.paired?.as],
    ["Paired with", state.computerName],
    ["Since", state.paired ? dayOf(state.paired.at, now) : undefined],
    ["It can", canAsk(state) ? "Ask, and answer questions" : "Only look"],
  ];
  return (
    <Panel
      foot={
        sure ? (
          <>
            <Hair />
            <Sure onForget={onForget} onKeep={() => setSure(false)} />
          </>
        ) : (
          <>
            <Hair />
            <Words label="Forget this computer" tone="bad" onPress={() => setSure(true)} style={s.words} />
            <T v="small" tone="quiet" style={s.note}>
              This only removes it from this phone. To stop it from the other side, remove the phone in Settings on your computer.
            </T>
          </>
        )
      }
    >
      {row}
      <View style={s.rows}>
        {rows
          .filter(([, is]) => is)
          .map(([what, is], i) => (
            <View key={what} style={[s.row, i > 0 && [s.lined, { borderTopColor: k.line }]]} accessible accessibilityLabel={`${what}: ${is}`}>
              <T tone="quiet">{what}</T>
              <T v="strong" style={s.is}>
                {is}
              </T>
            </View>
          ))}
      </View>
    </Panel>
  );
}

const s = StyleSheet.create({
  lined: { borderTopWidth: 1 },
  rows: { marginTop: -14 },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 14, minHeight: 52, paddingVertical: 8 },
  is: { flexGrow: 1, flexShrink: 1, textAlign: "right" },
  words: { minHeight: 52 },
  note: { paddingBottom: 22 },
  sure: { paddingTop: 16, paddingBottom: 8 },
  forget: { marginTop: 18 },
});
