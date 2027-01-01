package com.vega

import android.content.Context
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

/**
 * Thread-safe, headless storage for Android Auto / AAOS media browsing and
 * resume-progress synchronization. Uses atomic JSON files in filesDir so
 * [VegaCarMediaService] can serve Android Auto cold without booting Hermes.
 */
object VegaCarCatalogStore {
    private const val TAG = "VegaCarCatalogStore"
    private const val CATALOG_FILE = "car_catalog.json"
    private const val PROGRESS_FILE = "car_progress.json"
    private const val PREFS_NAME = "vega_car_prefs"
    private const val KEY_CONTINUE_AUDIO_WHILE_DRIVING = "continueAudioWhileDriving"
    private const val MAX_CATALOG_ITEMS = 500
    private const val MAX_PROGRESS_ENTRIES = 200
    private const val MAX_HEADERS = 32
    private const val MAX_CATALOG_JSON_BYTES = 2 * 1024 * 1024
    private const val DEFAULT_WATCHED_FRACTION = 0.85
    private const val MIN_WATCHED_FRACTION = 0.5
    private const val MAX_WATCHED_FRACTION = 0.95

    private val lock = Any()

    @Volatile
    private var cachedModifiedMs: Long = -1L

    @Volatile
    private var cachedLength: Long = -1L

    @Volatile
    private var cachedItems: List<CatalogItem> = emptyList()

    @Volatile
    private var cachedWatchedFraction: Double = DEFAULT_WATCHED_FRACTION

    private data class ParsedCatalog(
        val items: List<CatalogItem>,
        val watchedFraction: Double,
    )

    data class CatalogItem(
        val id: String,
        val groupId: String?,
        val groupTitle: String?,
        val title: String,
        val subtitle: String?,
        val uri: String,
        val mimeType: String?,
        val headers: Map<String, String>,
        val poster: String?,
        val type: String,
        val source: String,
        val positionMs: Long,
        val durationMs: Long,
        val updatedAt: Long,
        val providerValue: String?,
        val infoUrl: String?,
        val episodeIdentity: String?,
        val localTitleId: String?,
    )

    data class ProgressEntry(
        val itemId: String,
        val source: String,
        val uri: String,
        val providerValue: String?,
        val infoUrl: String?,
        val episodeIdentity: String?,
        val localTitleId: String?,
        val positionMs: Long,
        val durationMs: Long,
        val updatedAt: Long,
    )

    fun normalizePlayableUri(raw: String?): String? {
        val value = raw?.trim() ?: return null
        if (value.isEmpty() || value.contains('\n') || value.contains('\r')) return null
        if (value.startsWith("/")) {
            return Uri.fromFile(File(value)).toString()
        }
        val parsed = try {
            Uri.parse(value)
        } catch (_: Exception) {
            return null
        }
        val scheme = parsed.scheme?.lowercase() ?: return null
        if (scheme in setOf("http", "https") &&
            value.substringBefore('?').substringBefore('#').lowercase().endsWith(".torrent")
        ) {
            return null
        }
        return if (scheme in setOf("file", "content", "http", "https")) value else null
    }

    private fun catalogFile(context: Context): File = File(context.applicationContext.filesDir, CATALOG_FILE)

    private fun progressFile(context: Context): File = File(context.applicationContext.filesDir, PROGRESS_FILE)

    private fun prefs(context: Context) =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun isContinueAudioWhileDrivingEnabled(context: Context): Boolean =
        prefs(context).getBoolean(KEY_CONTINUE_AUDIO_WHILE_DRIVING, true)

    fun setContinueAudioWhileDriving(context: Context, enabled: Boolean) {
        prefs(context).edit().putBoolean(KEY_CONTINUE_AUDIO_WHILE_DRIVING, enabled).apply()
    }

    fun saveCatalog(context: Context, json: String): Int {
        require(json.toByteArray(Charsets.UTF_8).size <= MAX_CATALOG_JSON_BYTES) {
            "Catalog payload exceeds maximum allowed size"
        }
        val parsed = parseCatalog(json)
        val file = catalogFile(context)
        synchronized(lock) {
            writeAtomically(file, json)
            cachedItems = parsed.items
            cachedWatchedFraction = parsed.watchedFraction
            cachedModifiedMs = file.lastModified()
            cachedLength = file.length()
        }
        return parsed.items.size
    }

    private fun loadBaseCatalogLocked(file: File): ParsedCatalog {
        if (!file.exists()) {
            cachedItems = emptyList()
            cachedWatchedFraction = DEFAULT_WATCHED_FRACTION
            cachedModifiedMs = -1L
            cachedLength = -1L
            return ParsedCatalog(emptyList(), DEFAULT_WATCHED_FRACTION)
        }
        val modified = file.lastModified()
        val length = file.length()
        if (modified == cachedModifiedMs && length == cachedLength) {
            return ParsedCatalog(cachedItems, cachedWatchedFraction)
        }
        val parsed = try {
            parseCatalog(file.readText(Charsets.UTF_8))
        } catch (error: Exception) {
            VegaLog.w(TAG, "Failed to read car catalog: ${error.message}")
            ParsedCatalog(emptyList(), DEFAULT_WATCHED_FRACTION)
        }
        cachedItems = parsed.items
        cachedWatchedFraction = parsed.watchedFraction
        cachedModifiedMs = modified
        cachedLength = length
        return parsed
    }

