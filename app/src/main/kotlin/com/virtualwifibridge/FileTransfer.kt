package com.virtualwifibridge

import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import android.os.Environment
import android.os.Build
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.content.ContentValues
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.EOFException
import java.io.File
import java.io.FileInputStream
import java.io.RandomAccessFile
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

object FileTransferProtocol {
    const val MAGIC = "TORN-FILE-1"
    const val PORT = 43177
    const val MAX_FILE_BYTES = 10L * 1024L * 1024L * 1024L
    const val BUFFER_BYTES = 64 * 1024

    fun safeFileName(input: String): String {
        val leaf = input.substringAfterLast('/').substringAfterLast(92.toChar())
        val cleaned = leaf.filter { it.isLetterOrDigit() || it in " ._-()" }
            .trim().take(180)
        return if (cleaned.isBlank() || cleaned == "." || cleaned == "..") {
            "TORN-received-file"
        } else cleaned
    }

    fun validSha256(value: String): Boolean = value.matches(Regex("^[a-f0-9]{64}$"))
    fun validTransferSize(size: Long): Boolean = size in 0..MAX_FILE_BYTES
    fun validResumeOffset(offset: Long, size: Long): Boolean =
        validTransferSize(size) && offset in 0..size
}

class FileTransferServer(private val context: Context, private val localOverlayIp: String, private val expectedPeerIp: String) : AutoCloseable {
    interface Listener {
        fun onStatus(message: String)
        fun onProgress(completedBytes: Long, totalBytes: Long)
        fun onCompleted(location: String)
        fun onError(message: String)
    }

    private val running = AtomicBoolean(false)
    @Volatile private var server: ServerSocket? = null

    @Synchronized
    fun start(listener: Listener) {
        check(running.compareAndSet(false, true)) { "خدمة استقبال الملفات تعمل بالفعل." }
        try {
            val socket = ServerSocket()
            socket.reuseAddress = true
            socket.bind(InetSocketAddress(InetAddress.getByName(localOverlayIp), FileTransferProtocol.PORT), 4)
            server = socket
            thread(name = "torn-file-receiver", isDaemon = true) {
                listener.onStatus("الاستقبال جاهز على المنفذ " + FileTransferProtocol.PORT + ". اترك التطبيق مفتوحاً.")
                while (running.get()) {
                    try {
                        handle(socket.accept(), listener)
                    } catch (error: Exception) {
                        if (running.get()) listener.onError(error.message ?: "تعذر استقبال اتصال الملف.")
                    }
                }
            }
        } catch (error: Exception) {
            running.set(false)
            try { server?.close() } catch (_: Exception) { }
            server = null
            throw error
        }
    }

    private fun handle(socket: Socket, listener: Listener) {
        socket.use { peer ->
            require(peer.inetAddress.hostAddress == expectedPeerIp) { "رفض اتصالاً من عنوان ليس الجهاز المقترن." }
            peer.soTimeout = 120_000
            val input = DataInputStream(BufferedInputStream(peer.getInputStream()))
            val output = DataOutputStream(BufferedOutputStream(peer.getOutputStream()))
            val magic = input.readUTF()
            val name = FileTransferProtocol.safeFileName(input.readUTF())
            val size = input.readLong()
            val hash = input.readUTF()
            require(magic == FileTransferProtocol.MAGIC) { "بروتوكول نقل غير معروف." }
            require(FileTransferProtocol.validTransferSize(size)) { "حجم الملف يتجاوز الحد المسموح." }
            require(FileTransferProtocol.validSha256(hash)) { "بصمة الملف غير صالحة." }

            val directory = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
                ?: File(context.filesDir, "received")
            if (!directory.exists() && !directory.mkdirs()) error("تعذر إنشاء مجلد الملفات المستلمة.")
            val part = File(directory, hash + ".torn-part")
            if (part.exists() && part.length() > size && !part.delete()) {
                error("تعذر تنظيف ملف النقل الجزئي غير صالح.")
            }
            val offset = if (part.exists()) part.length() else 0L
            require(FileTransferProtocol.validResumeOffset(offset, size)) { "موضع استئناف غير صالح." }
            output.writeLong(offset)
            output.flush()
            listener.onStatus("استقبال " + name + " — استئناف من " + offset + " من " + size + " بايت.")

            RandomAccessFile(part, "rw").use { target ->
                target.seek(offset)
                var remaining = size - offset
                val buffer = ByteArray(FileTransferProtocol.BUFFER_BYTES)
                while (remaining > 0) {
                    val count = input.read(buffer, 0, minOf(buffer.size.toLong(), remaining).toInt())
                    if (count < 0) throw EOFException("انقطع الاتصال؛ سيُستأنف الملف عند إعادة المحاولة.")
                    target.write(buffer, 0, count)
                    remaining -= count
                    listener.onProgress(size - remaining, size)
                }
                target.fd.sync()
            }

            if (hashFile(part) != hash) {
                part.delete()
                output.writeBoolean(false)
                output.flush()
                error("فشلت مطابقة SHA-256؛ حُذف الملف غير السليم.")
            }

            val savedLocation = saveVerifiedFile(part, name, directory)
            output.writeBoolean(true)
            output.flush()
            listener.onCompleted(savedLocation)
        }
    }

