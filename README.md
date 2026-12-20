# Plutos phone app

Control your computer from your phone. This is the phone app for
[Plutos OS](https://github.com/plutos-operating-system/plutos-os): pair it with your
computer once, then send the assistant a job, answer the questions it asks before
anything risky, see the computer's screen, and stop the job when you want to.

[![CI](https://github.com/plutos-operating-system/plutos-mobile/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/plutos-operating-system/plutos-mobile/actions/workflows/ci.yml)
[![License: Apache 2.0](https://img.shields.io/github/license/plutos-operating-system/plutos-mobile?color=0E1116)](LICENSE)

> [!NOTE]
> **Not in the App Store or Google Play yet.** The app is built and being tested.
> Until it is published, you can build it yourself (below). It also has a demo mode
> with a pretend computer, so every screen can be tried without Plutos.

## How it works

The phone never talks to your computer directly. Both ends connect to
[plutos-relay](https://github.com/plutos-operating-system/plutos-relay), which only
copies end-to-end encrypted bytes between them and stores nothing. On the computer the
other end is the link service, `pikko-linkd`, which lives in plutos-os
([`core/pikko-link/`](https://github.com/plutos-operating-system/plutos-os/tree/main/core/pikko-link)).

```
 phone app  <== encrypted ==>  plutos-relay  <== encrypted ==>  pikko-linkd  --> the assistant
```

The computer has to be on and unlocked. While it is locked, Plutos takes no jobs, answers
or Stop from a phone, and sends it no questions or pictures.

The design of the link, its protocol and its keys is in plutos-os:
[phone control](https://github.com/plutos-operating-system/plutos-os/blob/main/docs/design/2026-12-13-phone-control.md),
[link protocol](https://github.com/plutos-operating-system/plutos-os/blob/main/docs/design/2026-12-13-phone-control-link-protocol.md),
[pairing and keys](https://github.com/plutos-operating-system/plutos-os/blob/main/docs/design/2026-12-13-phone-control-pairing-and-keys.md).
The app's own design and plan are in [`docs/`](docs/).

## The app

A plain React Native app (no Expo), with `ios/` and `android/` committed. App name
"Plutos"; bundle id and application id `org.plutos.phone`; iOS 16+, Android 8.0+ (minSdk 26).

| Folder | What it holds |
| --- | --- |
| [`src/`](src/) | The app: screens (`ui/`), the encrypted link (`link/`, `noise/`), state, and the demo computer (`demo/`) |
| [`__tests__/`](__tests__/) | Unit and screen tests (Jest) |
| [`tests/interop/`](tests/interop/) | The app's link code against the real `pikko-linkd` and the real relay |
| [`e2e/`](e2e/) | Android emulator flows (Maestro): demo mode, and pairing with the real link |
| [`modules/qr-scanner/`](modules/qr-scanner/) | Android's QR reader: a camera output that reads codes on the phone with ZXing and sends nothing anywhere |
| [`android/`](android/), [`ios/`](ios/) | The native projects |
| [`docs/`](docs/) | The app's design and implementation plan |

`index.js` loads two polyfills first (`react-native-get-random-values` and
`react-native-url-polyfill/auto`), so crypto randomness and a full `URL` are available to
the link code.

## Build and test

You need Node 22.11 or newer. Then, from the repository root:

- `npm ci`: install
- `npm run typecheck`: `tsc --noEmit`, for the app and the interop tests
- `npm run lint`: `eslint .`
- `npm test`: Jest
- `npm start`: Metro
- `npm run android` / `npm run ios`: build and run on an emulator or simulator

**Android** needs JDK 17 (newer JDKs fail Gradle): `cd android && ./gradlew assembleDebug`.

**iOS** needs Xcode 26 (the camera's Nitro modules need Swift 6.2) and CocoaPods:
`cd ios && pod install`, then open `Plutos.xcworkspace` or run `npm run ios`.

### Against the real link (interop)

`npm run test:interop` starts the real `pikko-linkd`, the real `plutos-relay` and a
pretend assistant, and pairs, sends requests and receives questions through them. It builds
both with Cargo, so it needs Rust, and it needs a plutos-os checkout for the link:

```sh
git clone https://github.com/plutos-operating-system/plutos-os ../plutos-os
PLUTOS_OS_DIR=../plutos-os npm run test:interop
```

Instead of building them, you can point at binaries you already have with
`PIKKO_LINKD_BIN` (built with `--features test-hooks`) and `PLUTOS_RELAY_BIN`. The relay
is built from its `v0.1.0` tag (see [`tests/interop/rig.ts`](tests/interop/rig.ts)).

The Android emulator flows (`e2e/ci-flows.sh`, run inside an emulator with `adb` and
`maestro` on the path) use the same rig, so they need `PLUTOS_OS_DIR` too.

### Continuous integration

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on every push and pull request:
the checks above, the Android and iOS builds, the interop tests and the Android emulator
flows. The interop and emulator jobs build the link from plutos-os at a pinned commit
(`PLUTOS_OS_REF` in the workflow), so this repository's results only change when it
changes. Every night the interop tests also run against plutos-os `main`, so a change on
the computer side that breaks the phone is caught within a day. When a plutos-os release
changes the link, move `PLUTOS_OS_REF` to it in a pull request here.

## Release builds

The version people see is `version` in `package.json`; keep `MARKETING_VERSION` in the Xcode project the same (a test checks). The build number must grow with every upload and is given when building.

- **Android:** `./gradlew bundleRelease -PplutosBuild=42` (from `android/`). The upload key comes from four environment variables: `PLUTOS_UPLOAD_KEY_FILE`, `PLUTOS_UPLOAD_STORE_PASSWORD`, `PLUTOS_UPLOAD_KEY_ALIAS` and `PLUTOS_UPLOAD_KEY_PASSWORD`. Without them the build is unsigned. To try a release build on an emulator, use `./gradlew assembleRelease -PplutosTestSigning`, which signs it with the debug key.
- **iPhone:** pass `CURRENT_PROJECT_VERSION=42` to `xcodebuild`. Signing is not set up yet.
- **Notifications:** Android gets its push address from Firebase Cloud Messaging, used only to deliver notifications. The settings for Plutos's Firebase project, `google-services.json`, go in `android/app/` and are never committed (git ignores them). Without that file a build has no Firebase project: the app works, but gets no notifications. A build with the upload key stops instead. Firebase doesn't start until the person turns notifications on. The iPhone uses Apple's push service directly, with no Firebase: the module is `ios/Plutos/PushToken.swift` and the capabilities are in `ios/Plutos/Plutos.entitlements`. The keys for sending pushes are never in the app.
- **Permissions:** `scripts/android-permissions.py` lists what the Android package asks for and fails if a library adds or drops one. CI runs it on the release build's manifest; run it on the final package at each upload too (`python3 scripts/android-permissions.py app-release.apk`).
- **Icons and pictures:** `PLUTOS_OS_DIR=../plutos-os scripts/icons.sh` draws the app's icons, the iPhone's launch picture, the word on the first screen and Google Play's two pictures, all from plutos-os's `brand/` (needs `rsvg-convert`). Two more are kept by hand, in Android's own format: `launch_mark.xml` and `ic_notification.xml` in `android/app/src/main/res/drawable/`.

The store drafts are in `store/`. What is left before publishing is in `docs/2026-12-17-phone-store-release-plan.md`.

## Contributing

Pull requests are welcome. The rules are the same as in plutos-os (see its
[contributing guide](https://github.com/plutos-operating-system/plutos-os/blob/main/CONTRIBUTING.md)),
including no tool attribution in commits or files: `scripts/no-attribution.sh` checks it,
and runs on every pull request.

Security problems: please report them privately, as the plutos-os
[security policy](https://github.com/plutos-operating-system/plutos-os/blob/main/SECURITY.md) explains.

## License

[Apache-2.0](LICENSE), the same as Plutos OS.
