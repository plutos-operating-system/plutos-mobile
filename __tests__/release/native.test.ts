// What the stores check in the native projects, so a slip shows up here and not
// in a rejected upload. (Store text lengths: store-text.test.ts.)
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "../..");
const text = (p: string) => readFileSync(join(root, p), "utf8");
/** Width, height and colour type (2 = no transparency, 6 = with) of a PNG. */
const png = (p: string) => {
  const b = readFileSync(join(root, p));
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), colour: b[25] };
};
const version = JSON.parse(text("package.json")).version as string;
// Set by the release workflow (plan, C4): checks that only a store build needs.
const releasing = process.env.PLUTOS_RELEASE === "1";
const plist = text("ios/Plutos/Info.plist");
const gradle = text("android/app/build.gradle");
const manifest = text("android/app/src/main/AndroidManifest.xml");

describe("version", () => {
  it("is three plain numbers, which is all both stores take", () => expect(version).toMatch(/^\d+\.\d+\.\d+$/));

  it("is the same on the iPhone as in package.json", () => {
    const found = [...text("ios/Plutos.xcodeproj/project.pbxproj").matchAll(/MARKETING_VERSION = ([^;]+);/g)].map((m) => m[1]);
    expect(found).toEqual([version, version]);
  });

  it("is read from package.json on Android", () => expect(gradle).toContain("versionName plutosVersion"));
});

describe("signing", () => {
  it("never signs a release with the public debug key unless asked to", () => {
    const release = gradle.slice(gradle.indexOf("        release {"));
    expect(release).toMatch(/signingConfig hasUploadKey \? signingConfigs\.upload : \(project\.hasProperty\("plutosTestSigning"\) \? signingConfigs\.debug : null\)/);
  });
});

describe("icons and launch screen", () => {
  it("has the iPhone icon at 1024 with no transparency", () =>
    expect(png("ios/Plutos/Images.xcassets/AppIcon.appiconset/AppIcon.png")).toEqual({ w: 1024, h: 1024, colour: 2 }));

  it("has Google Play's icon at 512 with an alpha channel", () => expect(png("store/play-icon-512.png")).toEqual({ w: 512, h: 512, colour: 6 }));

  it.each([
    ["mdpi", 108],
    ["hdpi", 162],
    ["xhdpi", 216],
    ["xxhdpi", 324],
    ["xxxhdpi", 432],
  ])("has the adaptive icon's layers at %s", (d, size) => {
    for (const layer of ["foreground", "monochrome"]) {
      expect(png(`android/app/src/main/res/mipmap-${d}/ic_launcher_${layer}.png`)).toEqual({ w: size, h: size, colour: 6 });
    }
  });

  it("starts on the app's own launch screen, not the template's", () => {
    const launch = text("ios/Plutos/LaunchScreen.storyboard");
    expect(launch).toContain('image="LaunchMark"');
    expect(launch).not.toContain("React Native");
  });
});

