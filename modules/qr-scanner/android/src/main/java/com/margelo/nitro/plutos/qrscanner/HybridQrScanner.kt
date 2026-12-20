package com.margelo.nitro.plutos.qrscanner

import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.camera.HybridCameraOutputSpec

@DoNotStrip
@Keep
class HybridQrScanner : HybridQrScannerSpec() {
  @DoNotStrip
  @Keep
  override fun createOutput(onCode: (text: String) -> Unit): HybridCameraOutputSpec = HybridQrOutput(onCode)
}
