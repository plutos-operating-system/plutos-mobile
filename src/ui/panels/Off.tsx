import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Panel } from "../Hill";
import { Button, Quiet, T } from "../parts";
import { Sure } from "./Phone";

/** One try waits this long for the computer's answer. */
const TRY_MS = 9_000;

/** The computer doesn't answer. It says nothing to a phone it doesn't know, so the two causes look the same. */
export function Off({ onTry, onForget }: { onTry(): void; onForget(): void }) {
  const [tries, setTries] = useState(0);
  const [trying, setTrying] = useState(false);
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!tries) return;
    setTrying(true);
    const t = setTimeout(() => setTrying(false), TRY_MS);
    return () => clearTimeout(t);
  }, [tries]);
  return (
    <Panel
      foot={
        sure ? (
          <Sure onForget={onForget} onKeep={() => setSure(false)} />
        ) : (
          <View style={s.foot}>
            <Button
              label={trying ? "Trying…" : "Try again"}
              disabled={trying}
              onPress={() => {
                setTries(tries + 1);
                onTry();
              }}
            />
            <Quiet label="Forget this computer" onPress={() => setSure(true)} />
          </View>
        )
      }
    >
      <T>It may be switched off, or this phone may have been removed from it.</T>
    </Panel>
  );
}

const s = StyleSheet.create({ foot: { paddingTop: 18, paddingBottom: 8 } });
