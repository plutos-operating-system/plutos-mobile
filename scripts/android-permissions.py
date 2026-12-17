#!/usr/bin/env python3
"""The Android package's permissions, against the list the app expects.

The store plan's check C7: a library update can quietly add a permission, and
each one shows on Google Play's listing. Give it a built package (read with
aapt2, from the Android SDK's build tools) or a merged AndroidManifest.xml:

    scripts/android-permissions.py android/app/build/outputs/apk/release/app-release-unsigned.apk
    scripts/android-permissions.py path/to/merged_manifests/release/.../AndroidManifest.xml

CI checks the release build's merged manifest. Exits 1, with the difference, if
the package asks for one more or one fewer than EXPECTED.
"""
import glob
import os
import re
import subprocess
import sys
import xml.etree.ElementTree as ET

# Every permission the package may ask for, and who asks.
EXPECTED = {
    "android.permission.INTERNET": "the app: the relay",
    "android.permission.CAMERA": "the app: scanning the pairing code",
    "android.permission.POST_NOTIFICATIONS": "the app and Firebase Messaging: showing notifications (Android 13+)",
    "android.permission.ACCESS_NETWORK_STATE": "Firebase Messaging; also the ML Kit code scanner, while the app has it",
    "android.permission.WAKE_LOCK": "Firebase Messaging: handling a push while the phone sleeps",
    "com.google.android.c2dm.permission.RECEIVE": "Firebase Messaging: receiving pushes",
    "android.permission.USE_BIOMETRIC": "androidx.biometric: the approval prompt",
    "android.permission.USE_FINGERPRINT": "androidx.biometric: the approval prompt on older Androids",
    "org.plutos.phone.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION": "androidx.core: the app's own, no other app can hold it",
}

ANDROID = "{http://schemas.android.com/apk/res/android}"


def from_manifest(path):
    root = ET.parse(path).getroot()
    tags = ("uses-permission", "uses-permission-sdk-23")
    return {e.get(ANDROID + "name") for e in root if e.tag in tags}


def aapt2():
    home = os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT") or ""
    found = sorted(glob.glob(os.path.join(home, "build-tools", "*", "aapt2")))
    if not found:
        sys.exit("android-permissions: no aapt2; set ANDROID_HOME to the Android SDK")
    return found[-1]


def from_apk(path):
    out = subprocess.run([aapt2(), "dump", "permissions", path], check=True, capture_output=True, text=True).stdout
    return set(re.findall(r"^uses-permission(?:-sdk-23)?: name='([^']+)'", out, re.M))


def main():
    if len(sys.argv) != 2 or not os.path.isfile(sys.argv[1]):
        sys.exit("usage: android-permissions.py PACKAGE.apk | AndroidManifest.xml")
    path = sys.argv[1]
    found = from_apk(path) if path.endswith(".apk") else from_manifest(path)
    extra = sorted(found - EXPECTED.keys())
    missing = sorted(EXPECTED.keys() - found)
    for p in sorted(found):
        print(f"  {p}")
    for p in extra:
        print(f"android-permissions: not expected: {p}")
    for p in missing:
        print(f"android-permissions: expected but not asked for: {p}")
    if extra or missing:
        print("If this is right, change EXPECTED in scripts/android-permissions.py, and Google Play's data safety form.")
        sys.exit(1)
    print(f"android-permissions: ok ({len(found)} permissions, {path})")


if __name__ == "__main__":
    main()
