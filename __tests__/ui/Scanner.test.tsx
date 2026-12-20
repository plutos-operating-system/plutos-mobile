import React from "react";
import { Linking, Platform, useWindowDimensions } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Scanner } from "../../src/ui/Scanner";
import { fake } from "../../tests/ui/fixtures";

// The camera is native; stand in for the pieces the scanner uses. iOS scans
// with the camera's object output, Android with the app's own QR reader.
type Code = { value?: string };
const mockCam = {
  permission: { hasPermission: true, canRequestPermission: false, requestPermission: jest.fn(async () => true) },
  device: { id: "back" } as object | undefined,
  onScanned: undefined as undefined | ((o: Code[]) => void),
  onQr: undefined as undefined | ((text: string) => void),
  objectOutput: jest.fn(),
  qrOutput: jest.fn(),
  cameraFails: false,
};
jest.mock("react-native-vision-camera", () => {
  const { View } = require("react-native");
  return {
    Camera: (p: object) => {
      if (mockCam.cameraFails) throw new Error("camera view failed");
      return <View testID="camera" {...p} />;
    },
    useCameraDevice: () => mockCam.device,
    useCameraPermission: () => mockCam.permission,
    VisionCamera: { createObjectOutput: (o: object) => mockCam.objectOutput(o) },
    isScannedCode: (o: object) => "value" in o,
  };
});
jest.mock("plutos-qr-scanner", () => ({
  createQrOutput: (onCode: (text: string) => void) => mockCam.qrOutput(onCode),
}));

jest.mock("react-native/Libraries/Utilities/useWindowDimensions");
const size = (width: number, height: number) => (useWindowDimensions as unknown as jest.Mock).mockReturnValue({ width, height, scale: 2, fontScale: 1 });

const notOnAndroid = () => {
  throw new Error("CameraObjectOutput is not available on Android!");
};

function onPlatform(os: "ios" | "android") {
  jest.replaceProperty(Platform, "OS", os);
}

function inRelease() {
  const g = globalThis as { __DEV__?: boolean };
  const dev = g.__DEV__;
  g.__DEV__ = false;
  return () => {
    g.__DEV__ = dev;
  };
}

