import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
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

function Steps({ steps, none }: { steps: Step[]; none: string }) {
  if (!steps.length) return <Line text={none} now />;
  return (
    <>
      {steps.map((x, i) => (
        <Line key={x.n} text={x.text} now={!x.done && i === steps.length - 1} />
      ))}
    </>
  );
}

/** Stops the job on the screen; says so until the computer has answered. */
export function StopButton({ onStop, live, as: As = Words }: { onStop(): Promise<void>; live: boolean; as?: React.ComponentType<{ label: string; disabled: boolean; tone?: "quiet"; onPress(): void }> }) {
  const [stopping, setStopping] = useState(false);
  const stop = () => {
    setStopping(true);
    onStop().finally(() => setStopping(false));
  };
  return <As label={stopping ? "Stopping…" : "Stop"} tone="quiet" disabled={stopping || !live} onPress={stop} />;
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
  onStop(): Promise<void>;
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
            {screen && (
              <Feet>
                <Words label="See the screen" onPress={onSee} />
                {can && <StopButton onStop={onStop} live={live} />}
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
        <Steps steps={job.steps} none={screen ? "Starting" : "Working on it"} />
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
});
