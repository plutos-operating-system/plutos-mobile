package org.plutos.phone

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.modules.core.PermissionAwareActivity
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailabilityLight
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging

/**
 * The phone's push address on Android: a Firebase Cloud Messaging registration,
 * and the permission to show notifications (POST_NOTIFICATIONS, Android 13+).
 *
 * The address is fetched fresh every time and never kept here or logged. FCM's
 * automatic start is off in the manifest, so the app talks to Firebase only when
 * JS asks for an address (after the person turns notifications on).
 *
 * JS reaches it as NativeModules.PushToken (see src/native/pushToken.ts). token()
 * rejects with exactly E_UNSUPPORTED (no Google Play services, or a build with
 * the placeholder Firebase project) or E_OTHER.
 */
class PushTokenModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {

  override fun getName() = NAME

  @ReactMethod
  fun permission(promise: Promise) {
    promise.resolve(currentPermission())
  }

  /** Shows the system prompt (Android 13+) if the person hasn't refused it for good. */
  @ReactMethod
  fun request(promise: Promise) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || hasPostPermission()) {
      promise.resolve(currentPermission())
      return
    }
    val activity = reactApplicationContext.currentActivity as? PermissionAwareActivity
    if (activity == null) {
      promise.resolve(currentPermission())
      return
    }
    UiThreadUtil.runOnUiThread {
      try {
        prefs().edit().putBoolean(ASKED, true).apply()
        activity.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQUEST_CODE) { code, _, _ ->
          if (code != REQUEST_CODE) return@requestPermissions false
          promise.resolve(currentPermission())
          true
        }
      } catch (e: Exception) {
        promise.resolve(currentPermission())
      }
    }
  }

  @ReactMethod
  fun token(promise: Promise) {
    val messaging =
        try {
          if (!hasPlayServices() || isPlaceholderProject()) {
            promise.reject(E_UNSUPPORTED, "This phone can't get notifications.")
            return
          }
          FirebaseMessaging.getInstance()
        } catch (e: Exception) {
          // No Firebase project in this build at all.
          promise.reject(E_UNSUPPORTED, "This phone can't get notifications.")
          return
        }
    messaging.token.addOnCompleteListener { task ->
      val token = if (task.isSuccessful) task.result else null
      if (token.isNullOrEmpty()) {
        promise.reject(E_OTHER, "No notification address this time.")
      } else {
        promise.resolve(token)
      }
    }
  }

  /** Deletes the address at Google, so a push to it fails from now on. */
  @ReactMethod
  fun remove(promise: Promise) {
    try {
      if (!hasPlayServices() || isPlaceholderProject()) {
        promise.resolve(null)
        return
      }
      FirebaseMessaging.getInstance().deleteToken().addOnCompleteListener { promise.resolve(null) }
    } catch (e: Exception) {
      promise.resolve(null)
    }
  }

  @ReactMethod
  fun clearShown(promise: Promise) {
    try {
      NotificationManagerCompat.from(reactApplicationContext).cancelAll()
    } catch (e: Exception) {
      // Nothing to clear.
    }
    promise.resolve(null)
  }

  /** "granted" only when the app may notify AND the Questions channel is on. */
  private fun currentPermission(): String {
    val manager = NotificationManagerCompat.from(reactApplicationContext)
    if (manager.areNotificationsEnabled()) {
      val channel = manager.getNotificationChannel(Notifications.QUESTIONS)
      val off = channel != null && channel.importance == NotificationManagerCompat.IMPORTANCE_NONE
      return if (off) DENIED else GRANTED
    }
    // Before Android 13 notifications are on unless the person turned them off.
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return DENIED
    return if (prefs().getBoolean(ASKED, false)) DENIED else UNDETERMINED
  }

  private fun hasPostPermission(): Boolean =
      ContextCompat.checkSelfPermission(reactApplicationContext, Manifest.permission.POST_NOTIFICATIONS) ==
          PackageManager.PERMISSION_GRANTED

  private fun hasPlayServices(): Boolean =
      GoogleApiAvailabilityLight.getInstance().isGooglePlayServicesAvailable(reactApplicationContext) ==
          ConnectionResult.SUCCESS

  /** Debug builds without the real google-services.json use a made-up project; don't send it to Google. */
  private fun isPlaceholderProject(): Boolean =
      FirebaseApp.getInstance().options.projectId == PLACEHOLDER_PROJECT

  private fun prefs() = reactApplicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  companion object {
    const val NAME = "PushToken"
    private const val E_UNSUPPORTED = "E_UNSUPPORTED"
    private const val E_OTHER = "E_OTHER"
    private const val GRANTED = "granted"
    private const val DENIED = "denied"
    private const val UNDETERMINED = "undetermined"
    private const val REQUEST_CODE = 0x504c
    private const val PREFS = "org.plutos.phone.notifications"
    private const val ASKED = "asked"
    /** The project_id in android/app/src/debug/google-services.json. */
    const val PLACEHOLDER_PROJECT = "plutos-placeholder-not-real"
  }
}
