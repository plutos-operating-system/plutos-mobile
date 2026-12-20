import React from "react";
import { StyleSheet, View, type StyleProp, type TextStyle } from "react-native";
import type { Step, Task } from "../../state/app";
import { Panel } from "../Hill";
import { Feet, Hair, Mark, T, Words } from "../parts";
import { useLook } from "../theme";
import { useLarge } from "../useApp";
import { clock } from "../when";

/** What was asked, and when. */
export function Asked({ job }: { job: Task }) {
  const large = useLarge();
  return (
    <View style={!large && s.asked}>
      <T v="small" tone="quiet" style={!large && s.fill}>
        {job.text}
      </T>
      <T v="small" tone="quiet">
        {clock(job.endedAt ?? job.at)}
      </T>
    </View>
  );
}

function Line({ text, now }: { text: string; now: boolean }) {
  const k = useLook();
  return (
    <View style={s.step} accessible accessibilityLabel={`${text}, ${now ? "now" : "done"}`} accessibilityLiveRegion={now ? "polite" : "none"}>
      <Mark color={now ? k.mint : k.rest} live={now} />
      <T v={now ? "strong" : "text"} tone={now ? "ink" : "quiet"} style={s.fill}>
        {text}
      </T>
    </View>
  );
}

/** A job with no step to show. It may have begun long before this phone heard of it. */
export const AT_IT = "Working on it";

function Steps({ steps }: { steps: Step[] }) {
  if (!steps.length) return <Line text={AT_IT} now />;
  return (
    <>
      {steps.map((x, i) => (
        <Line key={i} text={x.text} now={!x.done && i === steps.length - 1} />
      ))}
    </>
  );
}

/** Stops the job on the screen; says so until the computer has. */
export function StopButton({ job, live, onStop, as: As = Words }: { job: Task; live: boolean; onStop(): void; as?: React.ComponentType<{ label: string; disabled: boolean; tone?: "quiet"; onPress(): void }> }) {
  return <As label={job.stopping ? "Stopping…" : "Stop"} tone="quiet" disabled={!!job.stopping || !live} onPress={onStop} />;
}

/** Why a Stop didn't work. */
export function StopError({ job, style }: { job?: Task; style?: StyleProp<TextStyle> }) {
  if (!job?.stopError) return null;
  return (
    <View accessible accessibilityRole="alert">
      <T v="small" tone="bad" style={style}>
        {job.stopError}
      </T>
    </View>
  );
}

/** Room under the newest step. */
const GAP = 14;
/** Five steps are in sight, the newest last. */
const STEPS = 5 * 36 + GAP;

interface Props {
  job: Task;
  live: boolean;
  can: boolean;
  onSee(): void;
  onStop(): void;
  /** Other jobs, each a row. */
  rows?: React.ReactNode;
}

/** A job that goes on: its steps, or what it waits for at the computer. */
export function Job({ job, live, can, onSee, onStop, rows }: Props) {
  const screen = job.mode !== "ask"; // a plain question has no steps, and can't be stopped
  const waits = job.status === "waiting";
  return (
    <Panel
      head={
        waits ? (
          <Asked job={job} />
        ) : (
          <T v="title" style={s.title}>
            {job.text}
          </T>
        )
      }
      most={STEPS}
      follow={!waits}
      line
      gap={GAP}
      foot={
        screen || rows ? (
          <>
            {rows}
            {screen && rows && <Hair />}
            <StopError job={job} style={s.error} />
            {screen && (
              <Feet>
                <Words label="See the screen" onPress={onSee} />
                {can && <StopButton job={job} live={live} onStop={onStop} />}
              </Feet>
            )}
          </>
        ) : undefined
      }
    >
      {waits ? (
        <T v="titleLong" style={s.waits}>
          {job.result}
        </T>
      ) : (
        <Steps steps={job.steps} />
      )}
    </Panel>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  asked: { flexDirection: "row", gap: 14 },
  title: { paddingBottom: 12 },
  step: { flexDirection: "row", gap: 13, paddingVertical: 6 },
  waits: { marginTop: 8 },
  error: { paddingTop: 12 },
});
