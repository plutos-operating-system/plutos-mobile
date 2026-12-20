import React from "react";
import { StyleSheet, View } from "react-native";
import type { Question as Q } from "../../state/app";
import { Panel } from "../Hill";
import { Button, Hair, Mark, Quiet, T, Words } from "../parts";
import { useLook } from "../theme";
import { useLarge } from "../useApp";
import { left } from "../when";

interface Props {
  q: Q;
  now: number;
  live: boolean;
  can: boolean;
  onAnswer(yes: boolean): void;
  onPairAgain(): void;
  /** There is another one: leads to it. */
  onOther?: () => void;
}

const WHERE = { device: "Needs your OK, on this computer", cloud: "Needs your OK, in the cloud" } as const;

/** Plutos needs a yes or a no before it changes something. */
export function Question({ q, now, live, can, onAnswer, onPairAgain, onOther }: Props) {
  const k = useLook();
  const large = useLarge();
  const wait = q.busy !== undefined || !live;
  // In the place of the blue button: why there is none.
  const not = !can ? "This phone can only look. Answer on your computer." : q.onComputer ? "You can only say yes to this one at your computer." : null;
  return (
    <Panel
      head={
        <View style={s.meta}>
          <Mark v="small" color={k.coral} />
          <View style={[s.where, !large && s.side]}>
            <T v="small" tone="quiet" style={!large && s.where}>
              {q.where ? WHERE[q.where] : "Needs your OK"}
            </T>
            <T v="small" tone="quiet">
              {left(q.deadline - now)}
            </T>
          </View>
        </View>
      }
      line={not !== null}
      gap={not === null ? 0 : 18}
      foot={
        <View style={[s.foot, not !== null && s.footNot]}>
          {q.error && (
            <View accessible accessibilityRole="alert" style={s.error}>
              <T tone="bad">{q.error}</T>
            </View>
          )}
          {q.pairAgain && <Quiet label="Pair again" onPress={onPairAgain} />}
          {not && <T style={s.not}>{not}</T>}
          {can && (
            <>
              {!q.onComputer && (
                <Button label={q.busy === "approve" ? "One moment…" : q.approveLabel} disabled={wait} onPress={() => onAnswer(true)} />
              )}
              <Quiet label={q.busy === "decline" ? "One moment…" : "Not now"} disabled={wait} onPress={() => onAnswer(false)} />
              {!live && (
                <T v="small" tone="quiet" style={s.waiting}>
                  Waiting for your computer
                </T>
              )}
            </>
          )}
          {onOther && (
            <View style={s.other}>
              <Hair style={s.line} />
              <Words label="See the other question" tone="quiet" onPress={onOther} />
            </View>
          )}
        </View>
      }
    >
      <T v="question" accessibilityRole="header" style={s.title}>
        {q.summary}
      </T>
      {q.details.length > 0 && (
        <View style={s.details}>
          {q.details.map((d, i) => (
            <T key={i} tone="quiet" style={s.detail}>
              {d}
            </T>
          ))}
        </View>
      )}
    </Panel>
  );
}

const s = StyleSheet.create({
  meta: { flexDirection: "row", gap: 9 },
  side: { flexDirection: "row", gap: 9 },
  where: { flex: 1 },
  title: { marginTop: 10 },
  details: { marginTop: 14 },
  detail: { lineHeight: 28 },
  foot: { paddingTop: 22, paddingBottom: 8 },
  footNot: { paddingTop: 16 },
  error: { paddingBottom: 14 },
  not: { paddingBottom: 12 },
  waiting: { textAlign: "center", paddingBottom: 10 },
  other: { alignItems: "center" },
  line: { alignSelf: "stretch", marginTop: 4 },
});