    fun getWatchedFraction(context: Context): Double {
        val file = catalogFile(context)
        synchronized(lock) {
            return loadBaseCatalogLocked(file).watchedFraction
        }
    }

    fun getCatalogItems(context: Context): List<CatalogItem> {
        val file = catalogFile(context)
        val pFile = progressFile(context)
        synchronized(lock) {
            val baseCatalog = loadBaseCatalogLocked(file)
            if (baseCatalog.items.isEmpty()) {
                return emptyList()
            }
            return overlayProgressLocked(pFile, baseCatalog.items, baseCatalog.watchedFraction)
        }
    }

    fun findItem(context: Context, itemId: String): CatalogItem? =
        getCatalogItems(context).firstOrNull { it.id == itemId }

    fun parseSingleItem(json: String): CatalogItem? {
        return try {
            parseCatalogItem(JSONObject(json))
        } catch (error: Exception) {
            VegaLog.w(TAG, "Failed to parse car handoff item: ${error.message}")
            null
        }
    }

    fun recordProgress(context: Context, entry: ProgressEntry) {
        if (entry.itemId.isBlank() || entry.durationMs <= 0L) return
        val file = progressFile(context)
        synchronized(lock) {
            val map = LinkedHashMap<String, ProgressEntry>()
            readProgressMapLocked(file).forEach { existing ->
                map[existing.itemId] = existing
            }
            map.remove(entry.itemId)
            map[entry.itemId] = entry.copy(
                positionMs = entry.positionMs.coerceIn(0L, entry.durationMs),
            )
            while (map.size > MAX_PROGRESS_ENTRIES) {
                val oldestKey = map.keys.firstOrNull() ?: break
                map.remove(oldestKey)
            }
            val array = JSONArray()
            for (item in map.values) {
                array.put(item.toJson())
            }
            try {
                writeAtomically(file, array.toString())
            } catch (error: Exception) {
                VegaLog.w(TAG, "Failed to persist car progress: ${error.message}")
            }
        }
    }

    fun drainProgressUpdates(context: Context): String {
        val file = progressFile(context)
        synchronized(lock) {
            if (!file.exists()) return "[]"
            val raw = try {
                file.readText(Charsets.UTF_8)
            } catch (error: Exception) {
                VegaLog.w(TAG, "Failed to read car progress: ${error.message}")
                return "[]"
            }
            try {
                JSONArray(raw)
            } catch (_: Exception) {
                file.delete()
                return "[]"
            }
            file.delete()
            return raw
        }
    }

    private fun overlayProgressLocked(
        file: File,
        items: List<CatalogItem>,
        watchedFraction: Double,
    ): List<CatalogItem> {
        val entries = readProgressMapLocked(file)
        if (entries.isEmpty()) return items
        val progressById = HashMap<String, ProgressEntry>(entries.size)
        for (entry in entries) {
            progressById[entry.itemId] = entry
        }
        return items.map { item ->
            val progress = progressById[item.id] ?: return@map item
            if (progress.uri != item.uri || progress.updatedAt < item.updatedAt) {
                return@map item
            }
            val durationMs = if (progress.durationMs > 0L) progress.durationMs else item.durationMs
            val isCompleted = durationMs > 0L && progress.positionMs.toDouble() / durationMs.toDouble() > watchedFraction
            val positionMs = when {
                isCompleted -> 0L
                durationMs > 0L -> progress.positionMs.coerceIn(0L, durationMs)
                else -> progress.positionMs.coerceAtLeast(0L)
            }
            item.copy(
                positionMs = positionMs,
                durationMs = durationMs,
                updatedAt = progress.updatedAt,
            )
        }
    }

