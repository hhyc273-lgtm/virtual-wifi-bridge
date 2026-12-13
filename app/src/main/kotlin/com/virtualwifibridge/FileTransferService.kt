package com.virtualwifibridge

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import android.os.IBinder
import android.os.SystemClock
import java.io.File
import java.util.Locale
import java.util.concurrent.Executors

/**
 * Keeps file sending/receiving alive when the Activity is backgrounded.
 * The foreground notification is visible for the whole active transfer/listening period.
 */
class FileTransferService : Service() {
    @Volatile private var receiver: FileTransferServer? = null
    @Volatile private var senderActive = false
    private val senderExecutor = Executors.newSingleThreadExecutor()
    private var lastNotificationUpdate = 0L
    private var lastProgressAt = 0L
    private var lastProgressBytes = 0L
    private var currentSpeedBytesPerSecond = 0L
    @Volatile private var currentProgressPercent = 0

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_START_RECEIVER -> {
                startForegroundCompat("تجهيز استقبال الملفات...")
                try {
                    val localIp = intent.getStringExtra(EXTRA_LOCAL_IP).orEmpty()
                    val peerIp = intent.getStringExtra(EXTRA_PEER_IP).orEmpty()
                    require(isOverlayIp(localIp) && isOverlayIp(peerIp) && localIp != peerIp) {
                        "عناوين الشبكة الخاصة غير صالحة."
                    }
                    startReceiver(localIp, peerIp)
                } catch (error: Exception) {
                    publishStatus(error.message ?: "تعذر تشغيل استقبال الملفات.")
                    if (receiver == null && !senderActive) stopSelf(startId)
                }
            }

            ACTION_STOP_RECEIVER -> {
                receiver?.close()
                receiver = null
                isReceiverActive = false
                publishStatus("تم إيقاف استقبال الملفات.")
                if (!senderActive) {
                    stopForeground(STOP_FOREGROUND_REMOVE)
                    stopSelf(startId)
                } else {
                    updateNotification()
                }
            }

            ACTION_SEND_FILE -> {
                startForegroundCompat("جارٍ إرسال الملف...")
                val uri = intent.getStringExtra(EXTRA_FILE_URI)?.let { Uri.parse(it) }
                val remoteIp = intent.getStringExtra(EXTRA_PEER_IP).orEmpty()
                if (uri == null || !isOverlayIp(remoteIp)) {
                    publishStatus("الملف أو عنوان الجهاز المستقبل غير صالح.")
                    if (receiver == null) {
                        stopForeground(STOP_FOREGROUND_REMOVE)
                        stopSelf(startId)
                    }
                } else {
                    startSender(uri, remoteIp)
                }
            }
            ACTION_SEND_FILES -> {
                startForegroundCompat("جارٍ تجهيز إرسال الملفات...")
                val uris = intent.getStringArrayListExtra(EXTRA_FILE_URIS)
                    ?.mapNotNull { value -> runCatching { Uri.parse(value) }.getOrNull() }
                    .orEmpty()
                val remoteIp = intent.getStringExtra(EXTRA_PEER_IP).orEmpty()
                if (uris.isEmpty() || !isOverlayIp(remoteIp)) {
                    publishStatus("لم يتم اختيار ملفات صالحة أو أن الجهاز المستقبل غير صالح.")
                    if (receiver == null) {
                        stopForeground(STOP_FOREGROUND_REMOVE)
                        stopSelf(startId)
                    }
                } else {
                    startSenderBatch(uris, remoteIp)
                }
            }

