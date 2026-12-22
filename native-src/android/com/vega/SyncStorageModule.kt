package com.vega

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.Uri
import android.os.BatteryManager
import android.os.ParcelFileDescriptor.AutoCloseOutputStream
import android.os.PowerManager
import android.os.StatFs
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.provider.Settings
import android.util.Base64
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import com.facebook.react.ReactApplication
import com.facebook.react.ReactInstanceEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import com.facebook.react.jstasks.HeadlessJsTaskEventListener
import com.facebook.react.modules.core.DeviceEventManagerModule
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.Call
import okhttp3.ConnectionSpec
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.RandomAccessFile
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import javax.net.ssl.HostnameVerifier
import javax.net.ssl.SSLContext
import javax.net.ssl.X509TrustManager

/** Device identity survives updates and is not copied with Android Auto Backup. */
class SyncStorageModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    private val writer = Executors.newSingleThreadExecutor()
    private val ioExecutor = Executors.newSingleThreadExecutor()
    private val chunkExecutor = Executors.newFixedThreadPool(2)
    private val pinnedClients = ConcurrentHashMap<String, OkHttpClient>()
    private val activeTransferCalls = ConcurrentHashMap<String, Call>()
    private val secureRandom = SecureRandom()
    private val lanServer by lazy {
        SyncLanServer(context) { requestId, method, path, bodyText ->
            runCatching {
                if (context.hasActiveReactInstance()) {
                    val map = Arguments.createMap()
                    map.putString("requestId", requestId)
                    map.putString("method", method)
                    map.putString("path", path)
                    map.putString("bodyText", bodyText)
                    context
                        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                        .emit("vegaSyncLanServerRequest", map)
                }
            }
        }
    }
    private var networkCallback: ConnectivityManager.NetworkCallback? = null
    private var powerReceiver: BroadcastReceiver? = null
    private var envListenerCount = 0

    companion object {
        private const val STAGING_DIR_NAME = "vega-sync-staging"
        private const val DISCOVERY_PORT = 47833
        private const val DISCOVERY_MAGIC = "VEGA_SYNC_DISCOVER_V2"
        private val pendingBackgroundResults = ConcurrentHashMap<String, Pair<CountDownLatch, String>>()

        fun registerBackgroundRun(runId: String): CountDownLatch {
            val latch = CountDownLatch(1)
            pendingBackgroundResults[runId] = Pair(latch, "retry")
            return latch
        }

        fun completeBackgroundRun(runId: String, outcome: String) {
            val existing = pendingBackgroundResults.remove(runId) ?: return
            pendingBackgroundResults[runId] = Pair(existing.first, outcome)
            existing.first.countDown()
        }

        fun consumeBackgroundOutcome(runId: String): String {
            return pendingBackgroundResults.remove(runId)?.second ?: "retry"
        }
        private const val HASH_BUFFER_BYTES = 128 * 1024
        private const val MAX_CHUNK_BYTES = 4 * 1024 * 1024
        private const val MAX_JSON_RESPONSE_BYTES = 2 * 1024 * 1024
        private const val MAX_PINNED_CLIENTS = 8
        private const val GCM_IV_LEN = 12
        private const val GCM_TAG_BITS = 128
        private const val GCM_TAG_BYTES = 16
        private val HEX_64_REGEX = Regex("^[0-9a-f]{64}$")
        private val MDNS_LOCAL_REGEX = Regex("^[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.local$")
        private const val MAX_COLLISION_ATTEMPTS = 999
        private const val SYNC_PERIODIC_WORK_NAME = "vega_sync_v2_periodic"
        private const val SYNC_DEFERRED_WORK_NAME = "vega_sync_v2_deferred"
        const val SYNC_HEADLESS_TASK = "VegaSyncV2Background"
    }

    override fun getName() = "VegaSyncStorage"

    private fun stagingDir(): File {
        val dir = File(context.filesDir, STAGING_DIR_NAME)
        if (!dir.exists() && !dir.mkdirs()) {
            throw IOException("Unable to create sync staging directory")
        }
        return dir
    }

    private fun assertInsideStaging(rawPath: String): File {
        val root = stagingDir().canonicalFile
        val target = File(rawPath).canonicalFile
        val rootPrefix = root.path.trimEnd(File.separatorChar) + File.separator
        if (!target.path.startsWith(rootPrefix)) {
            throw SecurityException("Staging path escapes sync staging directory")
        }
        return target
    }

    private fun sha256Hex(bytes: ByteArray): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
        return digest.joinToString("") { "%02x".format(it) }
    }

    private fun constantTimeAsciiEquals(a: String, b: String): Boolean =
        MessageDigest.isEqual(a.toByteArray(Charsets.US_ASCII), b.toByteArray(Charsets.US_ASCII))

    private fun hexToBytes(hex: String): ByteArray {
        val clean = hex.trim().lowercase()
        if (clean.length % 2 != 0) throw IllegalArgumentException("Invalid hex string")
        val out = ByteArray(clean.length / 2)
        for (i in out.indices) {
            out[i] = clean.substring(i * 2, i * 2 + 2).toInt(16).toByte()
        }
        return out
    }

    private fun decodeUriComponent(input: String): String {
        val bytes = input.toByteArray(Charsets.UTF_8)
        val out = ByteArrayOutputStream(bytes.size)
        var i = 0
        while (i < bytes.size) {
            val b = bytes[i].toInt() and 0xff
            if (b == '%'.code) {
                if (i + 2 >= bytes.size) throw IllegalArgumentException("Truncated percent escape")
                val hi = Character.digit(bytes[i + 1].toInt().toChar(), 16)
                val lo = Character.digit(bytes[i + 2].toInt().toChar(), 16)
                if (hi < 0 || lo < 0) throw IllegalArgumentException("Invalid percent escape")
                out.write((hi shl 4) or lo)
                i += 3
            } else {
                out.write(b)
                i += 1
            }
        }
        return out.toString(Charsets.UTF_8.name())
    }

    private fun isPrivateLanHost(rawHost: String): Boolean {
        val host = rawHost.trim().lowercase().removePrefix("[").removeSuffix("]")
        if (MDNS_LOCAL_REGEX.matches(host)) return true
        val ipv4 = host.split(".")
        if (ipv4.size == 4 && ipv4.all { it.toIntOrNull() in 0..255 }) {
            val a = ipv4[0].toInt()
            val b = ipv4[1].toInt()
            return a == 127 || a == 10 || (a == 172 && b in 16..31) || (a == 192 && b == 168)
        }
        val bareV6 = host.substringBefore('%')
        if (bareV6 == "::1") return true
        if (bareV6.contains(':')) {
            if (Regex("^f[cd][0-9a-f]{2}:").containsMatchIn(bareV6)) return true
            if (Regex("^fe[89ab][0-9a-f]:").containsMatchIn(bareV6)) return true
        }
        return false
    }

    private fun validatePrivateHttpsUrl(rawUrl: String): String {
        val parsed = rawUrl.trim().toHttpUrl()
        if (parsed.scheme != "https") {
            throw SecurityException("LAN sync requires https:// endpoints")
        }
        if (parsed.username.isNotEmpty() || parsed.password.isNotEmpty()) {
            throw SecurityException("LAN sync endpoint must not include credentials")
        }
        if (parsed.query != null || parsed.fragment != null) {
            throw SecurityException("LAN sync URL must not include query or fragment")
        }
        if (!isPrivateLanHost(parsed.host)) {
            throw SecurityException("LAN sync host is not a private LAN address")
        }
        if (!parsed.encodedPath.startsWith("/vega-sync/v2/")) {
            throw SecurityException("Disallowed LAN sync request path")
        }
        return parsed.toString()
    }

    private fun getOrCreatePinnedClient(pinHex: String): OkHttpClient {
        val normalized = pinHex.trim().lowercase()
        if (!HEX_64_REGEX.matches(normalized)) {
            throw SecurityException("TLS certificate pin must be 64 hexadecimal characters")
        }
        pinnedClients[normalized]?.let { return it }
        if (pinnedClients.size >= MAX_PINNED_CLIENTS) {
            pinnedClients.clear()
        }
        val trustManager = object : X509TrustManager {
            override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) {
                throw CertificateException("Client certificates are not supported")
            }

            override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) {
                if (chain.isNullOrEmpty()) {
                    throw CertificateException("Server presented no TLS certificate")
                }
                val leaf = chain[0]
                val actualPin = sha256Hex(leaf.encoded)
                if (!constantTimeAsciiEquals(actualPin, normalized)) {
                    throw CertificateException("TLS certificate pin mismatch")
                }
                leaf.checkValidity()
                leaf.verify(leaf.publicKey)
            }

            override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
        }
        val sslContext = SSLContext.getInstance("TLS")
        sslContext.init(null, arrayOf(trustManager), secureRandom)
        val client = OkHttpClient.Builder()
            .sslSocketFactory(sslContext.socketFactory, trustManager)
            .hostnameVerifier(HostnameVerifier { _, _ -> true })
            .connectionSpecs(listOf(ConnectionSpec.MODERN_TLS))
            .followRedirects(false)
            .followSslRedirects(false)
            .retryOnConnectionFailure(false)
            .build()
        return pinnedClients.putIfAbsent(normalized, client) ?: client
    }

    private fun readBoundedStream(input: InputStream, maxBytes: Int): ByteArray {
        val out = ByteArrayOutputStream()
        val buf = ByteArray(16 * 1024)
        var total = 0
        while (true) {
            val n = input.read(buf)
            if (n < 0) break
            total += n
            if (total > maxBytes) {
                throw IOException("Response exceeds maximum allowed size")
            }
            out.write(buf, 0, n)
        }
        return out.toByteArray()
    }

    private fun readBytesAtOffset(uriOrPath: String, start: Long, len: Int): ByteArray {
        val out = ByteArray(len)
        var filled = 0
        if (uriOrPath.startsWith("content://")) {
            val descriptor = context.contentResolver.openFileDescriptor(Uri.parse(uriOrPath), "r")
                ?: throw IOException("Unable to open content URI")
            descriptor.use { pfd ->
                FileInputStream(pfd.fileDescriptor).use { input ->
                    val channel = input.channel
                    try {
                        channel.position(start)
                        while (filled < len) {
                            val n = input.read(out, filled, len - filled)
                            if (n < 0) throw IOException("Unexpected end of file")
                            filled += n
                        }
                    } catch (_: Exception) {
                        var skipped = 0L
                        filled = 0
                        openInputStream(uriOrPath).use { stream ->
                            while (skipped < start) {
                                val s = stream.skip(start - skipped)
                                if (s <= 0) {
                                    if (stream.read() < 0) throw IOException("Offset past end of file")
                                    skipped += 1
                                } else {
                                    skipped += s
                                }
                            }
                            while (filled < len) {
                                val n = stream.read(out, filled, len - filled)
                                if (n < 0) throw IOException("Unexpected end of file")
                                filled += n
                            }
                        }
                    }
                }
            }
        } else {
            val cleanPath = if (uriOrPath.startsWith("file://")) {
                Uri.parse(uriOrPath).path ?: throw IOException("Invalid file URI")
            } else {
                uriOrPath
            }
            RandomAccessFile(File(cleanPath), "r").use { raf ->
                raf.seek(start)
                raf.readFully(out)
            }
        }
        return out
    }

    private fun aesGcmSealFrame(keyBytes: ByteArray, aad: ByteArray, plaintext: ByteArray): ByteArray {
        val iv = ByteArray(GCM_IV_LEN)
        secureRandom.nextBytes(iv)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(keyBytes, "AES"), GCMParameterSpec(GCM_TAG_BITS, iv))
        cipher.updateAAD(aad)
        val ciphertext = cipher.doFinal(plaintext)
        val frame = ByteArray(GCM_IV_LEN + ciphertext.size)
        System.arraycopy(iv, 0, frame, 0, GCM_IV_LEN)
        System.arraycopy(ciphertext, 0, frame, GCM_IV_LEN, ciphertext.size)
        return frame
    }

    private fun aesGcmOpenFrame(keyBytes: ByteArray, aad: ByteArray, frame: ByteArray): ByteArray {
        if (frame.size < GCM_IV_LEN + GCM_TAG_BYTES) {
            throw IOException("Binary frame too short")
        }
        val iv = frame.copyOfRange(0, GCM_IV_LEN)
        val ciphertext = frame.copyOfRange(GCM_IV_LEN, frame.size)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(keyBytes, "AES"), GCMParameterSpec(GCM_TAG_BITS, iv))
        cipher.updateAAD(aad)
        return cipher.doFinal(ciphertext)
    }

    private fun openInputStream(uriOrPath: String) =
        if (uriOrPath.startsWith("content://")) {
            context.contentResolver.openInputStream(Uri.parse(uriOrPath))
                ?: throw IOException("Unable to open content URI")
        } else {
            val cleanPath = if (uriOrPath.startsWith("file://")) {
                Uri.parse(uriOrPath).path ?: throw IOException("Invalid file URI")
            } else {
                uriOrPath
            }
            FileInputStream(File(cleanPath))
        }

    private fun sanitizeSegment(raw: String, fallback: String): String {
        val cleaned = raw
            .replace(Regex("[\\\\/:*?\"<>|\\u0000-\\u001f]"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()
            .trimEnd('.', ' ')
        return if (cleaned.isEmpty() || cleaned == "." || cleaned == "..") fallback else cleaned
    }

    private fun splitNameAndExt(fileName: String): Pair<String, String> {
        val safe = sanitizeSegment(fileName, "media.mp4")
        val dot = safe.lastIndexOf('.')
        return if (dot > 0 && dot < safe.length - 1) {
            safe.substring(0, dot) to safe.substring(dot + 1)
        } else {
            safe to ""
        }
    }

    private fun listSafChildren(treeUri: Uri, parentDocId: String): List<Pair<String, String>> {
        val children = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId)
        val out = mutableListOf<Pair<String, String>>()
        val cursor = context.contentResolver.query(
            children,
            arrayOf(
                DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            ),
            null,
            null,
            null,
        ) ?: throw IOException("Unable to list SAF folder")
        cursor.use {
            while (it.moveToNext()) {
                val id = it.getString(0) ?: continue
                val name = it.getString(1) ?: continue
                out.add(id to name)
            }
        }
        return out
    }

    private fun pickUniqueName(existingNames: Set<String>, desired: String): String {
        if (!existingNames.contains(desired)) return desired
        val (stem, ext) = splitNameAndExt(desired)
        for (i in 1..MAX_COLLISION_ATTEMPTS) {
            val candidate = if (ext.isEmpty()) "${stem}_$i" else "${stem}_$i.$ext"
            if (!existingNames.contains(candidate)) return candidate
        }
        throw IOException("Too many filename collisions in destination folder")
    }

    override fun getConstants(): Map<String, Any> {
        val androidId = Settings.Secure.getString(context.contentResolver, Settings.Secure.ANDROID_ID)
        if (androidId.isNullOrBlank()) return emptyMap()
        // Publish a namespaced UUID rather than the underlying Android identifier.
        val id = UUID.nameUUIDFromBytes(("vega-sync:" + context.packageName + ":" + androidId).toByteArray(Charsets.UTF_8)).toString()
        return mapOf("deviceId" to id)
    }

    @ReactMethod
    fun listDirectory(uri: String, promise: Promise) {
        writer.execute {
            try {
                val parent = Uri.parse(uri)
                // Tree URIs and nested document URIs can have different ids.
                // DocumentFile.fromTreeUri would list the tree root for both.
                val id = if (DocumentsContract.isDocumentUri(context, parent)) {
                    DocumentsContract.getDocumentId(parent)
                } else {
                    DocumentsContract.getTreeDocumentId(parent)
                }
                val children = DocumentsContract.buildChildDocumentsUriUsingTree(parent, id)
                val result = Arguments.createArray()
                val columns = arrayOf(
                    DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                    DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                    DocumentsContract.Document.COLUMN_MIME_TYPE,
                )
                val cursor = context.contentResolver.query(children, columns, null, null, null)
                    ?: throw java.io.IOException("Unable to list sync directory")
                cursor.use {
                    // Some cloud providers return an incomplete listing while loading.
                    // It must never be mistaken for an absent directory or manifest.
                    if (it.extras.getBoolean(DocumentsContract.EXTRA_LOADING, false)) {
                        throw java.io.IOException("Sync directory is still loading; retry later")
                    }
                    while (it.moveToNext()) {
                        val entry = Arguments.createMap()
                        entry.putString("uri", DocumentsContract.buildDocumentUriUsingTree(parent, it.getString(0)).toString())
                        entry.putString("name", it.getString(1))
                        entry.putBoolean("isDirectory", it.getString(2) == DocumentsContract.Document.MIME_TYPE_DIR)
                        result.pushMap(entry)
                    }
                }
                promise.resolve(result)
            } catch (error: Exception) {
                promise.reject("SYNC_LIST_FAILED", "Unable to read sync directory", error)
            }
        }
    }

    @ReactMethod
    fun createDocument(uri: String, name: String, directory: Boolean, promise: Promise) {
        writer.execute {
            try {
                val parent = Uri.parse(uri)
                val id = if (DocumentsContract.isDocumentUri(context, parent)) {
                    DocumentsContract.getDocumentId(parent)
                } else {
                    DocumentsContract.getTreeDocumentId(parent)
                }
                val document = DocumentsContract.buildDocumentUriUsingTree(parent, id)
                val mime = if (directory) DocumentsContract.Document.MIME_TYPE_DIR else "application/json"
                val created = DocumentsContract.createDocument(context.contentResolver, document, mime, name)
                    ?: throw java.io.IOException("Unable to create sync document")
                promise.resolve(created.toString())
            } catch (error: Exception) {
                promise.reject("SYNC_CREATE_FAILED", "Unable to create sync document", error)
            }
        }
    }

    @ReactMethod
    fun readManifest(uri: String, promise: Promise) {
        writer.execute {
            try {
                val input = context.contentResolver.openInputStream(Uri.parse(uri))
                    ?: throw java.io.IOException("Unable to open sync document")
                val content = input.bufferedReader(Charsets.UTF_8).use { it.readText() }
                promise.resolve(content)
            } catch (error: Exception) {
                promise.reject("SYNC_READ_FAILED", "Unable to read sync manifest", error)
            }
        }
    }

    @ReactMethod
    fun writeManifest(uri: String, content: String, promise: Promise) {
        writer.execute {
            try {
                val bytes = content.toByteArray(Charsets.UTF_8)
                val descriptor = context.contentResolver.openFileDescriptor(Uri.parse(uri), "rwt")
                    ?: throw java.io.IOException("Unable to open sync document")
                AutoCloseOutputStream(descriptor).use { output ->
                    // SAF's plain 'w' mode need not truncate, leaving old JSON at the end.
                    output.channel.truncate(0)
                    output.write(bytes)
                    output.flush()
                    output.channel.truncate(bytes.size.toLong())
                }
                promise.resolve(null)
            } catch (error: Exception) {
                promise.reject("SYNC_WRITE_FAILED", "Unable to replace sync manifest", error)
            }
        }
    }

    @ReactMethod
    fun getStagingDirectory(promise: Promise) {
        ioExecutor.execute {
            try {
                promise.resolve(stagingDir().absolutePath)
            } catch (error: Exception) {
                promise.reject("SYNC_STAGING_FAILED", error.message, error)
            }
        }
    }

    @ReactMethod
    fun statFile(uriOrPath: String, promise: Promise) {
        ioExecutor.execute {
            try {
                val map = Arguments.createMap()
                if (uriOrPath.startsWith("content://")) {
                    val uri = Uri.parse(uriOrPath)
                    val cursor = context.contentResolver.query(
                        uri,
                        arrayOf(OpenableColumns.SIZE, DocumentsContract.Document.COLUMN_LAST_MODIFIED),
                        null,
                        null,
                        null,
                    )
                    var exists = false
                    var size = 0L
                    var modifiedMs = 0L
                    cursor?.use {
                        if (it.moveToFirst()) {
                            exists = true
                            val sizeIdx = it.getColumnIndex(OpenableColumns.SIZE)
                            if (sizeIdx >= 0 && !it.isNull(sizeIdx)) size = it.getLong(sizeIdx)
                            val modIdx = it.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED)
                            if (modIdx >= 0 && !it.isNull(modIdx)) modifiedMs = it.getLong(modIdx)
                        }
                    }
                    if (exists && size == 0L) {
                        context.contentResolver.openAssetFileDescriptor(uri, "r")?.use { afd ->
                            if (afd.length >= 0L) size = afd.length
                        }
                    }
                    map.putBoolean("exists", exists)
                    map.putDouble("size", size.toDouble())
                    map.putDouble("modifiedMs", modifiedMs.toDouble())
                } else {
                    val cleanPath = if (uriOrPath.startsWith("file://")) {
                        Uri.parse(uriOrPath).path ?: ""
                    } else {
                        uriOrPath
                    }
                    val f = File(cleanPath)
                    val exists = f.exists() && f.isFile
                    map.putBoolean("exists", exists)
                    map.putDouble("size", if (exists) f.length().toDouble() else 0.0)
                    map.putDouble("modifiedMs", if (exists) f.lastModified().toDouble() else 0.0)
                }
                promise.resolve(map)
            } catch (error: Exception) {
                val map = Arguments.createMap()
                map.putBoolean("exists", false)
                map.putDouble("size", 0.0)
                map.putDouble("modifiedMs", 0.0)
                promise.resolve(map)
            }
        }
    }

    @ReactMethod
    fun sha256File(uriOrPath: String, promise: Promise) {
        ioExecutor.execute {
            try {
                val digest = MessageDigest.getInstance("SHA-256")
                val buf = ByteArray(HASH_BUFFER_BYTES)
                var total = 0L
                openInputStream(uriOrPath).use { input ->
                    while (true) {
                        val read = input.read(buf)
                        if (read <= 0) break
                        digest.update(buf, 0, read)
                        total += read
                    }
                }
                val result = Arguments.createMap()
                result.putString("sha256", digest.digest().joinToString("") { "%02x".format(it) })
                result.putDouble("size", total.toDouble())
                promise.resolve(result)
            } catch (error: Exception) {
                promise.reject("SYNC_HASH_FAILED", error.message, error)
            }
        }
    }

    @ReactMethod
    fun readFileChunk(uriOrPath: String, offset: Double, length: Double, promise: Promise) {
        ioExecutor.execute {
            try {
                val start = offset.toLong()
                val len = length.toInt()
                if (start < 0L || len <= 0 || len > MAX_CHUNK_BYTES) {
                    throw IllegalArgumentException("Invalid chunk range")
                }
                val out = readBytesAtOffset(uriOrPath, start, len)
                promise.resolve(Base64.encodeToString(out, Base64.NO_WRAP))
            } catch (error: Exception) {
                promise.reject("SYNC_CHUNK_READ_FAILED", error.message, error)
            }
        }
    }

    @ReactMethod
    fun writeStagingChunk(stagingPath: String, offset: Double, base64Data: String, promise: Promise) {
        ioExecutor.execute {
            try {
                val target = assertInsideStaging(stagingPath)
                val start = offset.toLong()
                val bytes = Base64.decode(base64Data, Base64.DEFAULT)
                if (start < 0L || bytes.isEmpty() || bytes.size > MAX_CHUNK_BYTES) {
                    throw IllegalArgumentException("Invalid staging chunk")
                }
                target.parentFile?.mkdirs()
                RandomAccessFile(target, "rw").use { raf ->
                    raf.seek(start)
                    raf.write(bytes)
                    raf.fd.sync()
                }
                promise.resolve(bytes.size.toDouble())
            } catch (error: Exception) {
                promise.reject("SYNC_CHUNK_WRITE_FAILED", error.message, error)
            }
        }
    }

    @ReactMethod
    fun finalizeStagedFile(
        stagingPath: String,
        destinationKind: String,
        destinationParent: String,
        relativeDirs: ReadableArray,
        fileName: String,
        mimeType: String,
        expectedSha256: String,
        expectedSize: Double,
        promise: Promise,
    ) {
        ioExecutor.execute {
            var createdSafUri: Uri? = null
            try {
                val part = assertInsideStaging(stagingPath)
                if (!part.isFile) throw IOException("Staged transfer file missing")
                val wantSize = expectedSize.toLong()
                if (part.length() != wantSize) {
                    throw IOException("Staged file size mismatch")
                }
                val expectedLower = expectedSha256.trim().lowercase()
                val partDigest = MessageDigest.getInstance("SHA-256")
                val buf = ByteArray(HASH_BUFFER_BYTES)
                FileInputStream(part).use { input ->
                    while (true) {
                        val n = input.read(buf)
                        if (n <= 0) break
                        partDigest.update(buf, 0, n)
                    }
                }
                val actualPartSha = partDigest.digest().joinToString("") { "%02x".format(it) }
                if (actualPartSha != expectedLower) {
                    throw IOException("Staged file SHA-256 mismatch")
                }

                val safeDirs = mutableListOf<String>()
                for (i in 0 until relativeDirs.size()) {
                    val seg = relativeDirs.getString(i) ?: continue
                    if (seg.isNotBlank()) safeDirs.add(sanitizeSegment(seg, "Vega"))
                }
                val safeFileName = sanitizeSegment(fileName, "media.mp4")

                val finalUri: String
                val finalDisplayName: String
                if (destinationKind == "saf") {
                    val treeUri = Uri.parse(destinationParent)
                    var currentDocId = if (DocumentsContract.isDocumentUri(context, treeUri)) {
                        DocumentsContract.getDocumentId(treeUri)
                    } else {
                        DocumentsContract.getTreeDocumentId(treeUri)
                    }
                    for (dirName in safeDirs) {
                        val children = listSafChildren(treeUri, currentDocId)
                        val existing = children.firstOrNull { it.second == dirName }
                        if (existing != null) {
                            currentDocId = existing.first
                        } else {
                            val parentDocUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, currentDocId)
                            val createdDir = DocumentsContract.createDocument(
                                context.contentResolver,
                                parentDocUri,
                                DocumentsContract.Document.MIME_TYPE_DIR,
                                dirName,
                            ) ?: throw IOException("Unable to create SAF subfolder")
                            currentDocId = DocumentsContract.getDocumentId(createdDir)
                        }
                    }
                    val existingNames = listSafChildren(treeUri, currentDocId).map { it.second }.toSet()
                    finalDisplayName = pickUniqueName(existingNames, safeFileName)
                    val targetParentDoc = DocumentsContract.buildDocumentUriUsingTree(treeUri, currentDocId)
                    val created = DocumentsContract.createDocument(
                        context.contentResolver,
                        targetParentDoc,
                        mimeType.ifBlank { "application/octet-stream" },
                        finalDisplayName,
                    ) ?: throw IOException("Unable to create destination SAF document")
                    createdSafUri = created

                    val outStream = context.contentResolver.openOutputStream(created, "w")
                        ?: throw IOException("Unable to open destination SAF document")
                    FileInputStream(part).use { input ->
                        outStream.use { output ->
                            while (true) {
                                val n = input.read(buf)
                                if (n <= 0) break
                                output.write(buf, 0, n)
                            }
                            output.flush()
                        }
                    }
                    val verifyDigest = MessageDigest.getInstance("SHA-256")
                    var copiedSize = 0L
                    val verifyInput = context.contentResolver.openInputStream(created)
                        ?: throw IOException("Unable to verify copied SAF document")
                    verifyInput.use { input ->
                        while (true) {
                            val n = input.read(buf)
                            if (n <= 0) break
                            verifyDigest.update(buf, 0, n)
                            copiedSize += n
                        }
                    }
                    val verifySha = verifyDigest.digest().joinToString("") { "%02x".format(it) }
                    if (copiedSize != wantSize || verifySha != expectedLower) {
                        throw IOException("Destination SAF file verification failed")
                    }
                    finalUri = created.toString()
                    createdSafUri = null
                } else {
                    var targetDir = File(destinationParent)
                    for (dirName in safeDirs) {
                        targetDir = File(targetDir, dirName)
                    }
                    if (!targetDir.exists() && !targetDir.mkdirs()) {
                        throw IOException("Unable to create destination directory")
                    }
                    val existingNames = targetDir.list()?.toSet() ?: emptySet()
                    finalDisplayName = pickUniqueName(existingNames, safeFileName)
                    val destFile = File(targetDir, finalDisplayName)
                    if (!part.renameTo(destFile)) {
                        FileInputStream(part).use { input ->
                            FileOutputStream(destFile).use { output ->
                                while (true) {
                                    val n = input.read(buf)
                                    if (n <= 0) break
                                    output.write(buf, 0, n)
                                }
                                output.fd.sync()
                            }
                        }
                        val verifyDigest = MessageDigest.getInstance("SHA-256")
                        var copiedSize = 0L
                        FileInputStream(destFile).use { input ->
                            while (true) {
                                val n = input.read(buf)
                                if (n <= 0) break
                                verifyDigest.update(buf, 0, n)
                                copiedSize += n
                            }
                        }
                        val verifySha = verifyDigest.digest().joinToString("") { "%02x".format(it) }
                        if (copiedSize != wantSize || verifySha != expectedLower) {
                            destFile.delete()
                            throw IOException("Final destination file verification failed")
                        }
                    }
                    finalUri = destFile.absolutePath
                }

                if (part.exists()) {
                    part.delete()
                }
                val res = Arguments.createMap()
                res.putString("uri", finalUri)
                res.putString("displayFileName", finalDisplayName)
                res.putDouble("size", wantSize.toDouble())
                res.putString("sha256", expectedLower)
                promise.resolve(res)
            } catch (error: Exception) {
                if (createdSafUri != null) {
                    runCatching { DocumentsContract.deleteDocument(context.contentResolver, createdSafUri) }
                }
                promise.reject("SYNC_FINALIZE_FAILED", error.message, error)
            }
        }
    }

    @ReactMethod
    fun deleteStagingFile(stagingPath: String, promise: Promise) {
        ioExecutor.execute {
            try {
                val target = assertInsideStaging(stagingPath)
                if (target.exists() && target.isFile) {
                    target.delete()
                }
                promise.resolve(null)
            } catch (error: Exception) {
                promise.reject("SYNC_DELETE_STAGING_FAILED", error.message, error)
            }
        }
    }

    @ReactMethod
    fun getAvailableStorageBytes(destPathOrUri: String?, promise: Promise) {
        ioExecutor.execute {
            try {
                val targetPath = when {
                    destPathOrUri.isNullOrBlank() -> context.filesDir.absolutePath
                    destPathOrUri.startsWith("content://") -> {
                        val ext = context.getExternalFilesDir(null)
                        (ext ?: context.filesDir).absolutePath
                    }
                    destPathOrUri.startsWith("file://") -> {
                        val stripped = Uri.parse(destPathOrUri).path ?: context.filesDir.absolutePath
                        if (File(stripped).exists()) stripped else File(stripped).parent ?: context.filesDir.absolutePath
                    }
                    else -> {
                        val f = File(destPathOrUri)
                        if (f.exists()) f.absolutePath else f.parent ?: context.filesDir.absolutePath
                    }
                }
                val stat = StatFs(targetPath)
                promise.resolve(stat.availableBytes.toDouble())
            } catch (_: Exception) {
                try {
                    val stat = StatFs(context.filesDir.absolutePath)
                    promise.resolve(stat.availableBytes.toDouble())
                } catch (_: Exception) {
                    promise.resolve(0.0)
                }
            }
        }
    }

    private fun readTransportStateMap(): com.facebook.react.bridge.WritableMap {
        val result = Arguments.createMap()
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        val active = cm?.activeNetwork
        val caps = active?.let { cm.getNetworkCapabilities(it) }
        if (caps == null) {
            result.putBoolean("connected", false)
            result.putString("interfaceKind", "none")
            result.putBoolean("isMetered", true)
            result.putBoolean("isRoaming", false)
            result.putBoolean("hasInternet", false)
            result.putBoolean("isVpn", false)
            result.putBoolean("isRoamingUnknown", false)
            return result
        }
        val hasWifi = caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
        val hasEthernet = caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
        val hasCellular = caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)
        val hasVpn = caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
        val hasInternet = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        val connected = hasWifi || hasEthernet || hasInternet
        if (!connected) {
            result.putBoolean("connected", false)
            result.putString("interfaceKind", "none")
            result.putBoolean("isMetered", true)
            result.putBoolean("isRoaming", false)
            result.putBoolean("hasInternet", false)
            result.putBoolean("isVpn", hasVpn)
            result.putBoolean("isRoamingUnknown", false)
            return result
        }
        val interfaceKind = when {
            hasWifi -> "wifi"
            hasEthernet -> "ethernet"
            hasCellular -> "cellular"
            else -> "other"
        }
        val isMetered = !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) ||
            (cm.isActiveNetworkMetered)
        val isRoaming = !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_ROAMING)
        result.putBoolean("connected", true)
        result.putString("interfaceKind", interfaceKind)
        result.putBoolean("isMetered", isMetered)
        result.putBoolean("isRoaming", isRoaming)
        result.putBoolean("hasInternet", hasInternet)
        result.putBoolean("isVpn", hasVpn)
        result.putBoolean("isRoamingUnknown", false)
        return result
    }

    private fun emitEnvironmentChanged() {
        runCatching {
            if (context.hasActiveReactInstance()) {
                context
                    .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                    .emit("vegaSyncEnvironmentChanged", Arguments.createMap())
            }
        }
    }

    private fun registerEnvironmentMonitors() {
        if (networkCallback != null) return
        runCatching {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            if (cm != null) {
                val cb = object : ConnectivityManager.NetworkCallback() {
                    override fun onAvailable(network: Network) = emitEnvironmentChanged()
                    override fun onLost(network: Network) = emitEnvironmentChanged()
                    override fun onCapabilitiesChanged(network: Network, networkCapabilities: NetworkCapabilities) = emitEnvironmentChanged()
                }
                cm.registerNetworkCallback(NetworkRequest.Builder().build(), cb)
                networkCallback = cb
            }
        }
        runCatching {
            val receiver = object : BroadcastReceiver() {
                override fun onReceive(ctx: Context?, intent: Intent?) = emitEnvironmentChanged()
            }
            val filter = IntentFilter().apply {
                addAction(Intent.ACTION_POWER_CONNECTED)
                addAction(Intent.ACTION_POWER_DISCONNECTED)
                addAction(PowerManager.ACTION_POWER_SAVE_MODE_CHANGED)
            }
            context.registerReceiver(receiver, filter)
            powerReceiver = receiver
        }
    }

    private fun unregisterEnvironmentMonitors() {
        networkCallback?.let { cb ->
            runCatching {
                val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
                cm?.unregisterNetworkCallback(cb)
            }
        }
        networkCallback = null
        powerReceiver?.let { receiver ->
            runCatching { context.unregisterReceiver(receiver) }
        }
        powerReceiver = null
    }

    @ReactMethod
    fun addListener(eventName: String) {
        if (eventName == "vegaSyncEnvironmentChanged") {
            envListenerCount += 1
            registerEnvironmentMonitors()
        }
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        envListenerCount = (envListenerCount - count).coerceAtLeast(0)
        if (envListenerCount == 0) {
            unregisterEnvironmentMonitors()
        }
    }

    @ReactMethod
    fun discoverLanSyncPeers(timeoutMs: Int, promise: Promise) {
        ioExecutor.execute {
            val results = Arguments.createArray()
            val seen = HashSet<String>()
            var socket: DatagramSocket? = null
            try {
                socket = DatagramSocket()
                socket.broadcast = true
                socket.soTimeout = 300
                val payload = DISCOVERY_MAGIC.toByteArray(Charsets.UTF_8)
                val broadcastAddr = InetAddress.getByName("255.255.255.255")
                socket.send(DatagramPacket(payload, payload.size, broadcastAddr, DISCOVERY_PORT))
                val deadline = System.currentTimeMillis() + timeoutMs.coerceIn(300, 5000).toLong()
                val buf = ByteArray(4096)
                while (System.currentTimeMillis() < deadline) {
                    try {
                        val pkt = DatagramPacket(buf, buf.size)
                        socket.receive(pkt)
                        val json = JSONObject(String(pkt.data, pkt.offset, pkt.length, Charsets.UTF_8))
                        if (json.optString("service") != "vega-sync-v2") continue
                        val devId = json.optString("deviceId")
                        if (devId.isBlank() || !seen.add(devId)) continue
                        val map = Arguments.createMap()
                        map.putString("deviceId", devId)
                        map.putString("displayName", json.optString("displayName"))
                        val eps = Arguments.createArray()
                        val arr = json.optJSONArray("endpoints")
                        if (arr != null) {
                            for (i in 0 until arr.length()) {
                                val ep = arr.optString(i)
                                if (ep.isNotBlank()) eps.pushString(ep)
                            }
                        }
                        map.putArray("endpoints", eps)
                        results.pushMap(map)
                    } catch (_: Exception) {
                        // Timeout slice expired; continue until deadline.
                    }
                }
                promise.resolve(results)
            } catch (_: Exception) {
                promise.resolve(results)
            } finally {
                runCatching { socket?.close() }
            }
        }
    }

    @ReactMethod
    fun reportBackgroundSyncResult(runId: String, outcome: String, error: String?) {
        if (runId.isBlank()) return
        val normalized = when (outcome) {
            "ok", "skipped" -> "ok"
            else -> "retry"
        }
        completeBackgroundRun(runId, normalized)
    }

    @ReactMethod
    fun getNetworkTransportState(promise: Promise) {
        try {
            promise.resolve(readTransportStateMap())
        } catch (_: Exception) {
            val fallback = Arguments.createMap()
            fallback.putBoolean("connected", false)
            fallback.putString("interfaceKind", "none")
            fallback.putBoolean("isMetered", true)
            fallback.putBoolean("isRoaming", false)
            fallback.putBoolean("hasInternet", false)
            fallback.putBoolean("isVpn", false)
            fallback.putBoolean("isRoamingUnknown", false)
            promise.resolve(fallback)
        }
    }

    @ReactMethod
    fun getBatteryState(promise: Promise) {
        try {
            val intent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
            val status = intent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
            val plugged = intent?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0
            val isCharging = status == BatteryManager.BATTERY_STATUS_CHARGING ||
                status == BatteryManager.BATTERY_STATUS_FULL ||
                plugged != 0
            val level = intent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
            val scale = intent?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
            val pm = context.applicationContext.getSystemService(Context.POWER_SERVICE) as? PowerManager
            val isPowerSaveMode = pm?.isPowerSaveMode == true
            val result = Arguments.createMap()
            result.putBoolean("isCharging", isCharging)
            if (level >= 0 && scale > 0) {
                result.putDouble("batteryLevel", level.toDouble() / scale.toDouble())
            } else {
                result.putNull("batteryLevel")
            }
            result.putBoolean("isPowerSaveMode", isPowerSaveMode)
            promise.resolve(result)
        } catch (_: Exception) {
            val fallback = Arguments.createMap()
            fallback.putBoolean("isCharging", false)
            fallback.putNull("batteryLevel")
            fallback.putBoolean("isPowerSaveMode", false)
            promise.resolve(fallback)
        }
    }

    private fun buildSyncConstraints(requireUnmetered: Boolean, requireCharging: Boolean): Constraints =
        Constraints.Builder()
            .setRequiredNetworkType(if (requireUnmetered) NetworkType.UNMETERED else NetworkType.CONNECTED)
            .setRequiresCharging(requireCharging)
            .setRequiresStorageNotLow(true)
            .build()

    @ReactMethod
    fun scheduleBackgroundSync(
        intervalMinutes: Int,
        requireUnmetered: Boolean,
        requireCharging: Boolean,
        promise: Promise,
    ) {
        try {
            val workManager = WorkManager.getInstance(context.applicationContext)
            val request = PeriodicWorkRequestBuilder<VegaSyncWorker>(
                intervalMinutes.coerceAtLeast(15).toLong(),
                TimeUnit.MINUTES,
            )
                .setConstraints(buildSyncConstraints(requireUnmetered, requireCharging))
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.MINUTES)
                .build()
            val result = workManager.enqueueUniquePeriodicWork(
                SYNC_PERIODIC_WORK_NAME,
                ExistingPeriodicWorkPolicy.UPDATE,
                request,
            ).result
            result.addListener({
                try {
                    result.get()
                    promise.resolve(true)
                } catch (error: Exception) {
                    promise.reject("SYNC_SCHEDULE_FAILED", error.message, error)
                }
            }, context.mainExecutor)
        } catch (error: Throwable) {
            promise.reject("SYNC_SCHEDULE_FAILED", error.message, error)
        }
    }

    @ReactMethod
    fun scheduleDeferredRetry(
        delaySeconds: Int,
        requireUnmetered: Boolean,
        requireCharging: Boolean,
        promise: Promise,
    ) {
        try {
            val workManager = WorkManager.getInstance(context.applicationContext)
            val request = OneTimeWorkRequestBuilder<VegaSyncWorker>()
                .setInitialDelay(delaySeconds.coerceAtLeast(30).toLong(), TimeUnit.SECONDS)
                .setConstraints(buildSyncConstraints(requireUnmetered, requireCharging))
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.MINUTES)
                .build()
            val result = workManager.enqueueUniqueWork(
                SYNC_DEFERRED_WORK_NAME,
                ExistingWorkPolicy.REPLACE,
                request,
            ).result
            result.addListener({
                try {
                    result.get()
                    promise.resolve(true)
                } catch (error: Exception) {
                    promise.reject("SYNC_RETRY_SCHEDULE_FAILED", error.message, error)
                }
            }, context.mainExecutor)
        } catch (error: Throwable) {
            promise.reject("SYNC_RETRY_SCHEDULE_FAILED", error.message, error)
        }
    }

    @ReactMethod
    fun cancelBackgroundSync(promise: Promise) {
        try {
            val workManager = WorkManager.getInstance(context.applicationContext)
            workManager.cancelUniqueWork(SYNC_PERIODIC_WORK_NAME)
            workManager.cancelUniqueWork(SYNC_DEFERRED_WORK_NAME)
            promise.resolve(true)
        } catch (error: Throwable) {
            promise.reject("SYNC_CANCEL_FAILED", error.message, error)
        }
    }

    @ReactMethod
    fun pinnedHttpsRequest(
        url: String,
        pinnedCertSha256: String,
        method: String,
        headersJson: String,
        bodyText: String?,
        timeoutMs: Double,
        promise: Promise,
    ) {
        chunkExecutor.execute {
            try {
                val safeUrl = validatePrivateHttpsUrl(url)
                val baseClient = getOrCreatePinnedClient(pinnedCertSha256)
                val tMs = timeoutMs.toLong().coerceIn(1_000L, 180_000L)
                val client = baseClient.newBuilder()
                    .connectTimeout(tMs, TimeUnit.MILLISECONDS)
                    .readTimeout(tMs, TimeUnit.MILLISECONDS)
                    .writeTimeout(tMs, TimeUnit.MILLISECONDS)
                    .callTimeout(tMs, TimeUnit.MILLISECONDS)
                    .build()
                val reqBuilder = Request.Builder().url(safeUrl)
                val upperMethod = method.trim().uppercase()
                if (upperMethod == "GET") {
                    reqBuilder.get()
                } else if (upperMethod == "POST") {
                    val mediaType = "application/json; charset=utf-8".toMediaType()
                    reqBuilder.post((bodyText ?: "").toByteArray(Charsets.UTF_8).toRequestBody(mediaType))
                } else {
                    throw IllegalArgumentException("Unsupported method: $method")
                }
                if (headersJson.isNotBlank()) {
                    val obj = JSONObject(headersJson)
                    val keys = obj.keys()
                    while (keys.hasNext()) {
                        val k = keys.next()
                        if (!k.equals("content-type", ignoreCase = true)) {
                            reqBuilder.header(k, obj.optString(k, ""))
                        }
                    }
                }
                client.newCall(reqBuilder.build()).execute().use { resp ->
                    val rawBody = resp.body?.byteStream()?.use { stream ->
                        readBoundedStream(stream, MAX_JSON_RESPONSE_BYTES)
                    } ?: ByteArray(0)
                    val result = Arguments.createMap()
                    result.putInt("status", resp.code)
                    result.putString("body", String(rawBody, Charsets.UTF_8))
                    val hdrMap = Arguments.createMap()
                    for (name in resp.headers.names()) {
                        resp.header(name)?.let { hdrMap.putString(name.lowercase(), it) }
                    }
                    result.putMap("headers", hdrMap)
                    promise.resolve(result)
                }
            } catch (error: Exception) {
                promise.reject("SYNC_TLS_REQUEST_FAILED", error.message, error)
            }
        }
    }

    @ReactMethod
    fun downloadChunkToStaging(
        url: String,
        pinnedCertSha256: String,
        transferId: String,
        sessionId: String,
        seq: Double,
        sessionKeyHex: String,
        mediaKey: String,
        expectedDigestSha256: String,
        offset: Double,
        length: Double,
        requestEnvelopeJson: String,
        stagingPath: String,
        timeoutMs: Double,
        promise: Promise,
    ) {
        chunkExecutor.execute {
            var registeredCall: Call? = null
            try {
                val safeUrl = validatePrivateHttpsUrl(url)
                val target = assertInsideStaging(stagingPath)
                val seqNum = seq.toLong()
                val start = offset.toLong()
                val len = length.toInt()
                if (seqNum <= 0L || start < 0L || len <= 0 || len > MAX_CHUNK_BYTES) {
                    throw IllegalArgumentException("Invalid download chunk parameters")
                }
                val sessionKey = hexToBytes(sessionKeyHex)
                if (sessionKey.size != 32) {
                    throw IllegalArgumentException("Invalid session key length")
                }
                val baseClient = getOrCreatePinnedClient(pinnedCertSha256)
                val tMs = timeoutMs.toLong().coerceIn(5_000L, 180_000L)
                val client = baseClient.newBuilder()
                    .connectTimeout(tMs, TimeUnit.MILLISECONDS)
                    .readTimeout(tMs, TimeUnit.MILLISECONDS)
                    .writeTimeout(tMs, TimeUnit.MILLISECONDS)
                    .callTimeout(tMs, TimeUnit.MILLISECONDS)
                    .build()
                val request = Request.Builder()
                    .url(safeUrl)
                    .post(requestEnvelopeJson.toByteArray(Charsets.UTF_8).toRequestBody("application/json; charset=utf-8".toMediaType()))
                    .build()
                val call = client.newCall(request)
                registeredCall = call
                activeTransferCalls[transferId] = call
                call.execute().use { resp ->
                    if (!resp.isSuccessful) {
                        val errBytes = resp.body?.byteStream()?.use { stream ->
                            readBoundedStream(stream, MAX_JSON_RESPONSE_BYTES)
                        } ?: ByteArray(0)
                        val fail = Arguments.createMap()
                        fail.putBoolean("ok", false)
                        fail.putInt("status", resp.code)
                        fail.putString("bodyText", String(errBytes, Charsets.UTF_8))
                        promise.resolve(fail)
                        return@use
                    }
                    val respSession = resp.header("x-vega-session-id") ?: ""
                    val respSeq = resp.header("x-vega-seq")?.toLongOrNull() ?: -1L
                    val respOffset = resp.header("x-vega-offset")?.toLongOrNull() ?: -1L
                    val respLen = resp.header("x-vega-length")?.toIntOrNull() ?: -1
                    val chunkSha = (resp.header("x-vega-chunk-sha256") ?: "").trim().lowercase()
                    val rawMediaKey = resp.header("x-vega-media-key") ?: ""
                    val decodedMediaKey = if (rawMediaKey.isNotEmpty()) decodeUriComponent(rawMediaKey) else ""
                    if (
                        respSession != sessionId ||
                        respSeq != seqNum ||
                        respOffset != start ||
                        respLen != len ||
                        decodedMediaKey != mediaKey ||
                        !HEX_64_REGEX.matches(chunkSha)
                    ) {
                        throw IOException("Download chunk response metadata mismatch")
                    }
                    val maxFrame = len + GCM_IV_LEN + GCM_TAG_BYTES
                    val frame = resp.body?.byteStream()?.use { stream ->
                        readBoundedStream(stream, maxFrame)
                    } ?: throw IOException("Empty download chunk body")
                    if (frame.size != maxFrame) {
                        throw IOException("Download chunk frame size mismatch")
                    }
                    val aad = "file:s2c:$sessionId:$seqNum:$mediaKey:$respOffset:$respLen:$chunkSha".toByteArray(Charsets.UTF_8)
                    val plaintext = aesGcmOpenFrame(sessionKey, aad, frame)
                    if (plaintext.size != len) {
                        throw IOException("Decrypted chunk length mismatch")
                    }
                    val actualSha = sha256Hex(plaintext)
                    if (!constantTimeAsciiEquals(actualSha, chunkSha)) {
                        val fail = Arguments.createMap()
                        fail.putBoolean("ok", false)
                        fail.putInt("status", 422)
                        fail.putString("bodyText", "{\"code\":\"checksum_mismatch\",\"error\":\"Downloaded chunk SHA-256 mismatch\"}")
                        promise.resolve(fail)
                        return@use
                    }
                    target.parentFile?.mkdirs()
                    RandomAccessFile(target, "rw").use { raf ->
                        raf.seek(start)
                        raf.write(plaintext)
                        raf.fd.sync()
                    }
                    sessionKey.fill(0)
                    val ok = Arguments.createMap()
                    ok.putBoolean("ok", true)
                    ok.putDouble("offset", respOffset.toDouble())
                    ok.putDouble("length", respLen.toDouble())
                    ok.putString("chunkSha256", chunkSha)
                    ok.putDouble("wireBytesReceived", frame.size.toDouble())
                    promise.resolve(ok)
                }
            } catch (error: Exception) {
                promise.reject("SYNC_CHUNK_DOWNLOAD_FAILED", error.message, error)
            } finally {
                if (registeredCall != null) {
                    activeTransferCalls.remove(transferId, registeredCall)
                }
            }
        }
    }

    @ReactMethod
    fun uploadChunkFromFile(
        url: String,
        pinnedCertSha256: String,
        transferId: String,
        sessionId: String,
        seq: Double,
        sessionKeyHex: String,
        sourceUriOrPath: String,
        offset: Double,
        length: Double,
        timeoutMs: Double,
        promise: Promise,
    ) {
        chunkExecutor.execute {
            var registeredCall: Call? = null
            try {
                val safeUrl = validatePrivateHttpsUrl(url)
                val seqNum = seq.toLong()
                val start = offset.toLong()
                val len = length.toInt()
                if (seqNum <= 0L || start < 0L || len <= 0 || len > MAX_CHUNK_BYTES) {
                    throw IllegalArgumentException("Invalid upload chunk parameters")
                }
                val sessionKey = hexToBytes(sessionKeyHex)
                if (sessionKey.size != 32) {
                    throw IllegalArgumentException("Invalid session key length")
                }
                val plaintext = readBytesAtOffset(sourceUriOrPath, start, len)
                val chunkSha = sha256Hex(plaintext)
                val aad = "file:c2s:$sessionId:$seqNum:$transferId:$start:$len:$chunkSha".toByteArray(Charsets.UTF_8)
                val frame = aesGcmSealFrame(sessionKey, aad, plaintext)
                plaintext.fill(0)
                sessionKey.fill(0)

                val baseClient = getOrCreatePinnedClient(pinnedCertSha256)
                val tMs = timeoutMs.toLong().coerceIn(5_000L, 180_000L)
                val client = baseClient.newBuilder()
                    .connectTimeout(tMs, TimeUnit.MILLISECONDS)
                    .readTimeout(tMs, TimeUnit.MILLISECONDS)
                    .writeTimeout(tMs, TimeUnit.MILLISECONDS)
                    .callTimeout(tMs, TimeUnit.MILLISECONDS)
                    .build()
                val request = Request.Builder()
                    .url(safeUrl)
                    .header("x-vega-session-id", sessionId)
                    .header("x-vega-seq", seqNum.toString())
                    .header("x-vega-transfer-id", transferId)
                    .header("x-vega-offset", start.toString())
                    .header("x-vega-length", len.toString())
                    .header("x-vega-chunk-sha256", chunkSha)
                    .post(frame.toRequestBody("application/octet-stream".toMediaType()))
                    .build()
                val call = client.newCall(request)
                registeredCall = call
                activeTransferCalls[transferId] = call
                call.execute().use { resp ->
                    val bodyBytes = resp.body?.byteStream()?.use { stream ->
                        readBoundedStream(stream, MAX_JSON_RESPONSE_BYTES)
                    } ?: ByteArray(0)
                    val out = Arguments.createMap()
                    out.putBoolean("ok", resp.isSuccessful)
                    out.putInt("status", resp.code)
                    out.putString("bodyText", String(bodyBytes, Charsets.UTF_8))
                    out.putString("chunkSha256", chunkSha)
                    out.putDouble("wireBytesSent", frame.size.toDouble())
                    out.putDouble("length", len.toDouble())
                    promise.resolve(out)
                }
            } catch (error: Exception) {
                promise.reject("SYNC_CHUNK_UPLOAD_FAILED", error.message, error)
            } finally {
                if (registeredCall != null) {
                    activeTransferCalls.remove(transferId, registeredCall)
                }
            }
        }
    }

    @ReactMethod
    fun abortTransfer(transferId: String) {
        activeTransferCalls.remove(transferId)?.cancel()
    }

    private fun lanServerInfoToMap(info: LanServerInfo): com.facebook.react.bridge.WritableMap {
        val map = Arguments.createMap()
        map.putBoolean("running", info.running)
        map.putInt("port", info.port)
        map.putString("tlsFingerprint", info.tlsFingerprint)
        val eps = Arguments.createArray()
        for (ep in info.endpoints) eps.pushString(ep)
        map.putArray("endpoints", eps)
        return map
    }

    @ReactMethod
    fun startLanSyncServer(preferredPort: Int, promise: Promise) {
        ioExecutor.execute {
            try {
                val port = if (preferredPort in 1..65535) preferredPort else SyncLanServer.DEFAULT_PORT
                val info = lanServer.start(port)
                promise.resolve(lanServerInfoToMap(info))
            } catch (error: Exception) {
                promise.reject("SYNC_LAN_SERVER_START_FAILED", error.message, error)
            }
        }
    }

    @ReactMethod
    fun stopLanSyncServer(promise: Promise) {
        ioExecutor.execute {
            try {
                lanServer.stop()
                promise.resolve(true)
            } catch (error: Exception) {
                promise.reject("SYNC_LAN_SERVER_STOP_FAILED", error.message, error)
            }
        }
    }

    @ReactMethod
    fun getLanSyncServerInfo(promise: Promise) {
        ioExecutor.execute {
            promise.resolve(lanServerInfoToMap(lanServer.currentInfo()))
        }
    }

    @ReactMethod
    fun respondLanSyncRequest(requestId: String, status: Int, headersJson: String, bodyText: String) {
        val headers = mutableMapOf<String, String>()
        runCatching {
            val obj = JSONObject(headersJson)
            val keys = obj.keys()
            while (keys.hasNext()) {
                val key = keys.next()
                headers[key] = obj.optString(key)
            }
        }
        lanServer.completeJsRequest(requestId, status, headers, bodyText)
    }

    @ReactMethod
    fun registerLanServerSession(sessionId: String, sessionKeyHex: String, peerDeviceId: String) {
        lanServer.registerSession(sessionId, sessionKeyHex, peerDeviceId)
    }

    @ReactMethod
    fun unregisterLanServerSession(sessionId: String) {
        lanServer.unregisterSession(sessionId)
    }

    @ReactMethod
    fun authorizeLanServerFile(
        sessionId: String,
        mediaKey: String,
        filePath: String,
        expectedDigestSha256: String,
        totalBytes: Double,
    ) {
        lanServer.authorizeFile(sessionId, mediaKey, filePath, expectedDigestSha256, totalBytes.toLong())
    }

    override fun invalidate() {
        runCatching { lanServer.shutdown() }
        unregisterEnvironmentMonitors()
        for ((_, call) in activeTransferCalls) {
            runCatching { call.cancel() }
        }
        activeTransferCalls.clear()
        writer.shutdown()
        ioExecutor.shutdown()
        chunkExecutor.shutdown()
        super.invalidate()
    }
}

class VegaSyncWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val reactApp = applicationContext as? ReactApplication ?: return Result.failure()
        val reactHost = reactApp.reactHost ?: return Result.failure()

        var reactContext = reactHost.currentReactContext
        if (reactContext == null) {
            val ready = CompletableDeferred<ReactContext?>()
            val listener = object : ReactInstanceEventListener {
                override fun onReactContextInitialized(context: ReactContext) {
                    reactHost.removeReactInstanceEventListener(this)
                    ready.complete(context)
                }
            }
            withContext(Dispatchers.Main) {
                reactHost.addReactInstanceEventListener(listener)
                reactHost.start()
                reactHost.currentReactContext?.let { existing ->
                    reactHost.removeReactInstanceEventListener(listener)
                    ready.complete(existing)
                }
            }
            reactContext = withTimeoutOrNull(25_000L) { ready.await() }
            if (reactContext == null) {
                withContext(Dispatchers.Main) {
                    reactHost.removeReactInstanceEventListener(listener)
                }
                return Result.retry()
            }
        }

        val runId = UUID.randomUUID().toString()
        val resultLatch = SyncStorageModule.registerBackgroundRun(runId)
        val finished = CompletableDeferred<Unit>()
        var taskId = -1
        val headlessContext = HeadlessJsTaskContext.getInstance(reactContext)
        val taskListener = object : HeadlessJsTaskEventListener {
            override fun onHeadlessJsTaskStart(id: Int) {}
            override fun onHeadlessJsTaskFinish(id: Int) {
                if (id == taskId) {
                    finished.complete(Unit)
                }
            }
        }

        withContext(Dispatchers.Main) {
            headlessContext.addTaskEventListener(taskListener)
            val taskData = Arguments.createMap()
            taskData.putString("runId", runId)
            val config = HeadlessJsTaskConfig(
                SyncStorageModule.SYNC_HEADLESS_TASK,
                taskData,
                240_000L,
                true,
            )
            taskId = headlessContext.startTask(config)
        }

        val completedInTime = try {
            withTimeoutOrNull(240_000L) { finished.await() } != null
        } finally {
            withContext(NonCancellable + Dispatchers.Main) {
                headlessContext.removeTaskEventListener(taskListener)
            }
        }

        val signaled = withContext(Dispatchers.IO) {
            resultLatch.await(2_000L, TimeUnit.MILLISECONDS)
        }
        val outcome = SyncStorageModule.consumeBackgroundOutcome(runId)
        return if (completedInTime && signaled && outcome == "ok") {
            Result.success()
        } else {
            Result.retry()
        }
    }
}
