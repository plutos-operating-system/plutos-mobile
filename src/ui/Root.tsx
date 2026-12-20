import React, { useEffect, useState } from "react";
import { AppState as Lifecycle, StatusBar, StyleSheet, View } from "react-native";
import type { App } from "../state/app";
import { Hill } from "./Hill";
import { Home } from "./Home";
import { Invite, PairFailed, Pairing } from "./Pairing";
import { Removed } from "./Removed";
import { Scanner } from "./Scanner";
import { useAppState } from "./useApp";
import { Welcome } from "./Welcome";

/** The whole app: the hill, and on it one screen for each of the app's boot states. */
export function Root({ app }: { app: App }) {
  const state = useAppState(app);
  const [scanning, setScanning] = useState(false);
  useEffect(() => {
    // Coming back to the front: reconnect now rather than at the next retry,
    // and check a live connection if the app was away a while.
    const sub = Lifecycle.addEventListener("change", (s) => (s === "active" ? app.wake() : app.sleep()));
    return () => sub.remove();
  }, [app]);
  const b = state.boot;
  const scan = () => setScanning(true);
  const canScan = b.name === "welcome" || b.name === "pair-failed";
  let screen: React.ReactNode;
  switch (b.name) {
    case "loading":
      screen = <View style={s.fill} accessible accessibilityLabel="Loading" accessibilityState={{ busy: true }} />;
      break;
    case "welcome":
      screen = b.problem ? <PairFailed app={app} state={state} onScan={scan} /> : <Welcome app={app} onScan={scan} />;
      break;
    case "invite":
      screen = <Invite app={app} state={state} />;
      break;
    case "pairing":
      screen = <Pairing app={app} state={state} />;
      break;
    case "pair-failed":
      screen = <PairFailed app={app} state={state} onScan={scan} />;
      break;
    case "main":
      screen = state.conn === "removed" ? <Removed app={app} state={state} /> : <Home app={app} state={state} />;
      break;
  }
  return (
    <Hill>
      <StatusBar barStyle="light-content" />
      {screen}
      {scanning && canScan && <Scanner app={app} onClose={() => setScanning(false)} />}
    </Hill>
  );
}

const s = StyleSheet.create({ fill: { flex: 1 } });
