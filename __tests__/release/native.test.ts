// What the stores check in the native projects, so a slip shows up here and not
// in a rejected upload, and that the parts outside the JavaScript have the app's
// look. (Store text lengths: store-text.test.ts.)
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";

const root = join(__dirname, "../..");
const text = (p: string) => readFileSync(join(root, p), "utf8");
const textIfThere = (p: string) => (existsSync(join(root, p)) ? text(p) : "");
/** Width, height and colour type (2 = no transparency, 6 = with) of a PNG. */
const png = (p: string) => {
  const b = readFileSync(join(root, p));
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), colour: b[25] };
};
const hex = (...rgb: number[]) => `#${rgb.map((v) => v.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
/** The pixels of a PNG of ours (colour type 2 or 6), to check what was really drawn. */
const picture = (p: string) => {
  const b = readFileSync(join(root, p));
  const { w, h, colour } = png(p);
  const n = colour === 6 ? 4 : 3;
  const packed: Buffer[] = [];
  for (let i = 8; i < b.length; i += b.readUInt32BE(i) + 12) {
    if (b.toString("latin1", i + 4, i + 8) === "IDAT") packed.push(b.subarray(i + 8, i + 8 + b.readUInt32BE(i)));
  }
  const raw = inflateSync(Buffer.concat(packed));
  const row = w * n;
  const px = new Uint8Array(row * h);
  for (let y = 0; y < h; y++) {
    // How this row was packed: as it is (0), or as what is left after taking away the
    // pixel before it (1), the one above (2), their middle (3) or the likeliest (4).
    const how = raw[y * (row + 1)];
    for (let x = 0; x < row; x++) {
      const i = y * row + x;
      const before = x < n ? 0 : px[i - n];
      const above = y === 0 ? 0 : px[i - row];
      let away = 0;
      if (how === 1) away = before;
      if (how === 2) away = above;
      if (how === 3) away = Math.floor((before + above) / 2);
      if (how === 4) {
        const corner = x < n || y === 0 ? 0 : px[i - row - n];
        const toBefore = Math.abs(above - corner);
        const toAbove = Math.abs(before - corner);
        const toCorner = Math.abs(before + above - 2 * corner);
        away = toBefore <= toAbove && toBefore <= toCorner ? before : toAbove <= toCorner ? above : corner;
      }
      px[i] = raw[y * (row + 1) + 1 + x] + away;
    }
  }
  return {
    w,
    h,
    /** The colour at a place, or "clear" where nothing is drawn. */
    at: (x: number, y: number) => {
      const i = (Math.floor(y) * w + Math.floor(x)) * n;
      return n === 4 && px[i + 3] === 0 ? "clear" : hex(px[i], px[i + 1], px[i + 2]);
    },
    /** Goes through every place where something is drawn. `solid` is 255 where nothing shines through. */
    each: (look: (x: number, y: number, colour: number, solid: number) => void) => {
      for (let i = 0; i < px.length; i += n) {
        const solid = n === 4 ? px[i + 3] : 255;
        if (solid > 0) look((i / n) % w, Math.floor(i / n / w), px[i] * 65536 + px[i + 1] * 256 + px[i + 2], solid);
      }
    },
  };
};
const version = JSON.parse(text("package.json")).version as string;
// Set by the release workflow (plan, C4): checks that only a store build needs.
const releasing = process.env.PLUTOS_RELEASE === "1";
const plist = text("ios/Plutos/Info.plist");
const gradle = text("android/app/build.gradle");
const manifest = text("android/app/src/main/AndroidManifest.xml");
const res = "android/app/src/main/res";
const styles = { "8 to 11": text(`${res}/values/styles.xml`), "12 and newer": text(`${res}/values-v31/styles.xml`) };
const iosPictures = "ios/Plutos/Images.xcassets";

// The blue brand (brand/ in plutos-os), and the top of the sky in assets/hill.
const BLUE = "#1F4FC4";
const SKY = { day: "#195CAA", night: "#021233" };
// The brown brand the app had first.
const BROWN = ["#8E3B22", "#F4E6D2", "#8CCBEA", "#16141A"];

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

  it("has Google Play's feature graphic at 1024 by 500 with no transparency", () =>
    expect(png("store/play-feature-1024x500.png")).toEqual({ w: 1024, h: 500, colour: 2 }));

  it("starts on the app's own launch screen, not the template's", () => {
    const launch = text("ios/Plutos/LaunchScreen.storyboard");
    expect(launch).toContain('image="LaunchMark"');
    expect(launch).not.toContain("React Native");
  });

  // What stands behind the app until its first picture is the same sky, or the
  // phone would show white, or the other colour, for a moment.
  it("starts on the sky on the iPhone, by day and at night", () => {
    type Named = { appearances?: { value: string }[]; color: { components: Record<string, string> } };
    const { colors } = JSON.parse(textIfThere(`${iosPictures}/LaunchSky.colorset/Contents.json`) || '{"colors":[]}') as { colors: Named[] };
    const of = (c?: Named) => c && hex(...["red", "green", "blue"].map((part) => Number(c.color.components[part])));
    expect({
      day: of(colors.find((c) => !c.appearances)),
      night: of(colors.find((c) => c.appearances?.some((a) => a.value === "dark"))),
    }).toEqual(SKY);
    expect(text("ios/Plutos/LaunchScreen.storyboard")).toContain('<color key="backgroundColor" name="LaunchSky"/>');
    const start = text("ios/Plutos/SceneDelegate.swift");
    expect(start).toContain('.backgroundColor = UIColor(named: "LaunchSky")');
    // The clock and the battery are white on it, from the launch screen on.
    expect(plist).toMatch(/<key>UIStatusBarStyle<\/key>\s*<string>UIStatusBarStyleLightContent<\/string>/);
    expect(start).toContain("RCTStatusBarAppearance.setStyle(.lightContent, animated: false)");
  });

  it("starts on the sky on Android, by day and at night", () => {
    const sky = (folder: string) => textIfThere(`${res}/${folder}/colors.xml`).match(/<color name="launch_sky">(#\w+)<\/color>/)?.[1];
    expect({ day: sky("values"), night: sky("values-night") }).toEqual(SKY);
    for (const s of Object.values(styles)) {
      expect(s).toContain('parent="Theme.AppCompat.DayNight.NoActionBar"');
      expect(s).toContain('<item name="android:windowBackground">@color/launch_sky</item>');
    }
    expect(styles["8 to 11"]).toContain('<item name="android:windowSplashscreenContent">@drawable/launch_screen</item>');
    expect(styles["12 and newer"]).toContain('<item name="android:windowSplashScreenBackground">@color/launch_sky</item>');
    expect(styles["12 and newer"]).toContain('<item name="android:windowSplashScreenAnimatedIcon">@drawable/launch_mark</item>');
    // The phone may go from day to night while the app is open.
    expect(text("android/app/src/main/java/org/plutos/phone/MainActivity.kt")).toContain("getColor(R.color.launch_sky)");
  });
});

describe("the blue brand", () => {
  // Places in the brand's p (brand/plutos-mark.svg), whose middle is at 53, 54: on
  // its stem, its shoulder and its bowl, and then in the heart that is cut out of
  // it, below the bowl, and where the brown brand had a moon.
  const on = [[28, 85], [28, 18], [83, 44]];
  const off = [[55, 48], [60, 88], [95, 12]];
  const mark = (f: string, unit: number) => {
    const { w, h, at } = picture(f);
    const look = ([x, y]: number[]) => at(w / 2 + (x - 53) * unit, h / 2 + (y - 54) * unit);
    return { on: on.map(look), off: off.map(look) };
  };
  const whiteOn = (ground: string) => ({ on: on.map(() => "#FFFFFF"), off: off.map(() => ground) });

  it("has no colour of the brown one left, in a native file, the icon script or a picture", () => {
    const files = execFileSync("git", ["ls-files", "android", "ios", "store", "scripts/icons.sh"], { cwd: root, encoding: "utf8" })
      .split("\n")
      .filter((f) => f && existsSync(join(root, f)));
    const brown = new Set(BROWN.map((c) => parseInt(c.slice(1), 16)));
    const left = files.flatMap((f) => {
      const found = new Set<string>();
      if (f.endsWith(".png")) {
        picture(f).each((_x, _y, colour, solid) => solid === 255 && brown.has(colour) && found.add(`#${colour.toString(16).toUpperCase()}`));
      } else {
        // As Android and scripts write a colour, and as a storyboard does.
        for (const m of text(f).matchAll(/#(?:[0-9a-f]{2})?([0-9a-f]{6})\b/gi)) found.add(`#${m[1].toUpperCase()}`);
        for (const m of text(f).matchAll(/red="([\d.]+)" green="([\d.]+)" blue="([\d.]+)"/g)) found.add(hex(...m.slice(1).map((v) => Math.round(Number(v) * 255))));
      }
      return BROWN.filter((c) => found.has(c)).map((c) => `${f}: ${c}`);
    });
    expect(left).toEqual([]);
  });

  it("draws both stores' icons as a white p on blue, with its heart cut out", () => {
    expect(mark(`${iosPictures}/AppIcon.appiconset/AppIcon.png`, 6.6)).toEqual(whiteOn(BLUE));
    expect(mark("store/play-icon-512.png", 3.3)).toEqual(whiteOn(BLUE));
  });

  it.each(["mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi"])("draws Android's icon as the p alone, well inside what every phone shows, at %s", (d) => {
    for (const layer of ["foreground", "monochrome"]) {
      const f = `${res}/mipmap-${d}/ic_launcher_${layer}.png`;
      const { w, each } = picture(f);
      expect(mark(f, (w / 108) * 0.5)).toEqual(whiteOn("clear"));
      // Of the icon's 108 units a phone may show only the middle 66, as a circle.
      let far = 0;
      each((x, y) => (far = Math.max(far, Math.hypot(x + 0.5 - w / 2, y + 0.5 - w / 2))));
      expect((far / w) * 108).toBeLessThan(30);
    }
  });

  it("is behind Android's icon and on its notifications, and the colours have honest names", () => {
    const colours = [...text(`${res}/values/colors.xml`).matchAll(/<color name="(\w+)">(#\w+)<\/color>/g)].map((m) => [m[1], m[2]]);
    expect(Object.fromEntries(colours)).toEqual({ plutos_blue: BLUE, launch_sky: SKY.day });
    for (const f of ["ic_launcher", "ic_launcher_round"]) {
      expect(text(`${res}/mipmap-anydpi/${f}.xml`)).toContain('<background android:drawable="@color/plutos_blue" />');
    }
    expect(manifest).toMatch(/default_notification_color"\s+android:resource="@color\/plutos_blue"/);
  });

  it.each(["ic_notification", "launch_mark"])("cuts the heart out of one white p in %s.xml", (f) => {
    const drawing = textIfThere(`${res}/drawable/${f}.xml`);
    expect([...drawing.matchAll(/android:fillColor="([^"]+)"/g)].map((m) => m[1])).toEqual(["#FFFFFFFF"]);
    expect(drawing).toContain('android:fillType="evenOdd"');
    // The outline is the brand's own, to the letter.
    expect(drawing).toContain("M26 10H54A34 34 0 1 1 38 74V88A10 10 0 0 1 18 88V18A8 8 0 0 1 26 10Z");
  });

  it.each([1, 2, 3])("has the launch mark in white at %ix", (n) => {
    const f = `${iosPictures}/LaunchMark.imageset/LaunchMark@${n}x.png`;
    expect(png(f)).toEqual({ w: 96 * n, h: 96 * n, colour: 6 });
    expect(mark(f, (80 / 88) * n)).toEqual(whiteOn("clear"));
  });

  it.each([
    ["word", 1],
    ["word@2x", 2],
    ["word@3x", 3],
  ])("has the whole word for the first screen in white, from the left edge (assets/%s.png)", (f, n) => {
    const { w, h, each } = picture(`assets/${f}.png`);
    expect([w, h]).toEqual([112 * n, 30 * n]);
    const edge = { left: w, right: 0 };
    let notWhite = 0;
    each((x, _y, colour, solid) => {
      if (colour !== 0xffffff) notWhite++;
      if (solid === 255) edge.left = Math.min(edge.left, x);
      if (solid > 0) edge.right = Math.max(edge.right, x);
    });
    expect({ notWhite, ...edge }).toEqual({ notWhite: 0, left: 0, right: w - 1 });
  });
});

describe("light and dark, upright and on its side", () => {
  it("follows the phone's light and dark setting on the iPhone", () => expect(plist).not.toContain("UIUserInterfaceStyle"));

  it("turns to both sides on the iPhone, and never upside down", () => {
    const list = plist.match(/<key>UISupportedInterfaceOrientations<\/key>\s*<array>([^]*?)<\/array>/)?.[1] ?? "";
    expect([...list.matchAll(/<string>(\w+)<\/string>/g)].map((m) => m[1]).sort()).toEqual([
      "UIInterfaceOrientationLandscapeLeft",
      "UIInterfaceOrientationLandscapeRight",
      "UIInterfaceOrientationPortrait",
    ]);
  });

  it("does both on Android, without starting the app again", () => {
    const itself = manifest.match(/android:configChanges="([^"]+)"/)?.[1].split("|");
    expect(itself).toEqual(expect.arrayContaining(["orientation", "screenSize", "uiMode"]));
    expect(manifest).not.toContain("screenOrientation");
  });
});

describe("fonts", () => {
  const inter = ["Inter-Bold.ttf", "Inter-Medium.ttf", "Inter-Regular.ttf", "Inter-SemiBold.ttf"];
  const unique = (found: Iterable<string>) => [...new Set(found)].sort();
  const named = (t: string) => unique(t.match(/[\w-]+\.(?:ttf|otf)\b/g) ?? []);

  it("are the four of Inter, and nothing else, on both phones", () => {
    for (const folder of ["assets/fonts", "android/app/src/main/assets/fonts"]) expect(unique(readdirSync(join(root, folder)))).toEqual(inter);
    expect(named(plist)).toEqual(inter);
    expect(named(text("ios/Plutos.xcodeproj/project.pbxproj"))).toEqual(inter);
    for (const phone of ["android", "ios"]) expect(named(text(`${phone}/link-assets-manifest.json`))).toEqual(inter);
  });

  it("come from the one font package the app has", () => {
    expect(Object.keys(JSON.parse(text("package.json")).devDependencies).filter((d) => d.startsWith("@fontsource"))).toEqual(["@fontsource-variable/inter"]);
    expect(text("package-lock.json").match(/node_modules\/@fontsource[\w-]*\/[\w-]+/g)).toEqual(["node_modules/@fontsource-variable/inter"]);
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
