import { NitroModules } from 'react-native-nitro-modules';
import type { CameraOutput } from 'react-native-vision-camera';
import type { QrScanner } from './specs/QrScanner.nitro';

/**
 * A camera output that reads QR codes on the phone (Android only). It calls
 * `onCode` with each code's text; it sends nothing anywhere.
 */
export function createQrOutput(onCode: (text: string) => void): CameraOutput {
  return NitroModules.createHybridObject<QrScanner>('QrScanner').createOutput(onCode);
}
