// The native set-up for notifications. A push carries key names, not words
// (plutos-os docs/design/2026-12-17-phone-notifications-design.md, section 2), so
// the keys, the channel and the words below must match what the push service sends.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "../..");
const text = (p: string) => readFileSync(join(root, p), "utf8");

const androidStrings = text("android/app/src/main/res/values/strings.xml");
const iosStrings = text("ios/Plutos/en.lproj/Localizable.strings");
const manifest = text("android/app/src/main/AndroidManifest.xml");
const pbxproj = text("ios/Plutos.xcodeproj/project.pbxproj");

function androidString(name: string): string | undefined {
  return androidStrings.match(new RegExp(`<string name="${name}">([^<]*)</string>`))?.[1];
}
function iosString(key: string): string | undefined {
  return iosStrings.match(new RegExp(`^"${key}" = "([^"]*)";$`, "m"))?.[1];
}
function metaData(name: string): string | undefined {
  return manifest.match(new RegExp(`android:name="${name.replace(/\./g, "\\.")}"\\s+android:(?:value|resource)="([^"]+)"`))?.[1];
}

describe("the words", () => {
  it.each([
    ["push_q_title", "PUSH_Q_TITLE", "Your computer has a question"],
    ["push_q_body", "PUSH_Q_BODY", "Open Plutos to answer."],
  ])("%s and %s say the same, plainly", (android, ios, words) => {
    expect(androidString(android)).toBe(words);
    expect(iosString(ios)).toBe(words);
  });

  it("name the channel plainly", () => {
    expect(androidString("channel_questions")).toBe("Questions");
    expect(androidString("channel_questions_description")).toMatch(/^When your computer asks/);
  });

  it("are in the iPhone's app", () => {
    expect(pbxproj).toMatch(/Localizable\.strings in Resources \*\/,/);
    expect(pbxproj).toContain("path = Plutos/en.lproj/Localizable.strings;");
  });
});

describe("Android", () => {
  it("shows a push that arrives while the app is closed on the Questions channel", () => {
    expect(metaData("com.google.firebase.messaging.default_notification_channel_id")).toBe("questions");
    expect(text("android/app/src/main/java/org/plutos/phone/Notifications.kt")).toContain('const val QUESTIONS = "questions"');
    expect(metaData("com.google.firebase.messaging.default_notification_icon")).toBe("@drawable/ic_notification");
  });

  it("doesn't contact Firebase until the app asks for an address", () => {
    expect(metaData("firebase_messaging_auto_init_enabled")).toBe("false");
    expect(metaData("delivery_metrics_exported_to_big_query_enabled")).toBe("false");
  });

  it("makes the channel before anything can arrive", () => {
    const app = text("android/app/src/main/java/org/plutos/phone/MainApplication.kt");
    expect(app).toContain("Notifications.createChannels(this)");
    expect(app).toContain("add(PushTokenPackage())");
  });
});

describe("iPhone", () => {
  const entitlements = text("ios/Plutos/Plutos.entitlements");

  it("can receive pushes, and they are time sensitive", () => {
    expect(entitlements).toMatch(/<key>aps-environment<\/key>\s*<string>development<\/string>/);
    expect(entitlements).toMatch(/<key>com\.apple\.developer\.usernotifications\.time-sensitive<\/key>\s*<true\/>/);
    expect(pbxproj.match(/CODE_SIGN_ENTITLEMENTS = Plutos\/Plutos\.entitlements;/g)).toHaveLength(2);
  });

  it("builds the token module", () => {
    for (const f of ["PushToken.swift", "PushToken.m"]) expect(pbxproj).toContain(`/* ${f} in Sources */,`);
  });

  it("doesn't wake up for silent pushes, which the design rejected", () =>
    expect(text("ios/Plutos/Info.plist")).not.toContain("UIBackgroundModes"));
});

describe("Firebase's settings", () => {
  const tracked = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" }).split("\n");

  it("are never committed for real: the only tracked file is the placeholder", () => {
    expect(tracked.filter((f) => /(^|\/)(google-services\.json|GoogleService-Info\.plist)$/.test(f))).toEqual([
      "android/app/src/debug/google-services.json",
    ]);
  });

  it("the placeholder is plainly not real, and the app knows it", () => {
    const json = JSON.parse(text("android/app/src/debug/google-services.json"));
    expect(json.project_info.project_id).toBe("plutos-placeholder-not-real");
    expect(json.project_info.project_number).toMatch(/^0+$/);
    expect(json.client).toHaveLength(1);
    expect(json.client[0].client_info.mobilesdk_app_id).toBe("1:000000000000:android:0000000000000000");
    expect(json.client[0].api_key).toEqual([{ current_key: "PLACEHOLDER-not-a-real-key" }]);
    expect(text("android/app/src/main/java/org/plutos/phone/PushTokenModule.kt")).toContain(
      'const val PLACEHOLDER_PROJECT = "plutos-placeholder-not-real"',
    );
  });

  it("the real file's place is ignored by git", () => {
    const ignored = execFileSync("git", ["check-ignore", "android/app/google-services.json", "ios/Plutos/GoogleService-Info.plist"], {
      cwd: root,
      encoding: "utf8",
    });
    expect(ignored.trim().split("\n")).toHaveLength(2);
  });
});