    private fun saveVerifiedFile(part: File, name: String, fallbackDirectory: File): String {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val relativePath = Environment.DIRECTORY_DOWNLOADS + "/TORN/"
            val resolver = context.contentResolver
            val existingNames = mutableSetOf<String>()
            resolver.query(
                MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                arrayOf(MediaStore.MediaColumns.DISPLAY_NAME),
                "${MediaStore.MediaColumns.RELATIVE_PATH} = ?",
                arrayOf(relativePath),
                null
            )?.use { cursor ->
                val index = cursor.getColumnIndex(MediaStore.MediaColumns.DISPLAY_NAME)
                while (index >= 0 && cursor.moveToNext()) {
                    cursor.getString(index)?.let(existingNames::add)
                }
            }
            val finalName = uniqueName(name, existingNames)
            val values = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, finalName)
                put(MediaStore.MediaColumns.MIME_TYPE, java.net.URLConnection.guessContentTypeFromName(finalName)
                    ?: "application/octet-stream")
                put(MediaStore.MediaColumns.RELATIVE_PATH, relativePath)
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                ?: error("تعذر إنشاء الملف داخل مجلد التنزيلات العام.")
            try {
                resolver.openOutputStream(uri, "w")?.use { output ->
                    FileInputStream(part).use { input -> input.copyTo(output, FileTransferProtocol.BUFFER_BYTES) }
                } ?: error("تعذر فتح الملف النهائي للكتابة.")
                val publish = ContentValues().apply {
                    put(MediaStore.MediaColumns.IS_PENDING, 0)
                }
                check(resolver.update(uri, publish, null, null) > 0) {
                    "تعذر إظهار الملف داخل مجلد التنزيلات."
                }
                if (!part.delete()) part.deleteOnExit()
                return "Downloads/TORN/$finalName"
            } catch (error: Exception) {
                resolver.delete(uri, null, null)
                throw error
            }
        }

        val finalName = uniqueName(name, fallbackDirectory.listFiles()?.map { it.name }?.toSet().orEmpty())
        val destination = File(fallbackDirectory, finalName)
        if (!part.renameTo(destination)) {
            part.copyTo(destination, overwrite = false)
            part.delete()
        }
        return destination.absolutePath
    }

    private fun uniqueName(requested: String, existing: Set<String>): String {
        if (requested !in existing) return requested
        val dot = requested.lastIndexOf('.')
        val base = if (dot > 0) requested.substring(0, dot) else requested
        val extension = if (dot > 0) requested.substring(dot) else ""
        var index = 1
        var candidate: String
        do {
            candidate = "$base ($index)$extension"
            index++
        } while (candidate in existing)
        return candidate
    }

    override fun close() {
        running.set(false)
        try { server?.close() } catch (_: Exception) { }
        server = null
    }
}

