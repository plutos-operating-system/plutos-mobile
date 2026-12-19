import type { HybridObject } from 'react-native-nitro-modules';
import type { CameraOutput } from 'react-native-vision-camera';

// After changing this file, run `npx nitrogen@0.37.2` in modules/qr-scanner
// (the version of react-native-nitro-modules) and commit nitrogen/generated.

/**
 * Makes a camera output that finds QR codes on the phone itself, with ZXing.
 * Android only: the iPhone app uses the camera's own object output.
 */
export interface QrScanner extends HybridObject<{ android: 'kotlin' }> {
  /**
   * A camera output that calls `onCode` with the text of each QR code it
   * reads. A frame that can't be read is skipped and the next one is tried.
   */
  createOutput(onCode: (text: string) => void): CameraOutput;
}
