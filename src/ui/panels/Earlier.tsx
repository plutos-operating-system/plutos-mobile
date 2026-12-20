import React from "react";
import { StyleSheet, View } from "react-native";
import { Panel } from "../Hill";
import { T } from "../parts";
import type { Row } from "../scene";
import { useLook } from "../theme";
import { clock } from "../when";

/** What this phone asked for and what changed on the computer, by day. */
export function Earlier({ days, row }: { days: { day: string; rows: Row[] }[]; row?: React.ReactNode }) {
  const k = useLook();
  return (
    <Panel end={8}>
      {row}
      {days.length === 0 && <T style={s.none}>Nothing yet. What you ask for and what changes on your computer shows up here.</T>}
      {days.map(({ day, rows }, i) => (
        <View key={day} style={i > 0 && s.later}>
          <T v="day" tone="quiet" accessibilityRole="header">
            {day}
          </T>
          {rows.map((r, n) => (
            <View key={r.key} style={[s.row, n > 0 && [s.lined, { borderTopColor: k.line }]]}>
              <View style={s.text}>
                <T v="strong">{r.text}</T>
                <T v="small" tone="quiet" numberOfLines={3}>
                  {r.sub}
                </T>
              </View>
              <T v="small" tone="quiet" style={s.time}>
                {clock(r.at)}
              </T>
            </View>
          ))}
        </View>
      ))}
    </Panel>
  );
}

const s = StyleSheet.create({
  lined: { borderTopWidth: 1 },
  none: { paddingBottom: 12 },
  later: { marginTop: 20 },
  row: { flexDirection: "row", gap: 14, paddingVertical: 12 },
  text: { flex: 1, gap: 2 },
  time: { lineHeight: 22 },
});
