import React, { Component, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Panel, Place, Sky } from "./Hill";
import { Button, T } from "./parts";
import { day } from "./theme";

/**
 * Stands between a screen that can't be drawn and the whole app closing. It
 * says so and offers to draw it again. Nothing is recorded or sent anywhere.
 * The wallpaper stays out of it, in case that is what went wrong.
 */
export class Crash extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <View style={s.fill}>
        <Place id="crash" sky={<Sky name="Plutos" title="Something went wrong" />}>
          <Panel
            foot={
              <View style={s.foot}>
                <Button label="Show it again" onPress={() => this.setState({ failed: false })} />
              </View>
            }
          >
            <T>This screen couldn't be shown. Nothing on your computer was changed by this.</T>
          </Panel>
        </Place>
      </View>
    );
  }
}

const s = StyleSheet.create({
  fill: { flex: 1, backgroundColor: day.sky },
  foot: { paddingTop: 18, paddingBottom: 20 },
});
