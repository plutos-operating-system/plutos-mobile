/** Debug builds may talk to a relay on this machine over ws://; release builds never do. */
export const ALLOW_LOCAL_WS: boolean = __DEV__;

/**
 * Where "Report this answer" sends people: an email address as
 * "mailto:name@example.org", or a web form as "https://…". Nothing private is
 * put in it; the answer itself only if the person chooses (src/ui/report.ts).
 *
 * TODO(founder): the address or page. Until it is set, the button says
 * reporting isn't ready yet. Set it before the store release.
 */
export const REPORT_ANSWER_TO: string | null = null;
