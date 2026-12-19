package org.plutos.phone

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.LifecycleEventListener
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
import java.util.concurrent.atomic.AtomicBoolean

/**
 * The phone's push address on Android: a Firebase Cloud Messaging registration,
 * and the permission to show notifications (POST_NOTIFICATIONS, Android 13+).
 *
 * Firebase is used only to deliver notifications, and it doesn't start until the
 * person wants notifications: the manifest removes Firebase's own start-up
 * provider, and Firebase starts here, on the first token() call. After that,
 * MainApplication starts it at each launch (startIfWanted), so a push that
 * arrives while the app is closed can be shown. remove() stops that again.
 *
 * The address is fetched fresh every time and never kept here or logged.
 *
 * JS reaches it as NativeModules.PushToken (see src/native/pushToken.ts). token()
 * rejects with exactly E_UNSUPPORTED (no Google Play services, or a build
 * without the real google-services.json) or E_OTHER.
 *
 * For A3: there is no FirebaseMessagingService of the app's own, so a push that
 * arrives while the app is open is not shown. That is right while the computer
 * doesn't push to a phone that said it is visible; add one if that changes.
 */
class PushTokenModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {

  override fun getName() = NAME

  @ReactMethod
  fun permission(promise: Promise) {
    promise.resolve(currentPermission())
  }

  /**
   * Shows the system prompt (Android 13+) if the person hasn't refused it for good.
   * Always settles: from the prompt's answer, or, if the screen goes away or
   * another request takes the activity's one listener, from the state after.
   */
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

    val settled = AtomicBoolean(false)
    var watch: LifecycleEventListener? = null
    fun settle() {
      if (!settled.compareAndSet(false, true)) return
      watch?.let { reactApplicationContext.removeLifecycleEventListener(it) }
      promise.resolve(currentPermission())
    }
    watch =
        object : LifecycleEventListener {
          // The prompt's answer comes before the screen is back; give it a moment.
          override fun onHostResume() {
            UiThreadUtil.runOnUiThread({ settle() }, SETTLE_AFTER_RESUME_MS)
          }

          override fun onHostPause() {}

          override fun onHostDestroy() {
            settle()
          }
        }
    reactApplicationContext.addLifecycleEventListener(watch)
    UiThreadUtil.runOnUiThread({ settle() }, GIVE_UP_MS)

    UiThreadUtil.runOnUiThread {
      try {
        prefs(reactApplicationContext).edit().putBoolean(ASKED, true).apply()
        activity.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQUEST_CODE) { code, _, _ ->
          if (code != REQUEST_CODE) return@requestPermissions false
          settle()
          true
        }
      } catch (e: Exception) {
        settle()
      }
    }
  }

  @ReactMethod
  fun token(promise: Promise) {
    val messaging =
        try {
          if (!hasPlayServices()) {
            promise.reject(E_UNSUPPORTED, "This phone can't get notifications.")
            return
          }
          // From here on Firebase also starts at each launch, until remove().
          prefs(reactApplicationContext).edit().putBoolean(WANTED, true).apply()
          if (start(reactApplicationContext) == null) {
            prefs(reactApplicationContext).edit().remove(WANTED).apply()
            promise.reject(E_UNSUPPORTED, "This build has no Firebase project.")
            return
          }
          FirebaseMessaging.getInstance()
        } catch (e: Exception) {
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

  /**
   * Deletes the address at Google, so a push to it fails from now on, and stops
   * Firebase starting at launch. A2 calls it when this phone is removed.
   */
  @ReactMethod
  fun remove(promise: Promise) {
    val forget = { prefs(reactApplicationContext).edit().remove(WANTED).apply() }
    try {
      if (!prefs(reactApplicationContext).getBoolean(WANTED, false) || start(reactApplicationContext) == null) {
        forget()
        promise.resolve(null)
        return
      }
      FirebaseMessaging.getInstance().deleteToken().addOnCompleteListener {
        forget()
        promise.resolve(null)
      }
    } catch (e: Exception) {
      forget()
      promise.resolve(null)
    }
  }

  /** Clears the app's notifications that are showing. A3 calls it when the app opens. */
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
    return if (prefs(reactApplicationContext).getBoolean(ASKED, false)) DENIED else UNDETERMINED
  }

  private fun hasPostPermission(): Boolean =
      ContextCompat.checkSelfPermission(reactApplicationContext, Manifest.permission.POST_NOTIFICATIONS) ==
          PackageManager.PERMISSION_GRANTED

  private fun hasPlayServices(): Boolean =
      GoogleApiAvailabilityLight.getInstance().isGooglePlayServicesAvailable(reactApplicationContext) ==
          ConnectionResult.SUCCESS

  companion object {
    const val NAME = "PushToken"
    private const val E_UNSUPPORTED = "E_UNSUPPORTED"
    private const val E_OTHER = "E_OTHER"
    private const val GRANTED = "granted"
    private const val DENIED = "denied"
    private const val UNDETERMINED = "undetermined"
    private const val REQUEST_CODE = 0x504c
    private const val SETTLE_AFTER_RESUME_MS = 1_000L
    private const val GIVE_UP_MS = 120_000L
    private const val PREFS = "org.plutos.phone.notifications"
    private const val ASKED = "asked"
    /** The person asked for an address and hasn't been removed since. */
    private const val WANTED = "wanted"

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /**
     * Starts Firebase, once. Null when this build has no google-services.json
     * (debug builds without the real file).
     */
    private fun start(context: Context): FirebaseApp? =
        FirebaseApp.getApps(context).firstOrNull() ?: FirebaseApp.initializeApp(context)

    /** At launch (MainApplication): start Firebase only if the person wants notifications. */
    fun startIfWanted(context: Context) {
      try {
        if (prefs(context).getBoolean(WANTED, false)) start(context)
      } catch (e: Exception) {
        // Without Firebase the app works; it just gets no pushes.
      }
    }
  }
}
