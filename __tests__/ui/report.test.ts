import { Alert, Linking } from "react-native";
import { reportAnswer, reportLink } from "../../src/ui/report";

type Btn = { text?: string; onPress?: () => void };
const pressed = (title: string, text: string) => {
  const call = (Alert.alert as jest.Mock).mock.calls.find((c) => c[0] === title);
  const btn = (call?.[2] as Btn[] | undefined)?.find((b) => b.text === text);
  if (!btn) throw new Error(`no "${text}" in "${title}"`);
  btn.onPress?.();
};
const flush = () => new Promise<void>((r) => setImmediate(() => r()));

let open: jest.SpyInstance;
beforeEach(() => {
  // React Native's test set-up already mocks both; start each test with no calls.
  jest.clearAllMocks();
  jest.spyOn(Alert, "alert").mockImplementation(() => {});
  open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
});
afterEach(() => jest.restoreAllMocks());

describe("reportLink", () => {
  it("leaves the answer out of the email unless asked", () => {
    const url = reportLink("mailto:reports@example.org", "Your bills are in Documents.");
    expect(url.startsWith("mailto:reports@example.org?subject=")).toBe(true);
    expect(decodeURIComponent(url)).not.toContain("Your bills");
    expect(decodeURIComponent(url)).toContain("What was wrong with this answer?");
  });

  it("adds the answer when the person chooses to", () => {
    const url = reportLink("mailto:reports@example.org", "Your bills are in Documents.", true);
    expect(decodeURIComponent(url)).toContain("The answer:\nYour bills are in Documents.");
  });

  it("puts nothing else about the person or the phone in it", () => {
    const body = decodeURIComponent(reportLink("mailto:reports@example.org", "x").split("body=")[1]!);
    expect(body).toBe("What was wrong with this answer?\n\n\n");
  });

  it("shortens a very long answer, so the email still opens", () => {
    const url = reportLink("mailto:reports@example.org", "a".repeat(5000), true);
    expect(decodeURIComponent(url)).toContain(`${"a".repeat(1500)}…`);
    expect(decodeURIComponent(url)).not.toContain("a".repeat(1501));
  });

  it("opens a web form as it is, with nothing added", () => {
    expect(reportLink("https://example.org/report", "Your bills are in Documents.", true)).toBe("https://example.org/report");
  });
});

describe("reportAnswer", () => {
  it("until it is set up, says so and opens nothing", async () => {
    reportAnswer("Your bills are in Documents.", null);
    await flush();
    expect(Alert.alert).toHaveBeenCalledWith("Reporting isn't ready yet", expect.any(String));
    expect(open).not.toHaveBeenCalled();
  });

  it("by email, asks first whether to add the answer", async () => {
    reportAnswer("Your bills are in Documents.", "mailto:reports@example.org");
    expect(open).not.toHaveBeenCalled();
    pressed("Report this answer?", "Don't add it");
    await flush();
    expect(decodeURIComponent(open.mock.calls[0][0])).not.toContain("Your bills");
    pressed("Report this answer?", "Add the answer");
    await flush();
    expect(decodeURIComponent(open.mock.calls[1][0])).toContain("Your bills are in Documents.");
  });

  it("by email, Cancel opens nothing", async () => {
    reportAnswer("Your bills are in Documents.", "mailto:reports@example.org");
    pressed("Report this answer?", "Cancel");
    await flush();
    expect(open).not.toHaveBeenCalled();
  });

  it("with no email app, says where to write", async () => {
    open.mockRejectedValue(new Error("no app"));
    reportAnswer("Your bills are in Documents.", "mailto:reports@example.org");
    pressed("Report this answer?", "Don't add it");
    await flush();
    expect(Alert.alert).toHaveBeenLastCalledWith("No email app found", "Write to reports@example.org.");
  });

  it("opens a web form straight away, without the answer", async () => {
    reportAnswer("Your bills are in Documents.", "https://example.org/report");
    await flush();
    expect(open).toHaveBeenCalledWith("https://example.org/report");
  });

  it("refuses anything that isn't an email address or a secure page", async () => {
    reportAnswer("Your bills are in Documents.", "http://example.org/report");
    await flush();
    expect(open).not.toHaveBeenCalled();
    expect(Alert.alert).toHaveBeenCalledWith("Reporting isn't ready yet", expect.any(String));
  });
});