            else -> {
                if (receiver == null && !senderActive) {
                    stopForeground(STOP_FOREGROUND_REMOVE)
                    stopSelf(startId)
                }
            }
        }
        return START_NOT_STICKY
    }

    private fun startReceiver(localIp: String, peerIp: String) {
        check(receiver == null) { "خدمة استقبال الملفات تعمل بالفعل." }
        val server = FileTransferServer(applicationContext, localIp, peerIp)
        server.start(object : FileTransferServer.Listener {
            override fun onStatus(message: String) = publishStatus(message)

            override fun onProgress(completedBytes: Long, totalBytes: Long) {
                updateProgress("استقبال", completedBytes, totalBytes)
                publishStatus("جارٍ استقبال الملف...")
                updateNotification(throttle = true)
            }

            override fun onCompleted(location: String) {
                progressSnapshot = "اكتمل الاستقبال: 100%"
                publishStatus("اكتمل الاستقبال والتحقق. مكان الحفظ: $location")
            }

            override fun onError(message: String) = publishStatus(message)
        })
        receiver = server
        isReceiverActive = true
        resetProgress()
        progressSnapshot = "بانتظار ملف وارد."
        publishStatus("الاستقبال جاهز في الخلفية. يمكنك تصغير التطبيق.")
    }

    private fun startSender(uri: Uri, remoteIp: String) = startSenderBatch(listOf(uri), remoteIp)

    private fun startSenderBatch(uris: List<Uri>, remoteIp: String) {
        if (senderActive) {
            publishStatus("يوجد إرسال ملفات قيد التنفيذ بالفعل.")
            return
        }
        senderActive = true
        isSenderActive = true
        resetProgress()
        progressSnapshot = "جارٍ تجهيز ${uris.size} ملف..."
        publishStatus("جارٍ إرسال ${uris.size} ملف في الخلفية...")
        senderExecutor.execute {
            var completed = 0
            try {
                uris.forEachIndexed { index, uri ->
                    publishStatus("إرسال الملف ${index + 1} من ${uris.size}...")
                    val result = FileTransferClient.send(
                        resolver = contentResolver,
                        uri = uri,
                        remoteIp = remoteIp,
                        onStatus = { publishStatus(it) },
                        onProgress = { completedBytes, totalBytes ->
                            updateProgress("الملف ${index + 1}/${uris.size}", completedBytes, totalBytes)
                            updateNotification(throttle = true)
                        }
                    )
                    completed++
                    publishStatus(result)
                }
                progressSnapshot = "اكتمل إرسال $completed من ${uris.size} ملفات."
                publishStatus("اكتمل إرسال جميع الملفات بنجاح.")
            } catch (error: Exception) {
                progressSnapshot = "اكتمل $completed من ${uris.size} ملفات."
                publishStatus(error.message ?: "توقف إرسال الملفات.")
            } finally {
                senderActive = false
                isSenderActive = false
                if (receiver == null) {
                    stopForeground(STOP_FOREGROUND_REMOVE)
                    stopSelf()
                } else {
                    updateNotification()
                }
            }
        }
    }

    private fun resetProgress() {
        lastProgressAt = 0L
        lastProgressBytes = 0L
        currentSpeedBytesPerSecond = 0L
        currentProgressPercent = 0
    }

    private fun updateProgress(direction: String, completedBytes: Long, totalBytes: Long) {
        val now = SystemClock.elapsedRealtime()
        if (lastProgressAt > 0L && now > lastProgressAt && completedBytes >= lastProgressBytes) {
            currentSpeedBytesPerSecond = ((completedBytes - lastProgressBytes) * 1000L) / (now - lastProgressAt)
        }
        lastProgressAt = now
        lastProgressBytes = completedBytes
        currentProgressPercent = if (totalBytes == 0L) 100 else (completedBytes * 100 / totalBytes).toInt().coerceIn(0, 100)
        progressSnapshot = "$direction: $currentProgressPercent% ($completedBytes / $totalBytes بايت) • ${formatSpeed(currentSpeedBytesPerSecond)}"
    }

    private fun formatSpeed(bytesPerSecond: Long): String =
        if (bytesPerSecond >= 1024L * 1024L) {
            String.format(Locale.US, "%.2f MB/s", bytesPerSecond / (1024.0 * 1024.0))
        } else {
            String.format(Locale.US, "%.0f KB/s", bytesPerSecond / 1024.0)
        }

    private fun publishStatus(message: String) {
        statusSnapshot = message
        updateNotification(throttle = true)
    }

    private fun startForegroundCompat(message: String) {
        statusSnapshot = message
        val notification = buildNotification(message)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun updateNotification(throttle: Boolean = false) {
        val now = SystemClock.elapsedRealtime()
        if (throttle && now - lastNotificationUpdate < 900L) return
        lastNotificationUpdate = now
        val manager = getSystemService(NotificationManager::class.java)
        manager.notify(NOTIFICATION_ID, buildNotification(statusSnapshot))
    }

    private fun buildNotification(message: String): Notification {
        val content = if (progressSnapshot.isBlank()) message else "$message • $progressSnapshot"
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.stat_sys_upload)
                .setContentTitle("TORN — نقل الملفات")
                .setContentText(content.take(240))
                .setStyle(Notification.BigTextStyle().bigText(content))
                .setProgress(100, currentProgressPercent, false)
                .setOngoing(receiver != null || senderActive)
                .setOnlyAlertOnce(true)
                .build()
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
                .setSmallIcon(android.R.drawable.stat_sys_upload)
                .setContentTitle("TORN — نقل الملفات")
                .setContentText(content.take(240))
                .setProgress(100, currentProgressPercent, false)
                .setOngoing(receiver != null || senderActive)
                .setOnlyAlertOnce(true)
                .build()
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(
                NotificationChannel(
                    CHANNEL_ID,
                    "TORN file transfers",
                    NotificationManager.IMPORTANCE_LOW
                ).apply { description = "إشعار دائم لنقل الملفات في الخلفية" }
            )
        }
    }

    private fun isOverlayIp(value: String): Boolean =
        value.matches(Regex("^10\\.77\\.0\\.(?:[1-9]|[1-9][0-9]|1[0-9]{2}|2[0-4][0-9]|25[0-4])$"))

    override fun onDestroy() {
        receiver?.close()
        receiver = null
        isReceiverActive = false
        senderExecutor.shutdownNow()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        const val ACTION_START_RECEIVER = "com.virtualwifibridge.action.START_RECEIVER"
        const val ACTION_STOP_RECEIVER = "com.virtualwifibridge.action.STOP_RECEIVER"
        const val ACTION_SEND_FILE = "com.virtualwifibridge.action.SEND_FILE"
        const val ACTION_SEND_FILES = "com.virtualwifibridge.action.SEND_FILES"
        const val EXTRA_LOCAL_IP = "local_overlay_ip"
        const val EXTRA_PEER_IP = "peer_overlay_ip"
        const val EXTRA_FILE_URI = "file_uri"
        const val EXTRA_FILE_URIS = "file_uris"

        @Volatile var statusSnapshot: String = "لم يبدأ نقل الملفات بعد."
            internal set
        @Volatile var progressSnapshot: String = "لم يبدأ نقل ملف بعد."
            internal set
        @Volatile var isReceiverActive: Boolean = false
            internal set
        @Volatile var isSenderActive: Boolean = false
            internal set

        private const val CHANNEL_ID = "torn_file_transfers"
        private const val NOTIFICATION_ID = 43177
    }
}
