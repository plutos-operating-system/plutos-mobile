import React from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { Panel, useTight } from "../Hill";
import { Round, T, Toggle } from "../parts";
import { type, useLook } from "../theme";
import { useLarge } from "../useApp";

const IDEAS = ["Put my bills in one folder", "Tidy my Downloads folder", "Add up my holiday budget"];

/** What is being typed. Home keeps it, so nothing on the way loses it. */
export interface Draft {
  text: string;
  /** Whether the job may use the computer's screen; else it is asked in words. */
  screen: boolean;
}

interface Props {
  draft: Draft;
  onDraft(d: Draft): void;
  onSend(): void;
  live: boolean;
  /** Another job is using the screen; only one at a time can. */
  taken: boolean;
  /** Something that waits meanwhile: a row above the rest. */
  row?: React.ReactNode;
}

export function Ask({ draft, onDraft, onSend, live, taken, row }: Props) {
  const k = useLook();
  const ready = live && !!draft.text.trim();
  const send = () => ready && onSend();
  const large = useLarge();
  const tight = useTight();
  const ideas = !draft.text && !tight;
  const above = !tight && row;
  const alone = !above && !ideas;
  return (
    <Panel
      line={!alone}
      foot={
        <View style={[s.foot, alone && s.alone, tight && s.tight]}>
          <TextInput
            style={[type.answer, s.field, { color: k.ink }]}
            value={draft.text}
            onChangeText={(text) => onDraft({ ...draft, text })}
            placeholder="Ask Plutos"
            placeholderTextColor={k.quiet}
            selectionColor={k.main}
            cursorColor={k.main}
            autoFocus
            // On its side Android covers the app with a typing page of its own,
            // without the switch. Only large text needs it.
            disableFullscreenUI={!large}
            multiline
            maxLength={4000}
            accessibilityLabel="Ask Plutos"
            // The same on both phones, for the emulator flows (e2e/).
            testID="task-field"
            submitBehavior="submit"
            returnKeyType="send"
            onSubmitEditing={send}
          />
          {!live && (
            <T v="small" tone="quiet">
              Waiting for your computer
            </T>
          )}
          <View style={s.row}>
            <Toggle
              label="Use the screen"
              note={taken ? "Another job is using it" : undefined}
              on={draft.screen && !taken}
              disabled={taken}
              onChange={(screen) => onDraft({ ...draft, screen })}
            />
            <Pressable accessibilityRole="button" accessibilityLabel="Send" accessibilityState={{ disabled: !ready }} disabled={!ready} onPress={send} style={({ pressed }) => pressed && s.pressed}>
              <Round size={48} style={!ready && s.off} />
            </Pressable>
          </View>
        </View>
      }
    >
      {!alone && (
        <>
          {above}
          {ideas &&
            IDEAS.map((idea, i) => (
              <Pressable
                key={idea}
                accessibilityRole="button"
                accessibilityLabel={idea}
                onPress={() => onDraft({ ...draft, text: idea })}
                style={({ pressed }) => [s.idea, (i > 0 || !!above) && [s.lined, { borderTopColor: k.line }], pressed && s.pressed]}
              >
                <T>{idea}</T>
              </Pressable>
            ))}
        </>
      )}
    </Panel>
  );
}

const s = StyleSheet.create({
  pressed: { opacity: 0.6 },
  off: { opacity: 0.4 },
  idea: { minHeight: 50, justifyContent: "center", paddingVertical: 8 },
  lined: { borderTopWidth: 1 },
  foot: { flexShrink: 1, paddingTop: 16, paddingBottom: 12, gap: 10 },
  alone: { paddingTop: 22 },
  tight: { paddingTop: 12, paddingBottom: 8, gap: 6 },
  // A TextInput sets its own line height; a fixed one cuts letters off on Android.
  field: { flexShrink: 1, minHeight: 30, maxHeight: 132, padding: 0, lineHeight: undefined, textAlignVertical: "top" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, marginRight: -8 },
});
