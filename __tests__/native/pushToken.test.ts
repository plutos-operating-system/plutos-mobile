import { NativeModules, Platform } from "react-native";
import { MAX_TOKEN, pushToken } from "../../src/native/pushToken";

type Native = { permission: jest.Mock; request: jest.Mock; token: jest.Mock; remove: jest.Mock; clearShown: jest.Mock };

function nativeRejecting(code: string): Error {
  return Object.assign(new Error("native said no"), { code });
}

// A made-up APNs address: 64 hex digits, as Apple gives today.
const APNS = "a1".repeat(32);
// A made-up FCM address, the usual shape: an id, a colon, a long base64url part.
const FCM = "cXk1:APA91b" + "Zq-_9".repeat(30);

let native: Native;
const os = Platform.OS;
/** Pretends to be another system (the preset's Platform is a plain object). */
function setOS(v: string) {
  (Platform as { OS: string }).OS = v;
}
beforeEach(() => {
  native = {
    permission: jest.fn(),
    request: jest.fn(),
    token: jest.fn(),
    remove: jest.fn(async () => null),
    clearShown: jest.fn(async () => null),
  };
  (NativeModules as Record<string, unknown>).PushToken = native;
});
afterEach(() => {
  delete (NativeModules as Record<string, unknown>).PushToken;
  setOS(os);
});

describe("token", () => {
  test.each([
    ["ios", "apns", APNS],
    ["android", "fcm", FCM],
  ] as const)("on %s it is an %s address", async (system, platform, token) => {
    setOS(system);
    native.token.mockResolvedValue(token);
    await expect(pushToken.token()).resolves.toEqual({ ok: true, platform, token });
  });

  test("is asked for every time, never cached", async () => {
    native.token.mockResolvedValueOnce(APNS).mockResolvedValueOnce("b2".repeat(32));
    await pushToken.token();
    await expect(pushToken.token()).resolves.toMatchObject({ token: "b2".repeat(32) });
    expect(native.token).toHaveBeenCalledTimes(2);
  });

  test.each([
    ["E_UNSUPPORTED", "unsupported"],
    ["E_OTHER", "unavailable"],
    ["E_SOMETHING_NEW", "unavailable"],
  ])("a native %s rejection is %s", async (code, error) => {
    native.token.mockRejectedValue(nativeRejecting(code));
    await expect(pushToken.token()).resolves.toEqual({ ok: false, error });
  });

  test.each([
    ["empty", ""],
    ["not a string", 42],
    ["too long", "a".repeat(MAX_TOKEN + 1)],
    ["with a space", "ab cd"],
    ["with a line break", "ab\ncd"],
    ["not ASCII", "abçd"],
  ])("an address that is %s is refused", async (_, token) => {
    native.token.mockResolvedValue(token);
    await expect(pushToken.token()).resolves.toEqual({ ok: false, error: "unavailable" });
  });

  test("the longest address allowed is kept", async () => {
    native.token.mockResolvedValue("a".repeat(MAX_TOKEN));
    await expect(pushToken.token()).resolves.toMatchObject({ ok: true });
  });

  test("a phone without the native module is unsupported", async () => {
    delete (NativeModules as Record<string, unknown>).PushToken;
    await expect(pushToken.token()).resolves.toEqual({ ok: false, error: "unsupported" });
  });

  test("a system with no push service is unsupported", async () => {
    setOS("web");
    native.token.mockResolvedValue(APNS);
    await expect(pushToken.token()).resolves.toEqual({ ok: false, error: "unsupported" });
    expect(native.token).not.toHaveBeenCalled();
  });
});

describe("permission and request", () => {
  test.each(["granted", "denied", "undetermined"])("pass %s through", async (p) => {
    native.permission.mockResolvedValue(p);
    native.request.mockResolvedValue(p);
    await expect(pushToken.permission()).resolves.toBe(p);
    await expect(pushToken.request()).resolves.toBe(p);
  });

  test("an answer the app doesn't know is denied", async () => {
    native.permission.mockResolvedValue("provisional");
    await expect(pushToken.permission()).resolves.toBe("denied");
  });

  test("a native failure is denied", async () => {
    native.permission.mockRejectedValue(nativeRejecting("E_OTHER"));
    native.request.mockRejectedValue(nativeRejecting("E_OTHER"));
    await expect(pushToken.permission()).resolves.toBe("denied");
    await expect(pushToken.request()).resolves.toBe("denied");
  });

  test("asking the permission never shows the prompt", async () => {
    native.permission.mockResolvedValue("undetermined");
    await pushToken.permission();
    expect(native.request).not.toHaveBeenCalled();
  });

  test("a phone without the native module is denied", async () => {
    delete (NativeModules as Record<string, unknown>).PushToken;
    await expect(pushToken.permission()).resolves.toBe("denied");
    await expect(pushToken.request()).resolves.toBe("denied");
  });
});

describe("remove and clearShown", () => {
  test("ask the native module", async () => {
    await pushToken.remove();
    await pushToken.clearShown();
    expect(native.remove).toHaveBeenCalled();
    expect(native.clearShown).toHaveBeenCalled();
  });

  test("never fail", async () => {
    native.remove.mockRejectedValue(nativeRejecting("E_OTHER"));
    native.clearShown.mockRejectedValue(nativeRejecting("E_OTHER"));
    await expect(pushToken.remove()).resolves.toBeUndefined();
    await expect(pushToken.clearShown()).resolves.toBeUndefined();
  });

  test("do nothing without the native module", async () => {
    delete (NativeModules as Record<string, unknown>).PushToken;
    await expect(pushToken.remove()).resolves.toBeUndefined();
    await expect(pushToken.clearShown()).resolves.toBeUndefined();
  });
});
