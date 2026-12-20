import React from "react";
import { StyleSheet, View } from "react-native";
import type { Shot, Task } from "../../state/app";
import { Panel } from "../Hill";
import { Feet, Hair, SeeRow, T, Words } from "../parts";
import { reportAnswer } from "../report";
import { said, word } from "../scene";
import { Asked } from "./Job";

interface Props {
  job: Task;
  shot: Shot;
  now: number;
  can: boolean;
  onSee(): void;
  onAgain(): void;
  rows?: React.ReactNode;
}

/** Short results are read at a glance, long ones like a letter. */
const size = (text: string, answer: boolean) => (answer ? (text.length > 160 ? "text" : "answer") : text.length <= 60 ? "title" : text.length <= 140 ? "titleLong" : "text");

/** How a job ended, in the computer's own words. */
export function End({ job, shot, now, can, onSee, onAgain, rows }: Props) {
  const text = said(job);
  const answer = word(job) === "Here's your answer";
  // The assistant's own final words can be reported (report.ts).
  const report = job.result && (job.status === "done" || job.status === "failed") ? job.result : null;
  const again = can && job.mode !== "computer" && (job.status === "failed" || job.status === "lost");
  // After a job on the screen, the screen is the proof.
  const see = job.mode !== "ask" && job.status !== "failed";
  const words = !!report || again;
  return (
    <Panel
      head={<Asked job={job} />}
      line
      gap={16}
      foot={
        see || rows || words ? (
          <>
            {see && (
              <View style={s.see}>
                <SeeRow shot={shot} now={now} onPress={onSee} />
              </View>
            )}
            {see && rows && <Hair />}
            {rows}
            {(see || rows) && words && <Hair />}
            {words && (
              <Feet>
                {again && <Words label="Ask again" onPress={onAgain} />}
                {report && <Words label="Report this answer" tone="quiet" onPress={() => reportAnswer(report)} />}
              </Feet>
            )}
          </>
        ) : undefined
      }
    >
      {text ? (
        <T v={size(text, answer)} style={s.text} selectable>
          {text}
        </T>
      ) : null}
    </Panel>
  );
}

const s = StyleSheet.create({
  text: { marginTop: 8 },
  see: { paddingVertical: 14 },
});
