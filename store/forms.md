# Answers for the stores' forms

**Draft, 17 December 2026; data safety updated the same day, after the Android QR reader moved from ML Kit to ZXing, and again for notifications (founder's decision: Firebase Messaging on Android, only to deliver notifications).** Each answer is taken from what the code does today, with the place that shows it. Paths are in this repository; `relay:` means the `plutos-relay` repository at v0.1.0. Check again if a library or the relay changes. The founder fills in and confirms the real forms.

## What leaves the phone

| What | Where to | Evidence |
|---|---|---|
| Jobs, answers, picture requests | The person's own computer, encrypted end to end | `src/link/protocol.ts:8`, `src/link/channel.ts` |
| The phone's name and public keys | The person's own computer, at pairing, encrypted | `src/link/pairing.ts:85` |
| The connection itself: internet address, random room number, sizes and times | The relay. Not logged, not stored | `src/link/room.ts:58`; `relay:src/lib.rs:2`; `relay:deploy/Caddyfile:1` |
| A report about an answer, only if the person taps "Report this answer" and then sends it | Opens the person's own email app (or a web page) addressed to the Plutos team; the app itself sends nothing. The text has no name, phone details or pairing in it, and the answer only if the person chooses "Add the answer" | `src/ui/report.ts:14`, `src/ui/report.ts:41`; the address is `src/config.ts:12` (the founder's, for reports only) |

Nothing else opens a connection today: the app's only network call is the one in `src/link/room.ts:58`. There are no analytics, ads or crash reports among the dependencies (`package.json`).