object FileTransferClient {
    fun send(
        resolver: ContentResolver,
        uri: Uri,
        remoteIp: String,
        onStatus: (String) -> Unit = {},
        onProgress: (completedBytes: Long, totalBytes: Long) -> Unit = { _, _ -> }
    ): String {
        val metadata = queryMetadata(resolver, uri)
        require(FileTransferProtocol.validTransferSize(metadata.second)) {
            "تعذر تحديد حجم الملف أو أن حجمه يتجاوز 10 جيجابايت."
        }
        val digest = MessageDigest.getInstance("SHA-256")
        var counted = 0L
        resolver.openInputStream(uri)?.use { stream ->
            val buffer = ByteArray(FileTransferProtocol.BUFFER_BYTES)
            while (true) {
                val count = stream.read(buffer)
                if (count < 0) break
                digest.update(buffer, 0, count)
                counted += count
                require(counted <= FileTransferProtocol.MAX_FILE_BYTES) { "حجم الملف يتجاوز 10 جيجابايت." }
            }
        } ?: error("تعذر فتح الملف المحدد.")
        require(counted == metadata.second) { "تغير حجم الملف أثناء التجهيز؛ أعد اختياره." }
        val hash = digest.digest().joinToString("") { "%02x".format(it) }

        Socket().use { socket ->
            socket.tcpNoDelay = true
            socket.connect(InetSocketAddress(remoteIp, FileTransferProtocol.PORT), 10_000)
            socket.soTimeout = 120_000
            val output = DataOutputStream(BufferedOutputStream(socket.getOutputStream()))
            val input = DataInputStream(BufferedInputStream(socket.getInputStream()))
            output.writeUTF(FileTransferProtocol.MAGIC)
            output.writeUTF(FileTransferProtocol.safeFileName(metadata.first))
            output.writeLong(metadata.second)
            output.writeUTF(hash)
            output.flush()
            val offset = input.readLong()
            require(FileTransferProtocol.validResumeOffset(offset, metadata.second)) {
                "أرسل الجهاز المستقبل موضع استئناف غير صالح."
            }
            onStatus(if (offset == 0L) "بدأ إرسال الملف..." else "استكمال الإرسال من البايت " + offset + "...")
            resolver.openInputStream(uri)?.use { stream ->
                skipFully(stream, offset)
                val buffer = ByteArray(FileTransferProtocol.BUFFER_BYTES)
                var remaining = metadata.second - offset
                while (remaining > 0) {
                    val count = stream.read(buffer, 0, minOf(buffer.size.toLong(), remaining).toInt())
                    if (count < 0) throw EOFException("تغير الملف أو انتهى قبل اكتمال الإرسال.")
                    output.write(buffer, 0, count)
                    remaining -= count
                    onProgress(metadata.second - remaining, metadata.second)
                }
                output.flush()
            } ?: error("تعذر إعادة فتح الملف للإرسال.")
            if (!input.readBoolean()) error("رفض الجهاز المستقبل الملف بعد التحقق من بصمته.")
            return "اكتمل إرسال " + metadata.first + " (" + metadata.second + " بايت) والتحقق من SHA-256."
        }
    }

    private fun queryMetadata(resolver: ContentResolver, uri: Uri): Pair<String, Long> {
        var name = "TORN-file"
        var size = -1L
        resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)
            ?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val nameIndex = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    val sizeIndex = cursor.getColumnIndex(OpenableColumns.SIZE)
                    if (nameIndex >= 0) name = cursor.getString(nameIndex) ?: name
                    if (sizeIndex >= 0) size = cursor.getLong(sizeIndex)
                }
            }
        if (size < 0) {
            size = resolver.openInputStream(uri)?.use { stream ->
                val buffer = ByteArray(FileTransferProtocol.BUFFER_BYTES)
                var total = 0L
                while (true) {
                    val count = stream.read(buffer)
                    if (count < 0) break
                    total += count
                    require(total <= FileTransferProtocol.MAX_FILE_BYTES) { "حجم الملف يتجاوز 10 جيجابايت." }
                }
                total
            } ?: error("تعذر قراءة الملف.")
        }
        return FileTransferProtocol.safeFileName(name) to size
    }

    private fun skipFully(stream: java.io.InputStream, bytes: Long) {
        var remaining = bytes
        while (remaining > 0) {
            val skipped = stream.skip(remaining)
            if (skipped > 0) remaining -= skipped
            else {
                if (stream.read() < 0) throw EOFException("تعذر استئناف قراءة الملف.")
                remaining--
            }
        }
    }
}

private fun hashFile(file: File): String {
    val digest = MessageDigest.getInstance("SHA-256")
    FileInputStream(file).use { input ->
        val buffer = ByteArray(FileTransferProtocol.BUFFER_BYTES)
        while (true) {
            val count = input.read(buffer)
            if (count < 0) break
            digest.update(buffer, 0, count)
        }
    }
    return digest.digest().joinToString("") { "%02x".format(it) }
}