beforeEach(() => {
  size(390, 844);
  mockCam.permission = { hasPermission: true, canRequestPermission: false, requestPermission: jest.fn(async () => true) };
  mockCam.device = { id: "back" };
  mockCam.cameraFails = false;
  mockCam.onScanned = undefined;
  mockCam.onQr = undefined;
  mockCam.objectOutput = jest.fn(() => ({
    setOnObjectsScannedCallback: (cb: (o: Code[]) => void) => {
      mockCam.onScanned = cb;
    },
  }));
  mockCam.qrOutput = jest.fn((onCode: (text: string) => void) => {
    mockCam.onQr = onCode;
    return {};
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

test("with the camera denied it says so and opens Settings", async () => {
  mockCam.permission = { hasPermission: false, canRequestPermission: false, requestPermission: jest.fn(async () => false) };
  const open = jest.spyOn(Linking, "openSettings").mockResolvedValue();
  const f = fake();
  await render(<Scanner app={f.app} onClose={() => {}} />);
  expect(screen.getByText("Plutos needs the camera to scan the code. Allow it in this phone's settings.")).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole("button", { name: "Open Settings" }));
  expect(open).toHaveBeenCalledTimes(1);
});

test("asks for the camera when it has not been asked yet", async () => {
  mockCam.permission = { hasPermission: false, canRequestPermission: true, requestPermission: jest.fn(async () => true) };
  const f = fake();
  await render(<Scanner app={f.app} onClose={() => {}} />);
  expect(mockCam.permission.requestPermission).toHaveBeenCalledTimes(1);
});

test("while the phone is asking for the camera, nothing says it was refused", async () => {
  let answer: (yes: boolean) => void = () => {};
  mockCam.permission = { hasPermission: false, canRequestPermission: true, requestPermission: jest.fn(() => new Promise<boolean>((done) => (answer = done))) };
  const f = fake();
  await render(<Scanner app={f.app} onClose={() => {}} />);
  expect(screen.getByText("Point at the code")).toBeOnTheScreen();
  expect(screen.queryByRole("button", { name: "Open Settings" })).toBeNull();
  await act(async () => answer(false));
  expect(screen.getByText("Scan the code")).toBeOnTheScreen();
  expect(screen.getByRole("button", { name: "Open Settings" })).toBeOnTheScreen();
});

test("a scanned link is used once, even if two codes arrive", async () => {
  const f = fake();
  const onClose = jest.fn();
  await render(<Scanner app={f.app} onClose={onClose} />);
  const link = "https://x/pair#abc";
  await act(async () => {
    mockCam.onScanned?.([{ value: link }, { value: link }]);
    mockCam.onScanned?.([{ value: link }]);
  });
  expect(f.calls.useScannedLink).toHaveBeenCalledTimes(1);
  expect(f.calls.useScannedLink).toHaveBeenCalledWith(link);
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("the paste field is there in debug builds and uses the link", async () => {
  const f = fake();
  await render(<Scanner app={f.app} onClose={() => {}} />);
  await fireEvent.changeText(screen.getByLabelText("Paste a link"), "https://x/pair#abc");
  await fireEvent.press(screen.getByRole("button", { name: "Use this link" }));
  expect(f.calls.useScannedLink).toHaveBeenCalledWith("https://x/pair#abc");
});

test("Cancel closes it", async () => {
  const f = fake();
  const onClose = jest.fn();
  await render(<Scanner app={f.app} onClose={onClose} />);
  await fireEvent.press(screen.getByRole("button", { name: "Cancel" }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("turned on its side it is laid out from the start again, and keeps the link that was typed", async () => {
  const f = fake();
  const onClose = jest.fn();
  const page = () => <Scanner app={f.app} onClose={onClose} />;
  const view = await render(page());
  await fireEvent.changeText(screen.getByLabelText("Paste a link"), "https://x/pair#abc");
  const before = screen.getByTestId("page");
  size(844, 390);
  await view.rerender(page());
  expect(screen.getByTestId("page")).not.toBe(before);
  expect(screen.getByText("Point at the code")).toBeOnTheScreen();
  expect(screen.getByLabelText("Paste a link")).toHaveDisplayValue("https://x/pair#abc");
  await fireEvent.press(screen.getByRole("button", { name: "Cancel" }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("there is no paste field in a release build while the camera can scan", async () => {
  const restore = inRelease();
  try {
    const f = fake();
    await render(<Scanner app={f.app} onClose={() => {}} />);
    expect(screen.getByTestId("camera")).toBeOnTheScreen();
    expect(screen.queryByLabelText("Paste a link")).toBeNull();
  } finally {
    restore();
  }
});

test("on iOS it scans with the camera's object output", async () => {
  onPlatform("ios");
  const f = fake();
  await render(<Scanner app={f.app} onClose={() => {}} />);
  expect(mockCam.objectOutput).toHaveBeenCalledWith({ enabledObjectTypes: ["qr"] });
  expect(mockCam.qrOutput).not.toHaveBeenCalled();
});

test("on Android it scans with the app's own QR reader and uses the first code once", async () => {
  onPlatform("android");
  mockCam.objectOutput = jest.fn(notOnAndroid);
  const f = fake();
  const onClose = jest.fn();
  await render(<Scanner app={f.app} onClose={onClose} />);
  expect(mockCam.objectOutput).not.toHaveBeenCalled();
  expect(mockCam.qrOutput).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId("camera")).toBeOnTheScreen();
  expect(screen.getByText("Point at the code")).toBeOnTheScreen();
  const link = "https://x/pair#abc";
  await act(async () => {
    mockCam.onQr?.(link);
    mockCam.onQr?.("https://x/pair#other");
    mockCam.onQr?.(link);
  });
  expect(f.calls.useScannedLink).toHaveBeenCalledTimes(1);
  expect(f.calls.useScannedLink).toHaveBeenCalledWith(link);
  expect(onClose).toHaveBeenCalledTimes(1);
});

test.each(["ios", "android"] as const)(
  "on %s, if the scan output can't be made, the screen says so and pasting works, even in a release build",
  async (os) => {
    onPlatform(os);
    mockCam.objectOutput = jest.fn(notOnAndroid);
    mockCam.qrOutput = jest.fn(() => {
      throw new Error("no scanner");
    });
    const restore = inRelease();
    try {
      const f = fake();
      await render(<Scanner app={f.app} onClose={() => {}} />);
      expect(screen.getByText("This phone can't scan codes here. Paste the link instead.")).toBeOnTheScreen();
      expect(screen.queryByTestId("camera")).toBeNull();
      expect(screen.queryByText("Point at the code")).toBeNull();
      await fireEvent.changeText(screen.getByLabelText("Paste a link"), "https://x/pair#abc");
      await fireEvent.press(screen.getByRole("button", { name: "Use this link" }));
      expect(f.calls.useScannedLink).toHaveBeenCalledWith("https://x/pair#abc");
    } finally {
      restore();
    }
  },
);

test("if the camera view itself fails, the paste field takes over", async () => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  mockCam.cameraFails = true;
  const restore = inRelease();
  try {
    const f = fake();
    await render(<Scanner app={f.app} onClose={() => {}} />);
    expect(screen.getByText("This phone can't scan codes here. Paste the link instead.")).toBeOnTheScreen();
    expect(screen.getByLabelText("Paste a link")).toBeOnTheScreen();
  } finally {
    restore();
  }
});

// The phone needs a moment to list its cameras, and looks like one without any until then.
test("it says there is no camera only once none has turned up; then the paste field is there, in a release build too", async () => {
  jest.useFakeTimers();
  mockCam.device = undefined;
  const restore = inRelease();
  try {
    const f = fake();
    await render(<Scanner app={f.app} onClose={() => {}} />);
    expect(screen.getByText("Point at the code")).toBeOnTheScreen();
    expect(screen.queryByText("No camera found on this phone.")).toBeNull();
    expect(screen.queryByLabelText("Paste a link")).toBeNull();
    await act(async () => jest.advanceTimersByTime(5000));
    expect(screen.getByText("No camera found on this phone.")).toBeOnTheScreen();
    expect(screen.getByLabelText("Paste a link")).toBeOnTheScreen();
  } finally {
    restore();
    jest.useRealTimers();
  }
});

test("on Android a typed link stays while the camera runs and re-renders", async () => {
  onPlatform("android");
  const f = fake();
  const onClose = jest.fn();
  const view = await render(<Scanner app={f.app} onClose={onClose} />);
  await fireEvent.changeText(screen.getByLabelText("Paste a link"), "https://x/pair#abc");
  await act(async () => {
    mockCam.onQr?.("");
  });
  await view.rerender(<Scanner app={f.app} onClose={() => onClose()} />);
  expect(screen.getByLabelText("Paste a link").props.value).toBe("https://x/pair#abc");
  expect(mockCam.qrOutput).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByRole("button", { name: "Use this link" }));
  expect(f.calls.useScannedLink).toHaveBeenCalledWith("https://x/pair#abc");
});
