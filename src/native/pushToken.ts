// Notifications: the phone's push address (the "token") and the permission to
// show notifications. The address goes to the computer inside the encrypted
// link; the computer hands it to Plutos's push service with each push. Every
// push says only "Your computer has a question" (the words live in the app's
// string files), so the address is the only thing this module produces.
//
// iPhone: Apple's own push service (APNs); the native side is
// ios/Plutos/PushToken.swift. Android: Firebase Cloud Messaging; the native
// side is android/.../PushTokenModule.kt. Nothing here keeps the address:
// Apple says to ask for it at every launch, and so does Google.
import { NativeModules, Platform } from "react-native";

/** Which push service the address belongs to, as the link protocol names it. */
export type PushPlatform = "apns" | "fcm";

/**
 * Whether the phone lets the app show notifications. "undetermined": the
 * person hasn't been asked yet. On Android, turning off the Questions channel
 * counts as "denied".
 */
export type NotifyPermission = "granted" | "denied" | "undetermined";

/**
 * Why there is no address. "unsupported": this phone can't get one (an
 * Android phone without Google Play services, or a build without a Firebase
 * project). "unavailable": it failed this time; try again later.
 */
export type PushError = "unsupported" | "unavailable";

export type TokenResult = { ok: true; platform: PushPlatform; token: string } | { ok: false; error: PushError };

export interface PushToken {
  /** The current permission. Never shows a prompt. */
  permission(): Promise<NotifyPermission>;
  /** Shows the system's prompt if the person hasn't answered it yet, then the permission. */
  request(): Promise<NotifyPermission>;
  /** A fresh push address, asked for every time; never cached. */
  token(): Promise<TokenResult>;
  /** Forgets the address (after this phone is removed). Never fails. */
  remove(): Promise<void>;
  /** Clears the app's notifications that are showing. Never fails. */
  clearShown(): Promise<void>;
}

interface NativePushToken {
  permission(): Promise<string>;
  request(): Promise<string>;
  token(): Promise<string>;
  remove(): Promise<null | void>;
  clearShown(): Promise<null | void>;
}

const PERMISSIONS: readonly NotifyPermission[] = ["granted", "denied", "undetermined"];

// The native modules reject with exactly these codes.
const CODES: Record<string, PushError> = {
  E_UNSUPPORTED: "unsupported",
  E_OTHER: "unavailable",
};

/**
 * The longest address accepted. APNs addresses are 64 hex digits today and
 * FCM's about 160 characters; both are documented only as opaque strings.
 * The push service refuses requests over 1 KB, so stay well under.
 */
export const MAX_TOKEN = 512;

function native(): NativePushToken | undefined {
  return (NativeModules as { PushToken?: NativePushToken }).PushToken;
}

function platform(): PushPlatform | undefined {
  if (Platform.OS === "ios") return "apns";
  if (Platform.OS === "android") return "fcm";
  return undefined;
}

function permissionOf(v: unknown): NotifyPermission {
  return PERMISSIONS.includes(v as NotifyPermission) ? (v as NotifyPermission) : "denied";
}

function errorOf(e: unknown): PushError {
  const code = (e as { code?: unknown } | null)?.code;
  return (typeof code === "string" && CODES[code]) || "unavailable";
}

/** Printable ASCII with no spaces, as both services' addresses are. */
function isToken(v: unknown): v is string {
  return typeof v === "string" && v.length > 0 && v.length <= MAX_TOKEN && /^[\x21-\x7e]+$/.test(v);
}

export const pushToken: PushToken = {
  async permission() {
    const m = native();
    if (!m) return "denied";
    try {
      return permissionOf(await m.permission());
    } catch {
      return "denied";
    }
  },
  async request() {
    const m = native();
    if (!m) return "denied";
    try {
      return permissionOf(await m.request());
    } catch {
      return "denied";
    }
  },
  async token() {
    const m = native();
    const p = platform();
    if (!m || !p) return { ok: false, error: "unsupported" };
    try {
      const token = await m.token();
      // Never put the address itself in an error or a log.
      return isToken(token) ? { ok: true, platform: p, token } : { ok: false, error: "unavailable" };
    } catch (e) {
      return { ok: false, error: errorOf(e) };
    }
  },
  async remove() {
    try {
      await native()?.remove();
    } catch {
      // The computer forgets the address anyway; nothing more to do here.
    }
  },
  async clearShown() {
    try {
      await native()?.clearShown();
    } catch {
      // Nothing showing, or nothing the app may clear.
    }
  },
};