**With notifications** (**Depends on the notifications work landing** (PR #2 `push-a1` and the steps after it). Until it does, nothing in this repository asks for a notification address, and the "today" answers hold.)

| What | Where to | Why |
|---|---|---|
| The phone's notification address (the push token): Apple's on iPhone, Firebase Cloud Messaging's on Android | The person's own computer, inside the encrypted link; the computer hands it to Plutos's push service with each push; Apple or Google deliver it | Only to deliver notifications |
| On Android, the first time the app asks for a token, Firebase Installations sends Google: the Firebase installation ID, the app's Firebase app id and API key, the package name and the signing certificate's SHA-1. Its `X-Firebase-Client` header also carries the device name, model and brand, and which store installed the app (found by the A1 review) | Google (Firebase) | Only to deliver notifications |
| The notification itself | Apple or Google, then the phone | It carries no words of its own, only which of the app's own texts to show: "Your computer has a question" / "Open Plutos to answer." No task, answer or name |

None of it is linked to a name or account (the app has none), used for tracking or ads, or shared with anyone beyond Apple or Google delivering the notification. The person turns notifications on after pairing; without them the app works as today.

**The QR code is read on the phone.** On Android the app's own reader (`modules/qr-scanner`) looks at camera frames with ZXing (`com.google.zxing:core` 3.5.4, `modules/qr-scanner/android/build.gradle:133`), a plain Java library with no dependencies and no network code. It hands only the code's text to the app (`HybridQrOutput.kt:91`, used at `src/ui/Scanner.tsx:23`). On the iPhone the camera's own object output reads it; the Android reader isn't linked there (`modules/qr-scanner/react-native.config.js:5`). Frames are not kept or sent.

**Kept that way by CI.** The `android` job fails if any library from ML Kit, Firebase, Play services, Play Core or Google's data transport is in the release app unless it is named in `scripts/google-libraries-allowed.txt` (`.github/workflows/ci.yml:72`); `__tests__/release/native.test.ts` ("Google libraries") checks the build files against the same list. The list names Firebase Messaging and exactly the libraries it brings (firebase-bom 35.3.0, firebase-messaging 26.0.3: Firebase installations, common, components and encoders, Play services cloud messaging, base, basement, tasks and stats, and Google's data transport), and nothing for ML Kit, vision or barcode scanning, Firebase Analytics or Crashlytics. Checked on 17 December in a local build of this branch, before notifications: the release libraries contained none of these groups. The Google libraries left are build helpers and CameraX's own (Guava, Dagger, Auto Value annotations, jsr305, Error Prone annotations) plus `installreferrer` from `react-native-device-info`, which talks only to the Play Store app on the phone, is never called by Plutos, and has its permission removed (`android/app/src/main/AndroidManifest.xml:7`).

## What stays on the phone

| What | Evidence |
|---|---|
| The pairing record, in the Keychain or Keystore, this device only | `src/link/keystore.ts:56` |
| The approval key, in security hardware, used only after the person's check | `ios/Plutos/ApprovalKey.swift:101`, `android/app/src/main/java/org/plutos/phone/ApprovalKeyModule.kt:173` |
| Tasks, questions and pictures: in memory only | `src/state/app.ts:80` |
| No Android backup | `android/app/src/main/AndroidManifest.xml:11` |

## Apple: App Privacy

**Suggested answer, with notifications: Data Collected → Identifiers → Device ID.** **Depends on the notifications work landing** (PR #2 `push-a1` and the steps after it). Until it does, nothing in this repository asks for a notification address, and the "today" answers hold.
- Device ID: the push token, used for **App Functionality** only (to deliver notifications). **Not linked to the user's identity** (no account or name exists). **Not used for tracking.**
- Nothing else is collected; the reasons are below.

**Today, before notifications: Data Not Collected.**
- Apple counts data as collected when it is sent off the phone "in a way that allows you and/or your third-party partners to access it for a period longer than what is necessary to service the transmitted request in real time" ([definition](https://developer.apple.com/app-store/app-privacy-details/)).
- Messages can't be read by the relay. The connection details are used only while connected, and not kept.
- Nothing else in the iPhone app sends data anywhere: the QR code is read by the camera's own object output (`src/ui/Scanner.tsx:29`). With notifications, the push token goes to Apple's push service as above.
- "Report this answer" opens the person's own email app; the app itself transmits nothing (`src/ui/report.ts:41`). Apple's definition of collecting is the app "transmitting data off the device in a way that allows you and/or your third-party partners to access it" ([source](https://developer.apple.com/app-store/app-privacy-details/)); here the person's own email app sends it, if they choose to. OPEN for the founder: whether reports received by email still count as collected. If they do, they may fall under Apple's "optional to disclose" rule for "optional feedback forms or customer service requests", but only when all of its criteria hold, including that the data is entered in the app's own interface and the person's name or account is shown in the form. A report written in the email app may not meet those, and a web form address (`src/config.ts:12`) would need checking the same way.
- Tracking: **No** (`ios/Plutos/PrivacyInfo.xcprivacy:42`).
- OPEN: this is true only if the real relay runs as its code says, with no logs at the hosting company's own proxy or firewall. Check when it is set up.

## Google: Data safety

Needed from closed testing on; apps only in internal testing don't fill it in ([source](https://support.google.com/googleplay/android-developer/answer/10787469?hl=en)).

**Suggested answer, with notifications: collected, not shared.** **Depends on the notifications work landing** (PR #2 `push-a1` and the steps after it). Until it does, nothing in this repository asks for a notification address, and the "today" answers hold.

| Question | Answer |
|---|---|
| Does the app collect or share any of the required data types? | **Yes**: Device or other IDs |
| Which | The Firebase Cloud Messaging token and Firebase's installation ID, which Google lists under this type by name ("Firebase installation ID", [source](https://support.google.com/googleplay/android-developer/answer/10787469?hl=en)). Firebase Installations also sends the device's name, model and brand and the installer with that request. Google's list of data types has no "device model" or "device info" type: the closest are Device or other IDs and Diagnostics ("any technical diagnostics"). Suggested: declare them under Device or other IDs, with the same purpose. OPEN for the founder: confirm against Firebase's own published data safety information on the day, which Google tells developers to use |
| Collected or shared | **Collected.** Not shared: Google delivering the notification is a service provider acting for the app, which Google's form doesn't count as sharing |
| Processed ephemerally? | No: Firebase keeps the installation ID while the app is installed |
| Required or optional | **Optional**: asked only after pairing, when the person turns notifications on |
| Purpose | **App functionality** only (delivering notifications). Not analytics, advertising, personalisation or fraud prevention. Not linked to the person's identity (there is no account), not used for tracking |
| Encrypted in transit | **Yes** |
| Can people ask for it to be deleted? | OPEN: uninstalling the app deletes Firebase's installation ID on the phone; the founder confirms how Firebase deletes it on Google's side, and whether removing the phone on the computer drops the token |
| Other types | None; the rows below still hold |

OPEN: Firebase Messaging also sends Google its own delivery data through Google's data transport. The app turns off message statistics and BigQuery export (PR #2's manifest). The founder reads Google's own Firebase data disclosure on the day and matches the form to it.

**Today, before notifications: no data collected, no data shared.**

| Question | Answer | Evidence |
|---|---|---|
| Does the app collect or share any of the required data types? | **No** | The only connection is to the relay (`src/link/room.ts:58`), carrying messages encrypted end to end (`src/link/channel.ts`). Google's form leaves out data sent this way: messages that only the sender and receiver can read, with no one in between able to ([source](https://support.google.com/googleplay/android-developer/answer/10787469?hl=en)) |
| The QR scanner | Reads the code on the phone, sends nothing | ZXing, `modules/qr-scanner/android/build.gradle:133`; no ML Kit, vision or barcode library in the release app (`.github/workflows/ci.yml:72`, `scripts/google-libraries-allowed.txt`) |
| Device or other IDs | None today (with notifications: see above) | No library that reads an advertising or app-set ID: `react-native-device-info`'s optional Google parts are off (`__tests__/release/native.test.ts`, "device-info library"). The phone's name goes only to the person's own computer, encrypted (`src/link/pairing.ts:85`) |
| Crash reports, diagnostics | None | No crash or analytics library in `package.json`; plan item C12 |
| "Report this answer" | Not collection by the app | It opens the person's own email app (or a web page) with an empty report; the person writes and sends it, or not (`src/ui/report.ts:14`, `src/ui/report.ts:41`) |
| Is data encrypted in transit? | Not asked when nothing is collected. The link is encrypted end to end anyway | `src/noise/noise.ts` |
| Can people ask for data to be deleted? | Not asked when nothing is collected. Forgetting the computer erases the phone's keys | `src/link/keystore.ts` |

OPEN: if the address in `src/config.ts:12` is a web form, the founder answers for what that form's site records.

Either way: a privacy policy link is required.

## Google: app access

Say that parts of the app are restricted, because the real use needs a paired computer. Paste `android/app-access.txt`.

## Google: other declarations

| Question | Answer | Evidence |
|---|---|---|
| Ads | No | `package.json` |
| Advertising ID | No. The built package doesn't ask for it | as above |
| Sensitive permissions | None. The app's own list is internet and camera (`android/app/src/main/AndroidManifest.xml:4`), plus notifications once PR #2 lands; the key storage library adds fingerprint, and CameraX's video part (through `androidx.media3`) adds network state, a normal permission that reads whether the phone is online and sends nothing. Checked in a release manifest built on 17 December | `android/app/src/main/AndroidManifest.xml:4` |
| Account creation and deletion | No accounts | there is no sign-in screen: `src/ui/Root.tsx` |
| Target audience | OPEN. Suggested: 18 and over, which avoids the children's rules. The app suits younger people too, so this is the founder's choice | |
| News, health, finance, government | None | |
| AI-generated content | Every final answer from the assistant has "Report this answer" next to it, in the app (plan, D6). Where reports go is OPEN until the founder gives an address | `src/ui/Tasks.tsx:77`, `src/config.ts:12` |

## Age rating, both stores

Suggested answers: no violence, sexual content, gambling, drugs or medical content in the app itself, and no purchases.

OPEN, to answer with care: the app shows an assistant's words and pictures of the person's own screen, which can contain anything that person has on it. If a form asks about an assistant or chatbot, or unrestricted web access, the first is **yes** and the second is **no**: the phone has no browser.

## Apple: encryption

The app uses standard encryption that is not only the phone's own (`package.json`: `@noble/ciphers`, `@noble/curves`, `@noble/hashes`; `src/noise/noise.ts`).

OPEN: the legal answer is the founder's. See the plan, section 4. `Info.plist` deliberately has no answer in it, so App Store Connect asks each time.

## Listing fields that aren't text

| Field | Suggested |
|---|---|
| Category | Utilities (Apple), Tools (Google). Second choice: Productivity |
| Price | Free |
| Support address | OPEN: a page with a way to reach a person |
| Website | https://plutos-operating-system.github.io |
| Copyright | OPEN |
| Devices | Phones only for the first release. Apple: the app is iPhone only (`TARGETED_DEVICE_FAMILY` in `ios/Plutos.xcodeproj/project.pbxproj`), so no iPad screenshots; it still runs on an iPad in a phone-sized window. Google: upload phone screenshots only and leave the 7-inch and 10-inch tablet sections empty; the app still installs and runs on tablets, at phone layout, because the manifest lists no screen sizes | `__tests__/release/native.test.ts` ("phones only") |
| Feature graphic (Google, 1024 × 500) | `play-feature-1024x500.png`: the logo in white on the app's sky, with the tree on its hill |
