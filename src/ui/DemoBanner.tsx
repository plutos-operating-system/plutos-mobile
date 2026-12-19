import React from "react";
import { StyleSheet, View } from "react-native";
import type { App } from "../state/app";
import { Button, T } from "./parts";
import { color, radius, space } from "./theme";

/** On every screen in demo mode: nothing here touches a real computer. */
export function DemoBanner({ app }: { app: App }) {
  return (
    <View style={s.banner}>
      <View style={s.text} accessible accessibilityRole="text">
        <View style={s.dot} />
        <T v="small" style={s.words}>
          Demo: not connected to a computer
        </T>
      </View>
      <Button kind="soft" small label="Leave demo" onPress={() => app.leaveDemo()} />
    </View>
  );
}

const s = StyleSheet.create({
  banner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    marginHorizontal: space.l,
    marginBottom: 6,
    paddingVertical: space.s,
    paddingLeft: 14,
    paddingRight: space.s,
    borderRadius: radius.field,
    backgroundColor: color.accentFill,
  },
  text: { flex: 1, flexDirection: "row", alignItems: "center", gap: space.s },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: color.accent },
  words: { color: color.accent, flexShrink: 1 },
});
