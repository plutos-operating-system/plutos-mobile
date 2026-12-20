import React from "react";
import { Image, StyleSheet, View } from "react-native";
import type { App } from "../state/app";
import { Panel, Place, Sky } from "./Hill";
import { Button, Quiet, T } from "./parts";

/** The word as the brand draws it, 112 wide; the same white by day and at night. */
function Word() {
  return <Image source={require("../../assets/word.png")} style={s.word} resizeMode="contain" accessible accessibilityRole="image" accessibilityLabel="plutos" />;
}

export function Welcome({ app, onScan }: { app: App; onScan(): void }) {
  return (
    <Place id="welcome" sky={<Sky mark={<Word />} title="Control your computer from here" />}>
      <Panel
        foot={
          <View style={s.foot}>
            <Button label="Scan the code" onPress={onScan} />
            <Quiet label="Try the demo" onPress={() => app.startDemo()} />
          </View>
        }
      >
        <T>On your computer, open Settings, then Control from your phone. It shows a code to scan.</T>
      </Panel>
    </Place>
  );
}

const s = StyleSheet.create({
  word: { width: 112, height: 30 },
  foot: { paddingTop: 18, paddingBottom: 8 },
});
