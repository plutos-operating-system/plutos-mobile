package com.margelo.nitro.plutos.qrscanner

import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.LuminanceSource
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.ReaderException
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader

/**
 * Reads a QR code from the brightness plane of a camera frame, on the phone.
 * ZXing has no network code: nothing about the frame or the phone leaves it.
 */
class QrDecoder {
  private val reader = QRCodeReader()
  private val hints = mapOf(DecodeHintType.TRY_HARDER to true)

  /**
   * The text of the QR code in [luma], or null if there is none it can read.
   * [luma] holds [height] rows of [rowStride] bytes, the first [width] of each
   * being the picture. A light code on a dark screen is read too.
   */
  fun decode(luma: ByteArray, rowStride: Int, width: Int, height: Int): String? {
    val source = PlanarYUVLuminanceSource(luma, rowStride, height, 0, 0, width, height, false)
    return read(source) ?: read(source.invert())
  }

  private fun read(source: LuminanceSource): String? =
    try {
      reader.decode(BinaryBitmap(HybridBinarizer(source)), hints).text
    } catch (e: ReaderException) {
      null
    } finally {
      reader.reset()
    }
}
