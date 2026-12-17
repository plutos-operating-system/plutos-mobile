// "Report this answer": the person tells the Plutos team that an answer from
// the assistant was wrong or harmful. It opens their own email app, or a web
// form, outside the app. Nothing private goes in it: no name, phone details or
// pairing, and the answer's text only if the person chooses to add it.
import { Alert, Linking } from "react-native";
import { REPORT_ANSWER_TO } from "../config";

const SUBJECT = "Report: an answer in the Plutos app";
const ASK = "What was wrong with this answer?";
// Long email links don't open everywhere; this keeps them well inside the limit.
const MAX_ANSWER = 1500;

/** The link to open: an email with a subject and a question, or the form as it is. */
export function reportLink(to: string, answer: string, addAnswer = false): string {
  if (!to.startsWith("mailto:")) return to;
  let body = `${ASK}\n\n\n`;
  if (addAnswer) {
    const a = answer.length > MAX_ANSWER ? `${answer.slice(0, MAX_ANSWER)}…` : answer;
    body += `The answer:\n${a}\n`;
  }
  const join = to.includes("?") ? "&" : "?";
  return `${to}${join}subject=${encodeURIComponent(SUBJECT)}&body=${encodeURIComponent(body)}`;
}

function notReady() {
  Alert.alert("Reporting isn't ready yet", "This version of the app can't send reports. The version in the app stores will.");
}

/** Asks what to send, then opens the person's email app or the form. */
export function reportAnswer(answer: string, to: string | null = REPORT_ANSWER_TO) {
  if (to?.startsWith("https://")) {
    Linking.openURL(to).catch(() => Alert.alert("Couldn't open the page", `Go to ${to}`));
    return;
  }
  if (!to?.startsWith("mailto:")) {
    notReady();
    return;
  }
  const address = to.slice("mailto:".length).split("?")[0];
  const open = (addAnswer: boolean) =>
    Linking.openURL(reportLink(to, answer, addAnswer)).catch(() => Alert.alert("No email app found", `Write to ${address}.`));
  Alert.alert(
    "Report this answer?",
    "This opens an email to the Plutos team. Say what was wrong. The answer is only added if you choose.",
    [
      { text: "Cancel", style: "cancel" },
      { text: "Don't add it", onPress: () => open(false) },
      { text: "Add the answer", onPress: () => open(true) },
    ],
  );
}
