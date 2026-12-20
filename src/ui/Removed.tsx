import React from "react";
import { StyleSheet, View } from "react-native";
import type { App, AppState } from "../state/app";
import { Panel, Place, Sky } from "./Hill";
import { Button, T } from "./parts";

/** The computer said that this phone may no longer control it. */
export function Removed({ app, state }: { app: App; state: AppState }) {
  const name = state.computerName || "Your computer";
  return (
    <Place id="removed" dim sky={<Sky name={name} title="This phone was removed" />}>
      <Panel
        foot={
          <View style={s.foot}>
            <Button label="Pair again" onPress={() => app.forget()} />
          </View>
        }
      >
        <T>{name} no longer lets this phone control it. Nothing from this phone will be answered.</T>
      </Panel>
    </Place>
  );
}

const s = StyleSheet.create({ foot: { paddingTop: 18, paddingBottom: 20 } });
