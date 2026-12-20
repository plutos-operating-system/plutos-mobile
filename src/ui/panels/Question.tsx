import React from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import type { Question as Q, Task } from "../../state/app";
import { Panel } from "../Hill";
import { Button, Feet, Hair, Mark, Quiet, T, Words } from "../parts";
import { linesOf } from "../scene";
import { useLook } from "../theme";
import { useLarge } from "../useApp";
import { left } from "../when";
import { StopButton, StopError } from "./Job";

interface Props {
  q: Q;
  /** The job on the computer's screen, if one runs. It waits behind the question. */
  job?: Task;
  now: number;
  live: boolean;
  can: boolean;
  onAnswer(yes: boolean): void;
  onPairAgain(): void;
  onSee(): void;
  onStop(): void;
  /** There is another one: leads to it. */
  onOther?: () => void;
}

const WHERE = { device: "Needs your OK, on this computer", cloud: "Needs your OK, in the cloud" } as const;

/** Plutos needs a yes or a no before it changes something. */
export function Question({ q, job, now, live, can, onAnswer, onPairAgain, onSee, onStop, onOther }: Props) {
  const k = useLook();
  const large = useLarge();
  const { height } = useWindowDimensions();
  // Little height: the two answers share a row, so that what they are about stays in sight.
  const low = height < 700 && !large && !q.onComputer;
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
              <View testID="answers" style={low && s.row}>
                {!q.onComputer && (
                  <Button label={q.busy === "approve" ? "One moment…" : q.approveLabel} disabled={wait} style={low && s.yes} onPress={() => onAnswer(true)} />
                )}
                <Quiet label={q.busy === "decline" ? "One moment…" : "Not now"} disabled={wait} style={low && s.no} onPress={() => onAnswer(false)} />
              </View>
              {!live && (
                <T v="small" tone="quiet" style={s.waiting}>
                  Waiting for your computer
                </T>
              )}
            </>
          )}
          {/* A question never hides the screen it is about, nor the way to stop. */}
          <Hair style={s.line} />
          <StopError job={job} style={s.stopError} />
          <Feet>
            <Words label="See the screen" onPress={onSee} />
            {job && can && <StopButton job={job} live={live} onStop={onStop} />}
            {onOther && <Words label="See the other question" tone="quiet" onPress={onOther} />}
          </Feet>
        </View>
      }
    >
      <T v="question" accessibilityRole="header" style={s.title}>
        {q.summary}
      </T>
      {q.details.length > 0 && (
        <View style={s.details}>
          {linesOf(q).map((d, i) => (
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
  details: { marginTop: 12 },
  detail: { lineHeight: 23, paddingVertical: 3 },
  foot: { paddingTop: 22 },
  footNot: { paddingTop: 16 },
  error: { paddingBottom: 14 },
  not: { paddingBottom: 12 },
  waiting: { textAlign: "center", paddingBottom: 10 },
  row: { flexDirection: "row-reverse", alignItems: "center", paddingBottom: 10 },
  yes: { flex: 1 },
  no: { paddingLeft: 0, paddingRight: 26 },
  line: { marginTop: 4 },
  stopError: { paddingTop: 12 },
});
