package org.plutos.phone

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context

/**
 * The app's notification channels. There is one, "Questions": the only push the
 * computer sends says "Your computer has a question" (no question, no names).
 * It must exist before a push arrives, because Firebase shows a push that comes
 * while the app is closed on the channel the push names ("questions"). Its
 * words are in res/values/strings.xml.
 */
object Notifications {
  /** The channel id; the push service sends the same id (channel_id). */
  const val QUESTIONS = "questions"

  /** Makes or updates the channels. Safe to call at every start. */
  fun createChannels(context: Context) {
    val channel =
        NotificationChannel(QUESTIONS, context.getString(R.string.channel_questions), NotificationManager.IMPORTANCE_HIGH)
            .apply { description = context.getString(R.string.channel_questions_description) }
    context.getSystemService(NotificationManager::class.java)?.createNotificationChannel(channel)
  }
}
