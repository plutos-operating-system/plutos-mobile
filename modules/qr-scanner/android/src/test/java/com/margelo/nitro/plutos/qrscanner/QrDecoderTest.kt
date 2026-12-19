package com.margelo.nitro.plutos.qrscanner

import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class QrDecoderTest {
  // The shape of the computer's pairing link (plutos-os phonelink.rs), with
  // random values made for this test. The desktop draws it at error
  // correction level M. (Values in a regular pattern, such as 0123…ef again
  // and again, can draw shapes that look like a code's corner squares and
  // throw ZXing off; real keys and secrets are random.)
  private val link =
    "https://example.org/#v=1&r=330c97ee40ac6ec43e32dd508ffb85f3" +
      "&k=5b2bc790c8948377656c834c750c2eef88ef1827a0066de973c72386e67b005a" +
      "&s=8e532767244607a02b3f55249f2c4609f8f24c3c9a69d3ebea1861fc53668fe7" +
      "&u=wss%3A%2F%2Frelay.example.org"

  /**
   * A camera frame's brightness plane with the code drawn in it: [scale]
   * pixels per square, a light (or, inverted, dark) background, and rows
   * [rowStride] bytes long, as a camera's often are.
   */
  private fun frame(
    text: String,
    width: Int,
    height: Int,
    rowStride: Int = width,
    scale: Int = 6,
    inverted: Boolean = false,
  ): ByteArray {
    val hints = mapOf(EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.M, EncodeHintType.MARGIN to 0)
    val m = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0, hints)
    val dark: Byte = if (inverted) 235.toByte() else 20
    val light: Byte = if (inverted) 20 else 235.toByte()
    val luma = ByteArray(rowStride * height) { light }
    val left = (width - m.width * scale) / 2
    val top = (height - m.height * scale) / 2
    require(left > 4 * scale && top > 4 * scale) { "the code doesn't fit with its quiet zone" }
    for (y in 0 until m.height * scale) {
      for (x in 0 until m.width * scale) {
        if (m.get(x / scale, y / scale)) luma[(top + y) * rowStride + left + x] = dark
      }
    }
    return luma
  }

  @Test
  fun readsThePairingLink() {
    val luma = frame(link, 1280, 720)
    assertEquals(link, QrDecoder().decode(luma, 1280, 1280, 720))
  }

  @Test
  fun readsRowsLongerThanThePicture() {
    val luma = frame(link, 1280, 720, rowStride = 1344)
    assertEquals(link, QrDecoder().decode(luma, 1344, 1280, 720))
  }

  @Test
  fun readsALightCodeOnADarkScreen() {
    val luma = frame(link, 1280, 720, inverted = true)
    assertEquals(link, QrDecoder().decode(luma, 1280, 1280, 720))
  }

  @Test
  fun aFrameWithNoCodeGivesNothing() {
    val luma = ByteArray(640 * 480) { 128.toByte() }
    assertNull(QrDecoder().decode(luma, 640, 640, 480))
  }

  @Test
  fun oneDecoderReadsFrameAfterFrame() {
    val decoder = QrDecoder()
    val blank = ByteArray(1280 * 720) { 200.toByte() }
    assertNull(decoder.decode(blank, 1280, 1280, 720))
    assertEquals(link, decoder.decode(frame(link, 1280, 720), 1280, 1280, 720))
    assertEquals("second", decoder.decode(frame("second", 1280, 720), 1280, 1280, 720))
  }
}