describe("permissions", () => {
  it("says in plain words why it asks, on the iPhone", () => {
    for (const key of ["NSCameraUsageDescription", "NSFaceIDUsageDescription"]) {
      expect(plist).toMatch(new RegExp(`<key>${key}</key>\\s*<string>Plutos uses [^<]{20,}</string>`));
    }
  });

  it("asks for the network, the camera and notifications only, on Android", () => {
    const asked = [...manifest.matchAll(/uses-permission android:name="android\.permission\.(\w+)"/g)].map((m) => m[1]);
    expect(asked).toEqual(["INTERNET", "CAMERA", "POST_NOTIFICATIONS"]);
  });

  it("drops the install-referrer permission a library brings", () =>
    expect(manifest).toMatch(/BIND_GET_INSTALL_REFERRER_SERVICE" tools:node="remove"/));

  it("keeps the pairing out of Android backups", () => expect(manifest).toContain('android:allowBackup="false"'));
});

describe("Google libraries: Firebase Messaging only, for notifications", () => {
  // The Android QR reader used to be ML Kit, which sends Google device details
  // and identifiers. Now it is ZXing, on the phone (modules/qr-scanner). The one
  // Google service allowed is Firebase Messaging, to deliver notifications
  // (founder, 17 December 2026), with exactly the libraries it brings. CI checks
  // the release app's full list against the same file.
  const allowed = new Set(
    text("scripts/google-libraries-allowed.txt")
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#")),
  );
  const google = /com\.google\.(?:mlkit|firebase|android\.gms|android\.play|android\.datatransport):[A-Za-z0-9._-]+/g;
  const builds = ["android/build.gradle", "android/app/build.gradle", "modules/qr-scanner/android/build.gradle"];

  it("names only allowed Google libraries in any Android build file", () => {
    for (const f of builds) {
      const named = [...text(f).matchAll(google)].map((m) => m[0]);
      expect(named.filter((n) => !allowed.has(n))).toEqual([]);
    }
  });

  it("allows Firebase Messaging and never ML Kit, Play services vision, analytics, Crashlytics or Play Core", () => {
    expect(allowed.has("com.google.firebase:firebase-messaging")).toBe(true);
    const refused = /mlkit|vision|barcode|code-scanner|analytics|measurement(?!-connector)|crashlytics|com\.google\.android\.play:/;
    expect([...allowed].filter((a) => refused.test(a))).toEqual([]);
    // Named libraries, never a whole group.
    expect([...allowed].every((a) => /^[\w.]+:[\w.-]+$/.test(a))).toBe(true);
  });

  it("reads QR codes with ZXing on Android", () => {
    const deps = JSON.parse(text("package.json")).dependencies as Record<string, string>;
    expect(deps["plutos-qr-scanner"]).toBe("file:modules/qr-scanner");
    expect(Object.keys(deps).filter((d) => /barcode|mlkit|analytics|sentry|crashlytics/i.test(d))).toEqual([]);
    expect(text("modules/qr-scanner/android/build.gradle")).toContain('implementation "com.google.zxing:core:');
  });

  it("leaves the device-info library's optional Google parts off", () => {
    // react-native-device-info adds Firebase or Play services only when one of these is set.
    for (const key of ["firebaseBomVersion", "firebaseIidVersion", "googlePlayServicesIidVersion", "playServicesAppSetVersion"]) {
      expect(text("android/build.gradle")).not.toContain(key);
    }
  });
});

describe("phones only, for the first release", () => {
  it("is an iPhone app, not an iPad one", () => {
    const families = [...text("ios/Plutos.xcodeproj/project.pbxproj").matchAll(/TARGETED_DEVICE_FAMILY = ([^;]+);/g)].map((m) => m[1]);
    expect(families).toEqual(["1", "1"]);
    expect(plist).not.toContain("~ipad");
  });

  it("neither claims nor shuts out tablets on Android", () => {
    // No screen-size lists: the app still installs and runs on a tablet, at phone layout.
    expect(manifest).not.toMatch(/supports-screens|compatible-screens/);
  });

  it("doesn't mention tablets or iPads in either store's text", () => {
    const store = ["ios/description.txt", "ios/promotional-text.txt", "ios/keywords.txt", "ios/subtitle.txt", "android/full-description.txt", "android/short-description.txt", "android/title.txt"];
    for (const f of store) expect(text(`store/${f}`)).not.toMatch(/tablet|ipad/i);
  });
});

describe("before a store build", () => {
  // Skipped in everyday CI; the release workflow runs these tests with
  // PLUTOS_RELEASE=1 and must stop while they fail.
  (releasing ? it : it.skip)("knows where \"Report this answer\" goes", () => {
    const { REPORT_ANSWER_TO } = require("../../src/config") as typeof import("../../src/config");
    expect(REPORT_ANSWER_TO).toMatch(/^(mailto:[^@\s]+@[^@\s]+|https:\/\/\S+)$/);
  });
});

describe("the camera parts agree", () => {
  it("builds the QR reader against the same CameraX as the camera library", () => {
    const camera = text("node_modules/react-native-vision-camera/android/build.gradle").match(/camerax_version = "([^"]+)"/)?.[1];
    const reader = text("modules/qr-scanner/android/build.gradle").match(/androidx\.camera:camera-core:([^"]+)"/)?.[1];
    expect(camera).toBeDefined();
    expect(reader).toBe(camera);
  });
});
