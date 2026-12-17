package com.margelo.nitro.plutos.qrscanner

import android.util.Log
import android.util.Size
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import com.margelo.nitro.camera.CameraOrientation
import com.margelo.nitro.camera.HybridCameraOutputSpec
import com.margelo.nitro.camera.MediaType
import com.margelo.nitro.camera.MirrorMode
import com.margelo.nitro.camera.extensions.converters.toSize
import com.margelo.nitro.camera.extensions.surfaceRotation
import com.margelo.nitro.camera.public.NativeCameraOutput
import java.util.concurrent.Executors

/**
 * A camera output that looks at frames on its own thread and reports the text
 * of each QR code it reads. It keeps only the newest frame, so a slow read
 * never holds up the camera. A text is reported once until a different one
 * is read.
 */
class HybridQrOutput(
  private val onCode: (text: String) -> Unit,
) : HybridCameraOutputSpec(),
  ImageAnalysis.Analyzer,
  NativeCameraOutput {
  override val mediaType: MediaType = MediaType.VIDEO
  override var outputOrientation: CameraOrientation = CameraOrientation.UP
    set(value) {
      field = value
      imageAnalysis?.targetRotation = value.surfaceRotation
    }
  override val currentResolution: com.margelo.nitro.camera.Size?
    get() = imageAnalysis?.resolutionInfo?.resolution?.toSize()
  override val mirrorMode: MirrorMode = MirrorMode.AUTO

  private var imageAnalysis: ImageAnalysis? = null
  private val executor = Executors.newSingleThreadExecutor()
  private val decoder = QrDecoder()
  private var luma = ByteArray(0)
  private var lastText: String? = null
  private var loggedFailure = false

  override fun createUseCase(
    mirrorMode: MirrorMode,
    config: NativeCameraOutput.Config,
  ): NativeCameraOutput.PreparedUseCase {
    // 1280 × 720 is plenty for a code on a computer screen, and quick to read.
    val resolutionSelector =
      ResolutionSelector
        .Builder()
        .setResolutionStrategy(ResolutionStrategy(Size(1280, 720), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER))
        .setAllowedResolutionMode(ResolutionSelector.PREFER_HIGHER_RESOLUTION_OVER_CAPTURE_RATE)
        .build()
    val analysis =
      ImageAnalysis
        .Builder()
        .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_YUV_420_888)
        .setOutputImageRotationEnabled(false)
        .setResolutionSelector(resolutionSelector)
        .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
        .build()
    return NativeCameraOutput.PreparedUseCase(analysis) {
      imageAnalysis = analysis
      analysis.setAnalyzer(executor, this)
    }
  }

  override fun dispose() {
    super.dispose()
    imageAnalysis?.clearAnalyzer()
    executor.shutdown()
  }

  override fun analyze(image: ImageProxy) {
    try {
      // The brightness (Y) plane: one byte per pixel, rows rowStride apart.
      val plane = image.planes[0]
      val rowStride = plane.rowStride
      val size = rowStride * image.height
      if (luma.size != size) luma = ByteArray(size)
      val buffer = plane.buffer.duplicate()
      buffer.rewind()
      // The last row can be shorter than rowStride; the rest stays as it was.
      buffer.get(luma, 0, minOf(buffer.remaining(), size))
      val text = decoder.decode(luma, rowStride, image.width, image.height) ?: return
      if (text == lastText) return
      lastText = text
      onCode(text)
    } catch (e: Exception) {
      // A frame that can't be read is skipped; the next one is tried. The
      // first failure leaves a trace with the error's type only, never the
      // frame or its text.
      if (!loggedFailure) {
        loggedFailure = true
        Log.w(TAG, "A camera frame couldn't be read: ${e.javaClass.name}")
      }
    } finally {
      image.close()
    }
  }

  private companion object {
    const val TAG = "PlutosQrScanner"
  }
}
