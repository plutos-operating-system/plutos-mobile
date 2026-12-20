// The paired app is one page. It picks one scene from the app's state (scene.ts)
// and draws it: words in the sky, one panel, and "Ask Plutos" under it.
import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import type { App, AppState, Task } from "../state/app";
import { going, onScreen } from "../state/task";
import { Corner, Place, Sky } from "./Hill";
import { IconClose, IconMore } from "./icons";
import { Note, Pill, Row, Words } from "./parts";
import { Ask, type Draft } from "./panels/Ask";
import { Earlier } from "./panels/Earlier";
import { End } from "./panels/End";
import { Job } from "./panels/Job";
import { Off } from "./panels/Off";
import { Phone } from "./panels/Phone";
import { Question } from "./panels/Question";
import { Rest } from "./panels/Rest";
import { canAsk, earlier, lastThing, questions, sceneOf, sky, word, type Pick } from "./scene";
import { Screen } from "./Screen";
import { useLook } from "./theme";
import { useBack, useNow } from "./useApp";

const NOTHING: Pick = { open: null, job: null, question: null };

export function Home({ app, state }: { app: App; state: AppState }) {
  const k = useLook();
  const [pick, setPick] = useState<Pick>(NOTHING);
  const [draft, setDraft] = useState<Draft>({ text: "", screen: true });
  const [seeing, setSeeing] = useState(false);
  const scene = sceneOf(state, pick);
  const now = useNow(scene.name === "question" ? 1000 : 10_000);
  const live = state.conn === "live";
  const can = canAsk(state);
  const running = onScreen(state);
  const stop = () => app.stopTask().catch(() => {});

  const see = (on: boolean) => {
    setSeeing(on);
    app.watch(on);
  };
  const open = (what: Pick["open"]) => setPick({ ...NOTHING, open: what });
  const putAway = (job: Task) => {
    setPick(NOTHING);
    app.putAway(job.id);
  };
  const answerFirst = () => setPick(NOTHING);

  // What Close, a tap on the hill and Android's back button do here.
  let shut: (() => void) | null = null;
  if (scene.name === "ask" || scene.name === "earlier" || scene.name === "phone") shut = () => setPick(NOTHING);
  else if (scene.name === "end") shut = () => putAway(scene.job);
  else if (scene.name === "job" && pick.job === scene.job.id) shut = () => setPick(NOTHING);
  const closes = scene.name !== "job" ? shut : null;
  useBack(seeing ? () => see(false) : shut);

  const corner = closes ? (
    <Corner label="Close" onPress={closes}>
      <IconClose color="#FFFFFF" />
    </Corner>
  ) : state.demo ? null : (
    <Corner label="This phone" onPress={() => open("phone")}>
      <IconMore color="#FFFFFF" />
    </Corner>
  );

  const way = !closes && state.demo && <Words label="Leave the demo" white onPress={() => app.leaveDemo()} style={s.leave} />;

  const asks = state.questions.length > 0 && <Row label={questions(state)} text={questions(state)} dot={k.coral} onPress={answerFirst} />;
  const others = (jobs: Task[]) =>
    jobs.length > 0 && // a line between them; the panel has the ones around
    jobs.map((t, i) => {
      const how = going(t) ? "Still working" : word(t);
      return <Row key={t.id} label={`${how}: ${t.text}`} text={t.text} note={how} line={i > 0} onPress={() => setPick({ ...NOTHING, job: t.id })} />;
    });

  let id: string = scene.name;
  let panel: React.ReactNode = null;
  switch (scene.name) {
    case "ask": {
      const taken = state.tasks.some((t) => t.mode !== "ask" && going(t));
      const send = () => {
        setPick(NOTHING);
        setDraft({ text: "", screen: true });
        app.sendTask(draft.text, draft.screen && !taken ? "do" : "ask").catch(() => {});
      };
      panel = <Ask draft={draft} onDraft={setDraft} onSend={send} live={live} taken={taken} row={asks} />;
      break;
    }
    case "earlier":
      panel = <Earlier days={earlier(state, now)} row={asks} />;
      break;
    case "phone":
      panel = <Phone state={state} now={now} onForget={() => app.forget()} row={asks} />;
      break;
    case "off":
      panel = <Off onTry={() => app.wake()} onForget={() => app.forget()} />;
      break;
    case "question": {
      const { q, other } = scene;
      id = `question ${q.id}`;
      panel = (
        <Question
          q={q}
          job={running}
          now={now}
          live={live}
          can={can}
          onAnswer={(yes) => app.answer(q.id, yes)}
          onPairAgain={() => app.forget()}
          onSee={() => see(true)}
          onStop={stop}
          onOther={other && (() => setPick({ ...NOTHING, question: other.id }))}
        />
      );
      break;
    }
    case "job":
      id = `job ${scene.job.id} ${scene.job.status}`;
      panel = <Job job={scene.job} live={live} can={can} onSee={() => see(true)} onStop={stop} rows={others(scene.others)} />;
      break;
    case "end": {
      const { job } = scene;
      id = `end ${job.id}`;
      const again = () => {
        setDraft({ text: job.text, screen: job.mode === "do" });
        open("ask");
      };
      panel = <End job={job} shot={state.shot} now={now} can={can} onSee={() => see(true)} onAgain={again} rows={others(scene.others)} />;
      break;
    }
    case "rest": {
      const last = lastThing(state, now);
      const seen = "url" in state.shot && state.shot.url !== undefined;
      const toEarlier = () => {
        open("earlier");
        app.loadEarlier().catch(() => {});
      };
      // Before the first connection there is nothing to show yet.
      if (live || seen || last) panel = <Rest shot={state.shot} now={now} last={last} onSee={() => see(true)} onEarlier={toEarlier} />;
      break;
    }
  }

  const asking = scene.name === "rest" || scene.name === "job" || scene.name === "end";
  const under = !asking ? null : !live ? <Note>Waiting for your computer</Note> : can ? <Pill onPress={() => open("ask")} /> : <Note>This phone can only look</Note>;
  const said = sky(scene, state);
  return (
    <View style={s.fill}>
      <View style={s.fill} importantForAccessibility={seeing ? "no-hide-descendants" : "auto"}>
        <Place
          id={id}
          dim={scene.name === "off"}
          more={scene.name === "question" && !!scene.other}
          onHill={closes ?? undefined}
          sky={<Sky name={state.computerName || "Your computer"} on={live && !state.demo} waiting={!live && state.conn !== "unreachable"} corner={corner} way={way} {...said} />}
          under={under}
        >
          {panel}
        </Place>
      </View>
      {seeing && (
        <Screen
          state={state}
          job={running ?? ("job" in scene ? scene.job : state.tasks.filter((t) => !t.away).at(-1))}
          now={now}
          onClose={() => {
            see(false);
            if (state.questions.length && scene.name !== "question") answerFirst();
          }}
          onTake={() => app.refreshScreen()}
          onStop={stop}
        />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  leave: { paddingHorizontal: 11 },
});