    private fun readProgressMapLocked(file: File): List<ProgressEntry> {
        if (!file.exists()) return emptyList()
        return try {
            val array = JSONArray(file.readText(Charsets.UTF_8))
            val result = ArrayList<ProgressEntry>(array.length())
            for (i in 0 until array.length()) {
                val obj = array.optJSONObject(i) ?: continue
                val id = obj.optString("itemId").trim()
                val uri = normalizePlayableUri(obj.optString("uri")) ?: continue
                if (id.isEmpty()) continue
                val durationMs = obj.optLong("durationMs", 0L)
                if (durationMs <= 0L) continue
                result.add(
                    ProgressEntry(
                        itemId = id,
                        source = obj.optString("source", "download"),
                        uri = uri,
                        providerValue = obj.optNullableString("providerValue"),
                        infoUrl = obj.optNullableString("infoUrl"),
                        episodeIdentity = obj.optNullableString("episodeIdentity"),
                        localTitleId = obj.optNullableString("localTitleId"),
                        positionMs = obj.optLong("positionMs", 0L).coerceIn(0L, durationMs),
                        durationMs = durationMs,
                        updatedAt = obj.optLong("updatedAt", 0L),
                    ),
                )
            }
            result
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun normalizeWatchedFraction(raw: Double): Double =
        if (raw.isFinite() && raw > 0.0) {
            raw.coerceIn(MIN_WATCHED_FRACTION, MAX_WATCHED_FRACTION)
        } else {
            DEFAULT_WATCHED_FRACTION
        }

    private fun parseCatalog(json: String): ParsedCatalog {
        val root = JSONObject(json)
        val watchedFraction = normalizeWatchedFraction(root.optDouble("watchedFraction", Double.NaN))
        val array = root.optJSONArray("items") ?: return ParsedCatalog(emptyList(), watchedFraction)
        val result = ArrayList<CatalogItem>(minOf(array.length(), MAX_CATALOG_ITEMS))
        val seenIds = HashSet<String>()
        for (i in 0 until array.length()) {
            if (result.size >= MAX_CATALOG_ITEMS) break
            val obj = array.optJSONObject(i) ?: continue
            val item = parseCatalogItem(obj) ?: continue
            if (seenIds.add(item.id)) {
                result.add(item)
            }
        }
        return ParsedCatalog(result, watchedFraction)
    }

    private fun parseCatalogItem(obj: JSONObject): CatalogItem? {
        val id = obj.optString("id").trim()
        val title = obj.optString("title").trim()
        val uri = normalizePlayableUri(obj.optString("uri")) ?: return null
        if (id.isEmpty() || title.isEmpty()) return null
        val source = obj.optString("source", "download").trim()
        if (source !in setOf("download", "local", "continueWatching")) return null
        val headersObj = obj.optJSONObject("headers")
        val headers = LinkedHashMap<String, String>()
        if (headersObj != null) {
            val keys = headersObj.keys()
            while (keys.hasNext() && headers.size < MAX_HEADERS) {
                val key = keys.next().trim()
                val value = headersObj.optString(key, "").trim()
                if (key.isNotEmpty() && value.isNotEmpty() &&
                    !key.contains('\n') && !key.contains('\r') &&
                    !value.contains('\n') && !value.contains('\r')
                ) {
                    headers[key] = value
                }
            }
        }
        val poster = obj.optNullableString("poster")?.let { raw ->
            val scheme = try {
                Uri.parse(raw).scheme?.lowercase()
            } catch (_: Exception) {
                null
            }
            if (scheme in setOf("https", "http", "file", "content")) raw else null
        }
        val durationMs = obj.optLong("durationMs", 0L).coerceAtLeast(0L)
        val positionMs = obj.optLong("positionMs", 0L).coerceAtLeast(0L).let {
            if (durationMs > 0L) it.coerceAtMost(durationMs) else it
        }
        return CatalogItem(
            id = id,
            groupId = obj.optNullableString("groupId"),
            groupTitle = obj.optNullableString("groupTitle"),
            title = title,
            subtitle = obj.optNullableString("subtitle"),
            uri = uri,
            mimeType = obj.optNullableString("mimeType"),
            headers = headers,
            poster = poster,
            type = obj.optString("type", "movie"),
            source = source,
            positionMs = positionMs,
            durationMs = durationMs,
            updatedAt = obj.optLong("updatedAt", 0L).coerceAtLeast(0L),
            providerValue = obj.optNullableString("providerValue"),
            infoUrl = obj.optNullableString("infoUrl"),
            episodeIdentity = obj.optNullableString("episodeIdentity"),
            localTitleId = obj.optNullableString("localTitleId"),
        )
    }

    private fun ProgressEntry.toJson(): JSONObject = JSONObject().apply {
        put("itemId", itemId)
        put("source", source)
        put("uri", uri)
        if (providerValue != null) put("providerValue", providerValue)
        if (infoUrl != null) put("infoUrl", infoUrl)
        if (episodeIdentity != null) put("episodeIdentity", episodeIdentity)
        if (localTitleId != null) put("localTitleId", localTitleId)
        put("positionMs", positionMs)
        put("durationMs", durationMs)
        put("updatedAt", updatedAt)
    }

    private fun JSONObject.optNullableString(key: String): String? {
        if (!has(key) || isNull(key)) return null
        val value = optString(key, "").trim()
        return if (value.isEmpty()) null else value
    }

    private fun writeAtomically(file: File, content: String) {
        val parent = file.parentFile ?: throw IllegalStateException("Missing filesDir parent")
        if (!parent.exists()) {
            parent.mkdirs()
        }
        val tmp = File(parent, "${file.name}.tmp")
        FileOutputStream(tmp).use { output ->
            output.write(content.toByteArray(Charsets.UTF_8))
            output.flush()
            try {
                output.fd.sync()
            } catch (_: Exception) {
                // Best effort on emulated filesystems.
            }
        }
        if (!tmp.renameTo(file)) {
            if (file.exists()) {
                file.delete()
            }
            if (!tmp.renameTo(file)) {
                tmp.delete()
                throw IllegalStateException("Unable to replace ${file.name}")
            }
        }
    }
}
