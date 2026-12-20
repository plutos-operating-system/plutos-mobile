import React from "react";
import { StyleSheet, View } from "react-native";
import type { Shot } from "../../state/app";
import { Panel } from "../Hill";
import { Row, SeeRow } from "../parts";

interface Props {
  shot: Shot;
  now: number;
  last: { text: string; when: string } | null;
  onSee(): void;
  onEarlier(): void;
}

/** Nothing is going on: the screen as it was last seen, and the last thing that happened. */
export function Rest({ shot, now, last, onSee, onEarlier }: Props) {
  return (
    <Panel
      end={2}
      foot={last && <Row label={`${last.text}. ${last.when}. See what happened earlier`} text={last.text} note={last.when} line onPress={onEarlier} />}
    >
      <View style={s.see}>
        <SeeRow shot={shot} now={now} onPress={onSee} />
      </View>
    </Panel>
  );
}

const s = StyleSheet.create({ see: { marginTop: -4, paddingBottom: 14 } });
