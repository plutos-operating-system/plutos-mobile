/** Debug builds may talk to a relay on this machine over ws://; release builds never do. */
export const ALLOW_LOCAL_WS: boolean = __DEV__;

/**
 * Where "Report this answer" sends people: an email address as
 * "mailto:name@example.org", or a web form as "https://…". Nothing private is
 * put in it; the answer itself only if the person chooses (src/ui/report.ts).
 * The founder's address for reports (17 December 2026); for reports only, not
 * the app's general contact. If it is ever null, the button says reporting
 * isn't ready and a release build stops (__tests__/release/native.test.ts).
 */
export const REPORT_ANSWER_TO: string | null = "mailto:admin@24-bytes.com";
