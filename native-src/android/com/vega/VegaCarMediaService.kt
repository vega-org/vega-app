package com.vega

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.ResolvingDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.drm.DrmSessionManagerProvider
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicBoolean
import androidx.media3.session.CommandButton
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaSession
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionError
import androidx.media3.session.SessionResult
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture

/**
 * Exported Media3 [MediaLibraryService] for Android Auto and AAOS.
 *
 * Serves audio-only playback while driving (with video tracks disabled) so
 * downloads, local library files, and resumable direct-URL entries remain
 * usable safely without booting the React Native runtime. Parked-only video
 * runs in the standard adaptive Activity, never marked distractionOptimized.
 */
@OptIn(UnstableApi::class)
class VegaCarMediaService : MediaLibraryService() {
    companion object {
        private const val TAG = "VegaCarMediaService"
        private const val SESSION_ID = "VegaCarMediaService"
        private const val HANDOFF_CHANNEL_ID = "vega_car_audio_channel"
        private const val HANDOFF_NOTIFICATION_ID = 40291
        const val ACTION_HANDOFF = "com.vega.ACTION_CAR_AUDIO_HANDOFF"

        private const val ROOT_ID = "vega:root"
        private const val FOLDER_CONTINUE = "vega:continue"
        private const val FOLDER_DOWNLOADS = "vega:downloads"
        private const val FOLDER_LOCAL = "vega:local"
        private const val GROUP_PREFIX = "vega:group:"
        private const val ITEM_PREFIX = "vega:item:"

        private const val CMD_SEEK_BACK_10 = "com.vega.car.SEEK_BACK_10"
        private const val CMD_SEEK_FORWARD_10 = "com.vega.car.SEEK_FORWARD_10"
        private const val CMD_CYCLE_AUDIO = "com.vega.car.CYCLE_AUDIO"

        private const val SEEK_INTERVAL_MS = 10_000L
        private const val PROGRESS_TICK_MS = 15_000L
        private const val HANDOFF_READY_TIMEOUT_MS = 10_000L

        private val BOOT_ACTIONS = setOf(
            Intent.ACTION_BOOT_COMPLETED,
            Intent.ACTION_LOCKED_BOOT_COMPLETED,
            "android.intent.action.QUICKBOOT_POWERON",
            "com.htc.intent.action.QUICKBOOT_POWERON",
        )
    }

    private lateinit var trackSelector: DefaultTrackSelector
    private lateinit var player: ExoPlayer
    private var mediaLibrarySession: MediaLibrarySession? = null
    private val mainHandler = Handler(Looper.getMainLooper())

    private data class PendingHandoff(
        val attemptId: Long,
        val mediaId: String,
        val promotedForeground: Boolean,
        val stopStartId: Int?,
        val timeoutRunnable: Runnable,
        val onDone: (Boolean) -> Unit,
    )

    private val headersByMediaId = ConcurrentHashMap<String, Map<String, String>>()
    private val pendingPauseCallbacks = CopyOnWriteArrayList<(Unit) -> Unit>()
    private val pendingHandoffCallbacks = CopyOnWriteArrayList<(Boolean) -> Unit>()
    private var nextHandoffAttemptId = 0L
    private var pendingHandoffConfirmation: PendingHandoff? = null

    @Volatile
    private var activeItem: VegaCarCatalogStore.CatalogItem? = null

    @Volatile
    private var hasUnpersistedProgress = false

    @Volatile
    private var applyingAutoResumeSeek = false

    @Volatile
    private var lastKnownPositionMs: Long = 0L

    @Volatile
    private var lastKnownDurationMs: Long = 0L

    private val progressTicker = object : Runnable {
        override fun run() {
            if (::player.isInitialized && player.isPlaying) {
                persistCurrentProgress()
                mainHandler.postDelayed(this, PROGRESS_TICK_MS)
            }
        }
    }

    private val carAudioPauseHandler: (String) -> Unit = { _ ->
        val task = Runnable {
            completePendingHandoff(succeeded = false, stopPlayback = true, cleanupService = true)
            if (mediaLibrarySession != null && ::player.isInitialized && player.isPlaying) {
                player.pause()
                persistCurrentProgress()
            }
        }
        if (Looper.myLooper() == Looper.getMainLooper()) {
            task.run()
        } else {
            mainHandler.post(task)
        }
    }

    private fun <T> runOnMainWithCallback(
        pending: CopyOnWriteArrayList<(T) -> Unit>,
        onDone: (T) -> Unit,
        fallback: T,
        action: () -> T,
    ) {
        pending.add(onDone)
        val task = Runnable {
            val result = try {
                action()
            } catch (error: Exception) {
                VegaLog.w(TAG, "Car audio callback failed: ${error.message}")
                fallback
            }
            if (pending.remove(onDone)) {
                onDone(result)
            }
        }
        if (Looper.myLooper() == Looper.getMainLooper()) {
            task.run()
        } else {
            mainHandler.post(task)
        }
    }

    private val carAudioPauseAndFlushHandler: (() -> Unit) -> Unit = { onDone ->
        val wrapper: (Unit) -> Unit = { onDone() }
        runOnMainWithCallback(pendingPauseCallbacks, wrapper, Unit) {
            completePendingHandoff(succeeded = false, stopPlayback = true, cleanupService = true)
            if (mediaLibrarySession != null && ::player.isInitialized) {
                val wasPlaying = player.isPlaying
                if (wasPlaying) {
                    player.pause()
                }
                if (wasPlaying || hasUnpersistedProgress) {
                    persistCurrentProgress()
                }
            }
        }
    }

    private val carAudioHandoffHandler: (VegaCarCatalogStore.CatalogItem, (Boolean) -> Unit) -> Unit =
        { item, onDone ->
            val resolved = AtomicBoolean(false)
            lateinit var finishOnce: (Boolean) -> Unit
            finishOnce = { handled ->
                pendingHandoffCallbacks.remove(finishOnce)
                if (resolved.compareAndSet(false, true)) {
                    onDone(handled)
                }
            }
            pendingHandoffCallbacks.add(finishOnce)
            val task = Runnable {
                if (!resolved.get()) {
                    if (mediaLibrarySession != null && ::player.isInitialized) {
                        handleAudioHandoff(item, onDone = finishOnce)
                    } else {
                        finishOnce(false)
                    }
                }
            }
            if (Looper.myLooper() == Looper.getMainLooper()) {
                task.run()
            } else {
                mainHandler.post(task)
            }
        }

    private val catalogListener: () -> Unit = {
        mainHandler.post {
            notifyBrowseTreeChanged()
        }
    }

    private val seekBackCommand = SessionCommand(CMD_SEEK_BACK_10, Bundle.EMPTY)
    private val seekForwardCommand = SessionCommand(CMD_SEEK_FORWARD_10, Bundle.EMPTY)
    private val cycleAudioCommand = SessionCommand(CMD_CYCLE_AUDIO, Bundle.EMPTY)

    private val seekBackButton = CommandButton.Builder(CommandButton.ICON_SKIP_BACK_10)
        .setDisplayName("Back 10s")
        .setSessionCommand(seekBackCommand)
        .build()

    private val seekForwardButton = CommandButton.Builder(CommandButton.ICON_SKIP_FORWARD_10)
        .setDisplayName("Forward 10s")
        .setSessionCommand(seekForwardCommand)
        .build()

    private val cycleAudioButton = CommandButton.Builder(CommandButton.ICON_SETTINGS)
        .setDisplayName("Audio track")
        .setSessionCommand(cycleAudioCommand)
        .build()

    private val playerListener = object : Player.Listener {
        override fun onIsPlayingChanged(isPlaying: Boolean) {
            mainHandler.removeCallbacks(progressTicker)
            if (isPlaying) {
                hasUnpersistedProgress = true
                VegaPlaybackCoordinator.onPlaybackStarted(VegaPlaybackCoordinator.SURFACE_CAR_AUDIO)
                snapshotPosition()
                mainHandler.postDelayed(progressTicker, PROGRESS_TICK_MS)
                val currentMediaId = player.currentMediaItem?.mediaId
                if (pendingHandoffConfirmation?.mediaId == currentMediaId) {
                    completePendingHandoff(succeeded = true)
                }
            } else if (hasUnpersistedProgress) {
                persistCurrentProgress()
            }
        }

        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
            if (!playWhenReady && pendingHandoffConfirmation?.mediaId == player.currentMediaItem?.mediaId) {
                completePendingHandoff(succeeded = false)
            }
        }

        override fun onPositionDiscontinuity(
            oldPosition: Player.PositionInfo,
            newPosition: Player.PositionInfo,
            reason: Int,
        ) {
            if (reason == Player.DISCONTINUITY_REASON_SEEK) {
                if (applyingAutoResumeSeek) {
                    return
                }
                if (oldPosition.mediaItemIndex != newPosition.mediaItemIndex) {
                    val previous = activeItem
                    val expectedMediaId = previous?.let { "$ITEM_PREFIX${it.id}" }
                    if (previous != null &&
                        hasUnpersistedProgress &&
                        oldPosition.mediaItem?.mediaId == expectedMediaId &&
                        oldPosition.positionMs > 0L
                    ) {
                        val durationMs = maxOf(lastKnownDurationMs, previous.durationMs)
                        if (durationMs > 0L) {
                            persistItemProgress(previous, oldPosition.positionMs, durationMs)
                        }
                    }
                    hasUnpersistedProgress = false
                    return
                }
                hasUnpersistedProgress = true
                persistCurrentProgress()
            }
        }

        override fun onPlaybackStateChanged(playbackState: Int) {
            if (playbackState == Player.STATE_ENDED) {
                if (pendingHandoffConfirmation?.mediaId == player.currentMediaItem?.mediaId) {
                    completePendingHandoff(succeeded = false)
                    return
                }
                hasUnpersistedProgress = true
                persistCurrentProgress(completed = true)
            }
        }

        override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
            val previous = activeItem
            if (previous != null && reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO) {
                val completedDuration = maxOf(lastKnownDurationMs, previous.durationMs)
                if (completedDuration > 0L) {
                    persistItemProgress(previous, completedDuration, completedDuration)
                }
            }
            val id = mediaItem?.mediaId ?: return
            if (id.startsWith(ITEM_PREFIX)) {
                val rawId = id.removePrefix(ITEM_PREFIX)
                // Preserve the active handoff / onSetMediaItems payload instead of clobbering it with an older catalog copy.
                if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_PLAYLIST_CHANGED && activeItem?.id == rawId) {
                    return
                }
                VegaCarCatalogStore.findItem(this@VegaCarMediaService, rawId)?.let { item ->
                    activeItem = item
                    hasUnpersistedProgress = false
                    lastKnownPositionMs = item.positionMs
                    lastKnownDurationMs = item.durationMs
                    val isSiblingTransition =
                        reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO ||
                            reason == Player.MEDIA_ITEM_TRANSITION_REASON_SEEK
                    val resumeMs = if (item.durationMs > 0L) {
                        item.positionMs.coerceAtMost(item.durationMs)
                    } else {
                        item.positionMs
                    }
                    if (isSiblingTransition &&
                        resumeMs > 0L &&
                        (item.durationMs <= 0L || resumeMs < item.durationMs) &&
                        player.currentPosition < 2_000L
                    ) {
                        applyingAutoResumeSeek = true
                        try {
                            player.seekTo(resumeMs)
                        } finally {
                            applyingAutoResumeSeek = false
                        }
                    }
                }
            }
        }

        override fun onPlayerError(error: PlaybackException) {
            VegaLog.w(TAG, "Car playback error: ${error.errorCodeName} - ${error.message}")
            if (pendingHandoffConfirmation?.mediaId == player.currentMediaItem?.mediaId) {
                completePendingHandoff(succeeded = false)
                return
            }
            persistProgressIfDirty()
        }
    }

    override fun onCreate() {
        super.onCreate()
        // Share notification ID/channel with ACTION_HANDOFF so Media3 replaces the placeholder cleanly.
        val notificationProvider = DefaultMediaNotificationProvider.Builder(this)
            .setNotificationId(HANDOFF_NOTIFICATION_ID)
            .setChannelId(HANDOFF_CHANNEL_ID)
            .build()
        setMediaNotificationProvider(notificationProvider)

        trackSelector = DefaultTrackSelector(this).apply {
            parameters = buildUponParameters()
                // Audio-only mode while driving: skip video decoding to save battery and bandwidth.
                .setTrackTypeDisabled(C.TRACK_TYPE_VIDEO, true)
                .build()
        }

        val httpFactory = try {
            val client = DohOkHttpFactory.instance?.createNewNetworkModuleClient()
            if (client != null) {
                OkHttpDataSource.Factory(client)
            } else {
                DefaultHttpDataSource.Factory()
            }
        } catch (_: Exception) {
            DefaultHttpDataSource.Factory()
        }

        val baseMediaSourceFactory = DefaultMediaSourceFactory(buildDataSourceFactory(httpFactory, emptyMap()))
        val perItemMediaSourceFactory = object : MediaSource.Factory {
            private var drmSessionManagerProvider: DrmSessionManagerProvider? = null
            private var loadErrorHandlingPolicy: LoadErrorHandlingPolicy? = null

            override fun setDrmSessionManagerProvider(
                drmSessionManagerProvider: DrmSessionManagerProvider,
            ): MediaSource.Factory {
                this.drmSessionManagerProvider = drmSessionManagerProvider
                baseMediaSourceFactory.setDrmSessionManagerProvider(drmSessionManagerProvider)
                return this
            }

            override fun setLoadErrorHandlingPolicy(
                loadErrorHandlingPolicy: LoadErrorHandlingPolicy,
            ): MediaSource.Factory {
                this.loadErrorHandlingPolicy = loadErrorHandlingPolicy
                baseMediaSourceFactory.setLoadErrorHandlingPolicy(loadErrorHandlingPolicy)
                return this
            }

            override fun getSupportedTypes(): IntArray = baseMediaSourceFactory.supportedTypes

            override fun createMediaSource(mediaItem: MediaItem): MediaSource {
                val headers = headersByMediaId[mediaItem.mediaId].orEmpty()
                if (headers.isEmpty()) {
                    return baseMediaSourceFactory.createMediaSource(mediaItem)
                }
                val itemFactory = DefaultMediaSourceFactory(buildDataSourceFactory(httpFactory, headers))
                drmSessionManagerProvider?.let(itemFactory::setDrmSessionManagerProvider)
                loadErrorHandlingPolicy?.let(itemFactory::setLoadErrorHandlingPolicy)
                return itemFactory.createMediaSource(mediaItem)
            }
        }

        val audioAttributes = AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
            .build()

        player = ExoPlayer.Builder(this)
            .setTrackSelector(trackSelector)
            .setMediaSourceFactory(perItemMediaSourceFactory)
            .setAudioAttributes(audioAttributes, /* handleAudioFocus = */ true)
            .setHandleAudioBecomingNoisy(true)
            .build()
            .apply {
                addListener(playerListener)
            }

        val sessionActivityIntent = packageManager.getLaunchIntentForPackage(packageName)?.let { intent ->
            intent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            PendingIntent.getActivity(
                this,
                0,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
        }

        val sessionBuilder = MediaLibrarySession.Builder(this, player, CarSessionCallback())
            .setId(SESSION_ID)
            .setMediaButtonPreferences(ImmutableList.of(seekBackButton, seekForwardButton, cycleAudioButton))
        if (sessionActivityIntent != null) {
            sessionBuilder.setSessionActivity(sessionActivityIntent)
        }
        mediaLibrarySession = sessionBuilder.build()

        VegaPlaybackCoordinator.registerPauseHandler(VegaPlaybackCoordinator.SURFACE_CAR_AUDIO, carAudioPauseHandler)
        VegaPlaybackCoordinator.setCarAudioPauseAndFlushHandler(carAudioPauseAndFlushHandler)
        VegaPlaybackCoordinator.setCarAudioHandoffHandler(carAudioHandoffHandler)
        VegaPlaybackCoordinator.setCatalogChangedListener(catalogListener)
    }

    private fun buildDataSourceFactory(
        httpFactory: androidx.media3.datasource.DataSource.Factory,
        headers: Map<String, String>,
    ): ResolvingDataSource.Factory {
        val defaultDataSourceFactory = DefaultDataSource.Factory(this, httpFactory)
        return ResolvingDataSource.Factory(defaultDataSourceFactory) { dataSpec ->
            val scheme = dataSpec.uri.scheme?.lowercase()
            if (headers.isNotEmpty() && (scheme == "http" || scheme == "https")) {
                dataSpec.withAdditionalHeaders(headers)
            } else {
                dataSpec
            }
        }
    }

    private fun registerItemHeaders(
        items: List<VegaCarCatalogStore.CatalogItem>,
        replace: Boolean,
    ) {
        val nextIds = HashSet<String>(items.size)
        for (item in items) {
            val mediaId = "$ITEM_PREFIX${item.id}"
            nextIds.add(mediaId)
            if (item.headers.isNotEmpty()) {
                headersByMediaId[mediaId] = item.headers.toMap()
            } else {
                headersByMediaId.remove(mediaId)
            }
        }
        if (replace) {
            headersByMediaId.keys.retainAll(nextIds)
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent == null || intent.action in BOOT_ACTIONS) {
            stopSelf(startId)
            return START_NOT_STICKY
        }
        if (intent.action == ACTION_HANDOFF) {
            val isPlaying = ::player.isInitialized && player.isPlaying
            val hasLoadedQueue = ::player.isInitialized && player.mediaItemCount > 0
            val pending = VegaPlaybackCoordinator.consumePendingHandoff()
            if (pending == null || !VegaCarCatalogStore.isContinueAudioWhileDrivingEnabled(this)) {
                pending?.onResult?.invoke(false)
                if (!isPlaying && promoteHandoffForeground(pausedForExistingQueue = hasLoadedQueue)) {
                    cleanupHandoffForeground(stopStartId = startId)
                } else if (!isPlaying && !hasLoadedQueue) {
                    stopSelf(startId)
                }
                return START_NOT_STICKY
            }
            val promotedForeground = if (!isPlaying) {
                if (!promoteHandoffForeground()) {
                    pending.onResult?.invoke(false)
                    if (!hasLoadedQueue) {
                        stopSelf(startId)
                    }
                    return START_NOT_STICKY
                }
                true
            } else {
                false
            }
            handleAudioHandoff(
                item = pending.item,
                promotedForeground = promotedForeground,
                stopStartId = startId,
                onDone = { handled ->
                    pending.onResult?.invoke(handled)
                },
            )
            return START_NOT_STICKY
        }
        return super.onStartCommand(intent, flags, startId)
    }

    private fun promoteHandoffForeground(pausedForExistingQueue: Boolean = false): Boolean {
        return try {
            val notification = buildHandoffNotification(pausedForExistingQueue)
            val serviceType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            } else {
                0
            }
            ServiceCompat.startForeground(this, HANDOFF_NOTIFICATION_ID, notification, serviceType)
            true
        } catch (error: RuntimeException) {
            VegaLog.w(TAG, "Unable to promote car audio handoff service: ${error.message}")
            false
        }
    }

    private fun buildHandoffNotification(pausedForExistingQueue: Boolean = false): Notification {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager != null) {
            manager.createNotificationChannel(
                NotificationChannel(
                    HANDOFF_CHANNEL_ID,
                    "Car Audio Playback",
                    NotificationManager.IMPORTANCE_LOW,
                ),
            )
        }
        val title = if (pausedForExistingQueue) activeItem?.title ?: "Vega" else "Vega"
        val text = if (pausedForExistingQueue) "Paused" else "Continuing audio playback"
        return NotificationCompat.Builder(this, HANDOFF_CHANNEL_ID)
            .setSmallIcon(androidx.media3.session.R.drawable.media3_icon_circular_play)
            .setContentTitle(title)
            .setContentText(text)
            .build()
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaLibrarySession? =
        mediaLibrarySession

    override fun onTaskRemoved(rootIntent: Intent?) {
        persistProgressIfDirty()
        if (!::player.isInitialized || !player.playWhenReady || player.mediaItemCount == 0) {
            stopSelf()
        }
    }

    override fun onDestroy() {
        VegaPlaybackCoordinator.unregisterPauseHandler(VegaPlaybackCoordinator.SURFACE_CAR_AUDIO, carAudioPauseHandler)
        VegaPlaybackCoordinator.setCarAudioPauseAndFlushHandler(null)
        VegaPlaybackCoordinator.setCarAudioHandoffHandler(null)
        VegaPlaybackCoordinator.setCatalogChangedListener(null)
        VegaPlaybackCoordinator.clearCarControllers()
        completePendingHandoff(succeeded = false, stopPlayback = false, cleanupService = false)
        if (mediaLibrarySession != null && ::player.isInitialized && (player.isPlaying || hasUnpersistedProgress)) {
            persistCurrentProgress()
        }
        val pauseCallbacks = pendingPauseCallbacks.toList()
        pendingPauseCallbacks.clear()
        pauseCallbacks.forEach { it(Unit) }
        val handoffCallbacks = pendingHandoffCallbacks.toList()
        pendingHandoffCallbacks.clear()
        handoffCallbacks.forEach { it(false) }
        mainHandler.removeCallbacksAndMessages(null)
        headersByMediaId.clear()
        mediaLibrarySession?.run {
            player.removeListener(playerListener)
            player.release()
            release()
        }
        mediaLibrarySession = null
        super.onDestroy()
    }

    private fun cleanupHandoffForeground(stopStartId: Int?) {
        val hasItems = ::player.isInitialized && player.mediaItemCount > 0
        val flag = if (hasItems) {
            ServiceCompat.STOP_FOREGROUND_DETACH
        } else {
            ServiceCompat.STOP_FOREGROUND_REMOVE
        }
        try {
            ServiceCompat.stopForeground(this, flag)
        } catch (error: RuntimeException) {
            VegaLog.w(TAG, "Unable to stop handoff foreground state: ${error.message}")
        }
        if (hasItems) {
            mediaLibrarySession?.let { session ->
                try {
                    onUpdateNotification(session, /* startInForegroundRequired = */ false)
                } catch (error: RuntimeException) {
                    VegaLog.w(TAG, "Unable to restore media notification: ${error.message}")
                }
            }
        } else if (stopStartId != null) {
            stopSelf(stopStartId)
        }
    }

    private fun completePendingHandoff(
        succeeded: Boolean,
        stopPlayback: Boolean = !succeeded,
        cleanupService: Boolean = !succeeded,
        expectedAttemptId: Long? = null,
    ) {
        val current = pendingHandoffConfirmation ?: return
        if (expectedAttemptId != null && current.attemptId != expectedAttemptId) {
            return
        }
        pendingHandoffConfirmation = null
        mainHandler.removeCallbacks(current.timeoutRunnable)
        if (!succeeded && stopPlayback && ::player.isInitialized && player.currentMediaItem?.mediaId == current.mediaId) {
            player.playWhenReady = false
            player.pause()
            player.stop()
            player.clearMediaItems()
            activeItem = null
            hasUnpersistedProgress = false
            lastKnownPositionMs = 0L
            lastKnownDurationMs = 0L
        }
        if (!succeeded && cleanupService && current.promotedForeground) {
            cleanupHandoffForeground(stopStartId = current.stopStartId)
        }
        current.onDone(succeeded)
    }

    private fun handleAudioHandoff(
        item: VegaCarCatalogStore.CatalogItem,
        promotedForeground: Boolean = false,
        stopStartId: Int? = null,
        onDone: (Boolean) -> Unit,
    ) {
        if (!VegaCarCatalogStore.isContinueAudioWhileDrivingEnabled(this)) {
            val prev = pendingHandoffConfirmation
            if (prev != null) {
                completePendingHandoff(succeeded = false, stopPlayback = true, cleanupService = true)
            }
            if (promotedForeground && prev?.promotedForeground != true) {
                cleanupHandoffForeground(stopStartId = stopStartId)
            } else if (promotedForeground && stopStartId != null && stopStartId != prev?.stopStartId &&
                (!::player.isInitialized || player.mediaItemCount == 0)
            ) {
                stopSelf(stopStartId)
            }
            onDone(false)
            return
        }
        val previousPending = pendingHandoffConfirmation
        val effectivePromotedForeground = promotedForeground || (previousPending?.promotedForeground == true)
        val effectiveStopStartId = stopStartId ?: previousPending?.stopStartId
        completePendingHandoff(succeeded = false, stopPlayback = false, cleanupService = false)
        persistProgressIfDirty()
        val targetMediaId = "$ITEM_PREFIX${item.id}"
        val attemptId = ++nextHandoffAttemptId
        val timeoutRunnable = Runnable {
            completePendingHandoff(
                succeeded = false,
                stopPlayback = true,
                cleanupService = true,
                expectedAttemptId = attemptId,
            )
        }
        try {
            val (catalogQueue, resolvedIndex) = expandSeriesQueue(item)
            val queueItems = catalogQueue.toMutableList()
            if (queueItems.indices.contains(resolvedIndex)) {
                queueItems[resolvedIndex] = item
            }
            activeItem = item
            hasUnpersistedProgress = false
            lastKnownPositionMs = item.positionMs
            lastKnownDurationMs = item.durationMs
            registerItemHeaders(queueItems, replace = true)
            val mediaItems = queueItems.map(::buildPlayableMediaItem)
            pendingHandoffConfirmation = PendingHandoff(
                attemptId = attemptId,
                mediaId = targetMediaId,
                promotedForeground = effectivePromotedForeground,
                stopStartId = effectiveStopStartId,
                timeoutRunnable = timeoutRunnable,
                onDone = onDone,
            )
            mainHandler.postDelayed(timeoutRunnable, HANDOFF_READY_TIMEOUT_MS)
            player.setMediaItems(mediaItems, resolvedIndex, item.positionMs.coerceAtLeast(0L))
            player.prepare()
            player.playWhenReady = true
        } catch (error: Exception) {
            VegaLog.w(TAG, "Car audio handoff failed to start: ${error.message}")
            if (pendingHandoffConfirmation?.attemptId == attemptId) {
                completePendingHandoff(
                    succeeded = false,
                    stopPlayback = true,
                    cleanupService = true,
                    expectedAttemptId = attemptId,
                )
            } else {
                activeItem = null
                hasUnpersistedProgress = false
                if (effectivePromotedForeground) {
                    cleanupHandoffForeground(stopStartId = effectiveStopStartId)
                }
                onDone(false)
            }
        }
    }

    private fun isAllowedController(
        session: MediaSession,
        controller: MediaSession.ControllerInfo,
    ): Boolean {
        val isDebuggable = (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
        return isDebuggable ||
            controller.packageName == packageName ||
            controller.isTrusted ||
            session.isMediaNotificationController(controller) ||
            session.isAutoCompanionController(controller) ||
            session.isAutomotiveController(controller)
    }

    private fun notifyBrowseTreeChanged() {
        val session = mediaLibrarySession ?: return
        val items = VegaCarCatalogStore.getCatalogItems(this)
        val continueCount = items.count { it.source == "continueWatching" || it.positionMs > 0L }
        val downloadCount = countGroupedSourceChildren("download", items)
        val localCount = countGroupedSourceChildren("local", items)
        val rootCount = listOf(continueCount, downloadCount, localCount).count { it > 0 }
        session.notifyChildrenChanged(ROOT_ID, rootCount, null)
        session.notifyChildrenChanged(FOLDER_CONTINUE, continueCount, null)
        session.notifyChildrenChanged(FOLDER_DOWNLOADS, downloadCount, null)
        session.notifyChildrenChanged(FOLDER_LOCAL, localCount, null)
    }

    private fun snapshotPosition() {
        if (!::player.isInitialized) return
        val dur = player.duration
        if (dur > 0L && dur != C.TIME_UNSET) {
            lastKnownDurationMs = dur
            lastKnownPositionMs = player.currentPosition.coerceIn(0L, dur)
        }
    }

    private fun persistProgressIfDirty() {
        if (::player.isInitialized && (player.isPlaying || hasUnpersistedProgress)) {
            persistCurrentProgress()
        }
    }

    private fun persistCurrentProgress(completed: Boolean = false) {
        if (!::player.isInitialized) return
        val item = activeItem ?: return
        val rawDuration = player.duration
        val durationMs = when {
            rawDuration > 0L && rawDuration != C.TIME_UNSET -> rawDuration
            item.durationMs > 0L -> item.durationMs
            else -> return
        }
        val positionMs = if (completed) {
            durationMs
        } else {
            player.currentPosition.coerceIn(0L, durationMs)
        }
        if (positionMs <= 0L && !completed) return
        persistItemProgress(item, positionMs, durationMs)
    }

    private fun persistItemProgress(
        item: VegaCarCatalogStore.CatalogItem,
        positionMs: Long,
        durationMs: Long,
    ) {
        val clampedPos = positionMs.coerceIn(0L, durationMs)
        val watchedFraction = VegaCarCatalogStore.getWatchedFraction(this)
        val wasResumable = item.source == "continueWatching" || item.positionMs > 0L
        val isCompleted = durationMs > 0L && clampedPos.toDouble() / durationMs.toDouble() > watchedFraction
        val nowResumable = item.source == "continueWatching" || (clampedPos > 0L && !isCompleted)
        val updated = VegaCarCatalogStore.ProgressEntry(
            itemId = item.id,
            source = item.source,
            uri = item.uri,
            providerValue = item.providerValue,
            infoUrl = item.infoUrl,
            episodeIdentity = item.episodeIdentity,
            localTitleId = item.localTitleId,
            positionMs = clampedPos,
            durationMs = durationMs,
            updatedAt = System.currentTimeMillis(),
        )
        if (activeItem?.id == item.id) {
            activeItem = item.copy(
                positionMs = if (isCompleted) 0L else clampedPos,
                durationMs = durationMs,
                updatedAt = updated.updatedAt,
            )
            lastKnownPositionMs = clampedPos
            lastKnownDurationMs = durationMs
            hasUnpersistedProgress = ::player.isInitialized && player.isPlaying
        }
        VegaCarCatalogStore.recordProgress(this, updated)
        if (wasResumable != nowResumable) {
            notifyBrowseTreeChanged()
        }
    }

    private fun cycleAudioTrack(): Int {
        if (!::player.isInitialized) return SessionError.ERROR_INVALID_STATE
        val audioEntries = ArrayList<Pair<androidx.media3.common.TrackGroup, Int>>()
        var selectedIndex = -1
        for (group in player.currentTracks.groups) {
            if (group.type != C.TRACK_TYPE_AUDIO) continue
            for (i in 0 until group.length) {
                if (!group.isTrackSupported(i)) continue
                if (group.isTrackSelected(i)) {
                    selectedIndex = audioEntries.size
                }
                audioEntries.add(group.mediaTrackGroup to i)
            }
        }
        if (audioEntries.size < 2) {
            return SessionResult.RESULT_INFO_SKIPPED
        }
        val next = audioEntries[(selectedIndex + 1) % audioEntries.size]
        trackSelector.parameters = trackSelector.parameters.buildUpon()
            .clearOverridesOfType(C.TRACK_TYPE_AUDIO)
            .addOverride(TrackSelectionOverride(next.first, next.second))
            .build()
        return SessionResult.RESULT_SUCCESS
    }

    private fun buildFolderItem(
        mediaId: String,
        title: String,
        subtitle: String? = null,
        artworkUri: String? = null,
        mediaType: Int = MediaMetadata.MEDIA_TYPE_FOLDER_MIXED,
    ): MediaItem {
        val meta = MediaMetadata.Builder()
            .setTitle(title)
            .setSubtitle(subtitle)
            .setMediaType(mediaType)
            .setIsBrowsable(true)
            .setIsPlayable(false)
            .apply {
                if (!artworkUri.isNullOrBlank()) {
                    setArtworkUri(Uri.parse(artworkUri))
                }
            }
            .build()
        return MediaItem.Builder()
            .setMediaId(mediaId)
            .setMediaMetadata(meta)
            .build()
    }

    private fun buildPlayableMediaItem(item: VegaCarCatalogStore.CatalogItem): MediaItem {
        val mime = inferMimeType(item)
        val meta = MediaMetadata.Builder()
            .setTitle(item.title)
            .setSubtitle(item.subtitle ?: item.groupTitle)
            .setArtist(item.groupTitle ?: if (item.source == "local") "Local Library" else "Downloads")
            .setAlbumTitle(item.groupTitle)
            .setMediaType(if (item.type == "series") MediaMetadata.MEDIA_TYPE_TV_SHOW else MediaMetadata.MEDIA_TYPE_MOVIE)
            .setIsBrowsable(false)
            .setIsPlayable(true)
            .apply {
                if (!item.poster.isNullOrBlank()) {
                    setArtworkUri(Uri.parse(item.poster))
                }
            }
            .build()
        return MediaItem.Builder()
            .setMediaId("$ITEM_PREFIX${item.id}")
            .setUri(item.uri)
            .apply {
                if (mime != null) {
                    setMimeType(mime)
                }
            }
            .setRequestMetadata(
                MediaItem.RequestMetadata.Builder()
                    .setMediaUri(Uri.parse(item.uri))
                    .build(),
            )
            .setMediaMetadata(meta)
            .build()
    }

    private fun inferMimeType(item: VegaCarCatalogStore.CatalogItem): String? {
        val explicit = item.mimeType?.trim()?.lowercase()
        if (!explicit.isNullOrEmpty()) return explicit
        val lowerUri = item.uri.lowercase()
        return when {
            lowerUri.contains(".m3u8") -> MimeTypes.APPLICATION_M3U8
            lowerUri.contains(".mpd") -> MimeTypes.APPLICATION_MPD
            else -> null
        }
    }

    private fun getChildrenForParent(parentId: String): List<MediaItem> {
        val allItems = VegaCarCatalogStore.getCatalogItems(this)
        return when {
            parentId == ROOT_ID -> {
                val folders = ArrayList<MediaItem>()
                val continueItems = allItems.filter { it.source == "continueWatching" || it.positionMs > 0L }
                val downloadItems = allItems.filter { it.source == "download" }
                val localItems = allItems.filter { it.source == "local" }
                if (continueItems.isNotEmpty()) {
                    folders.add(buildFolderItem(FOLDER_CONTINUE, "Continue Watching", "${continueItems.size} ready"))
                }
                if (downloadItems.isNotEmpty()) {
                    folders.add(
                        buildFolderItem(
                            FOLDER_DOWNLOADS,
                            "Downloads",
                            "${downloadItems.size} offline",
                            mediaType = MediaMetadata.MEDIA_TYPE_FOLDER_MOVIES,
                        ),
                    )
                }
                if (localItems.isNotEmpty()) {
                    folders.add(
                        buildFolderItem(
                            FOLDER_LOCAL,
                            "Local Library",
                            "${localItems.size} files",
                            mediaType = MediaMetadata.MEDIA_TYPE_FOLDER_TV_SHOWS,
                        ),
                    )
                }
                folders
            }
            parentId == FOLDER_CONTINUE -> {
                allItems
                    .filter { it.source == "continueWatching" || it.positionMs > 0L }
                    .sortedByDescending { it.updatedAt }
                    .map(::buildPlayableMediaItem)
            }
            parentId == FOLDER_DOWNLOADS -> groupedSourceChildren("download", allItems)
            parentId == FOLDER_LOCAL -> groupedSourceChildren("local", allItems)
            parentId.startsWith(GROUP_PREFIX) -> {
                val remainder = parentId.removePrefix(GROUP_PREFIX)
                val sep = remainder.indexOf(':')
                if (sep <= 0) {
                    emptyList()
                } else {
                    val source = remainder.substring(0, sep)
                    val groupId = remainder.substring(sep + 1)
                    allItems
                        .filter { it.source == source && it.groupId == groupId }
                        .map(::buildPlayableMediaItem)
                }
            }
            else -> emptyList()
        }
    }

    private fun countGroupedSourceChildren(
        source: String,
        allItems: List<VegaCarCatalogStore.CatalogItem>,
    ): Int {
        val groupIds = HashSet<String>()
        var singles = 0
        for (item in allItems) {
            if (item.source != source) continue
            val gid = item.groupId
            if (!gid.isNullOrBlank()) {
                groupIds.add(gid)
            } else {
                singles++
            }
        }
        return groupIds.size + singles
    }

    private fun groupedSourceChildren(
        source: String,
        allItems: List<VegaCarCatalogStore.CatalogItem>,
    ): List<MediaItem> {
        val scoped = allItems.filter { it.source == source }
        val grouped = LinkedHashMap<String, MutableList<VegaCarCatalogStore.CatalogItem>>()
        val singles = ArrayList<VegaCarCatalogStore.CatalogItem>()
        for (item in scoped) {
            val gid = item.groupId
            if (!gid.isNullOrBlank()) {
                grouped.getOrPut(gid) { ArrayList() }.add(item)
            } else {
                singles.add(item)
            }
        }
        val output = ArrayList<MediaItem>()
        for ((groupId, members) in grouped) {
            if (members.size == 1) {
                output.add(buildPlayableMediaItem(members[0]))
            } else {
                val first = members[0]
                output.add(
                    buildFolderItem(
                        mediaId = "$GROUP_PREFIX$source:$groupId",
                        title = first.groupTitle ?: first.title,
                        subtitle = "${members.size} episodes",
                        artworkUri = first.poster,
                        mediaType = MediaMetadata.MEDIA_TYPE_FOLDER_TV_SHOWS,
                    ),
                )
            }
        }
        singles.forEach { output.add(buildPlayableMediaItem(it)) }
        return output
    }

    private fun paginate(items: List<MediaItem>, page: Int, pageSize: Int): ImmutableList<MediaItem> {
        if (items.isEmpty()) return ImmutableList.of()
        val safePage = page.coerceAtLeast(0)
        val safeSize = if (pageSize <= 0) items.size else pageSize
        val start = safePage * safeSize
        if (start >= items.size) return ImmutableList.of()
        val end = minOf(start + safeSize, items.size)
        return ImmutableList.copyOf(items.subList(start, end))
    }

    private fun searchCatalog(query: String): List<MediaItem> {
        val needle = query.trim().lowercase()
        val items = VegaCarCatalogStore.getCatalogItems(this)
        if (needle.isEmpty()) return items.take(25).map(::buildPlayableMediaItem)
        return items.filter { item ->
            item.title.lowercase().contains(needle) ||
                (item.groupTitle?.lowercase()?.contains(needle) == true) ||
                (item.subtitle?.lowercase()?.contains(needle) == true)
        }.map(::buildPlayableMediaItem)
    }

    private fun resolveCatalogItem(mediaItem: MediaItem): VegaCarCatalogStore.CatalogItem? {
        val rawId = mediaItem.mediaId.removePrefix(ITEM_PREFIX)
        return VegaCarCatalogStore.findItem(this, rawId)
    }

    private fun expandSeriesQueue(
        selected: VegaCarCatalogStore.CatalogItem,
    ): Pair<List<VegaCarCatalogStore.CatalogItem>, Int> {
        val groupId = selected.groupId
        if (groupId.isNullOrBlank() || selected.source == "continueWatching") {
            return listOf(selected) to 0
        }
        val siblings = VegaCarCatalogStore.getCatalogItems(this)
            .filter { it.source == selected.source && it.groupId == groupId }
        val index = siblings.indexOfFirst { it.id == selected.id }
        return if (siblings.size > 1 && index >= 0) {
            siblings to index
        } else {
            listOf(selected) to 0
        }
    }

    private inner class CarSessionCallback : MediaLibrarySession.Callback {
        override fun onConnect(
            session: MediaSession,
            controller: MediaSession.ControllerInfo,
        ): MediaSession.ConnectionResult {
            if (!isAllowedController(session, controller)) {
                return MediaSession.ConnectionResult.reject()
            }
            if (session.isAutoCompanionController(controller) || session.isAutomotiveController(controller)) {
                VegaPlaybackCoordinator.setCarControllerConnected(
                    "${controller.packageName}:${controller.uid}",
                    true,
                )
            }
            val sessionCommands = MediaSession.ConnectionResult.DEFAULT_SESSION_AND_LIBRARY_COMMANDS
                .buildUpon()
                .add(seekBackCommand)
                .add(seekForwardCommand)
                .add(cycleAudioCommand)
                .build()
            return MediaSession.ConnectionResult.AcceptedResultBuilder(session)
                .setAvailableSessionCommands(sessionCommands)
                .build()
        }

        override fun onDisconnected(session: MediaSession, controller: MediaSession.ControllerInfo) {
            VegaPlaybackCoordinator.setCarControllerConnected(
                "${controller.packageName}:${controller.uid}",
                false,
            )
            super.onDisconnected(session, controller)
        }

        override fun onCustomCommand(
            session: MediaSession,
            controller: MediaSession.ControllerInfo,
            customCommand: SessionCommand,
            args: Bundle,
        ): ListenableFuture<SessionResult> {
            val resultCode = when (customCommand.customAction) {
                CMD_SEEK_BACK_10 -> {
                    player.seekTo((player.currentPosition - SEEK_INTERVAL_MS).coerceAtLeast(0L))
                    SessionResult.RESULT_SUCCESS
                }
                CMD_SEEK_FORWARD_10 -> {
                    val dur = player.duration
                    val target = player.currentPosition + SEEK_INTERVAL_MS
                    player.seekTo(if (dur > 0L && dur != C.TIME_UNSET) target.coerceAtMost(dur) else target)
                    SessionResult.RESULT_SUCCESS
                }
                CMD_CYCLE_AUDIO -> cycleAudioTrack()
                else -> return super.onCustomCommand(session, controller, customCommand, args)
            }
            return Futures.immediateFuture(SessionResult(resultCode))
        }

        override fun onGetLibraryRoot(
            session: MediaLibrarySession,
            browser: MediaSession.ControllerInfo,
            params: LibraryParams?,
        ): ListenableFuture<LibraryResult<MediaItem>> {
            val root = buildFolderItem(ROOT_ID, "Vega")
            return Futures.immediateFuture(LibraryResult.ofItem(root, params))
        }

        override fun onGetChildren(
            session: MediaLibrarySession,
            browser: MediaSession.ControllerInfo,
            parentId: String,
            page: Int,
            pageSize: Int,
            params: LibraryParams?,
        ): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> {
            val children = paginate(getChildrenForParent(parentId), page, pageSize)
            return Futures.immediateFuture(LibraryResult.ofItemList(children, params))
        }

        override fun onGetItem(
            session: MediaLibrarySession,
            browser: MediaSession.ControllerInfo,
            mediaId: String,
        ): ListenableFuture<LibraryResult<MediaItem>> {
            val item = when {
                mediaId == ROOT_ID -> buildFolderItem(ROOT_ID, "Vega")
                mediaId == FOLDER_CONTINUE -> buildFolderItem(FOLDER_CONTINUE, "Continue Watching")
                mediaId == FOLDER_DOWNLOADS -> buildFolderItem(FOLDER_DOWNLOADS, "Downloads")
                mediaId == FOLDER_LOCAL -> buildFolderItem(FOLDER_LOCAL, "Local Library")
                mediaId.startsWith(GROUP_PREFIX) -> {
                    val remainder = mediaId.removePrefix(GROUP_PREFIX)
                    val sep = remainder.indexOf(':')
                    if (sep <= 0) {
                        null
                    } else {
                        val source = remainder.substring(0, sep)
                        val groupId = remainder.substring(sep + 1)
                        val members = VegaCarCatalogStore.getCatalogItems(this@VegaCarMediaService)
                            .filter { it.source == source && it.groupId == groupId }
                        members.firstOrNull()?.let { first ->
                            buildFolderItem(
                                mediaId = mediaId,
                                title = first.groupTitle ?: first.title,
                                subtitle = "${members.size} episodes",
                                artworkUri = first.poster,
                                mediaType = MediaMetadata.MEDIA_TYPE_FOLDER_TV_SHOWS,
                            )
                        }
                    }
                }
                mediaId.startsWith(ITEM_PREFIX) -> {
                    VegaCarCatalogStore.findItem(this@VegaCarMediaService, mediaId.removePrefix(ITEM_PREFIX))
                        ?.let(::buildPlayableMediaItem)
                }
                else -> null
            }
            return if (item != null) {
                Futures.immediateFuture(LibraryResult.ofItem(item, null))
            } else {
                Futures.immediateFuture(LibraryResult.ofError(SessionError.ERROR_BAD_VALUE))
            }
        }

        override fun onSearch(
            session: MediaLibrarySession,
            browser: MediaSession.ControllerInfo,
            query: String,
            params: LibraryParams?,
        ): ListenableFuture<LibraryResult<Void>> {
            val count = searchCatalog(query).size
            session.notifySearchResultChanged(browser, query, count, params)
            return Futures.immediateFuture(LibraryResult.ofVoid())
        }

        override fun onGetSearchResult(
            session: MediaLibrarySession,
            browser: MediaSession.ControllerInfo,
            query: String,
            page: Int,
            pageSize: Int,
            params: LibraryParams?,
        ): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> {
            val results = paginate(searchCatalog(query), page, pageSize)
            return Futures.immediateFuture(LibraryResult.ofItemList(results, params))
        }

        override fun onAddMediaItems(
            mediaSession: MediaSession,
            controller: MediaSession.ControllerInfo,
            mediaItems: MutableList<MediaItem>,
        ): ListenableFuture<MutableList<MediaItem>> {
            val resolvedEntries = mediaItems.mapNotNull(::resolveCatalogItem)
            registerItemHeaders(resolvedEntries, replace = false)
            val resolved = resolvedEntries.map { catalogItem ->
                if (activeItem == null) {
                    activeItem = catalogItem
                    hasUnpersistedProgress = false
                    lastKnownPositionMs = catalogItem.positionMs
                    lastKnownDurationMs = catalogItem.durationMs
                }
                buildPlayableMediaItem(catalogItem)
            }.toMutableList()
            return Futures.immediateFuture(resolved)
        }

        override fun onSetMediaItems(
            mediaSession: MediaSession,
            controller: MediaSession.ControllerInfo,
            mediaItems: MutableList<MediaItem>,
            startIndex: Int,
            startPositionMs: Long,
        ): ListenableFuture<MediaSession.MediaItemsWithStartPosition> {
            val resolvedEntries = mediaItems.mapNotNull(::resolveCatalogItem)
            if (resolvedEntries.isEmpty()) {
                return Futures.immediateFuture(
                    MediaSession.MediaItemsWithStartPosition(emptyList(), C.INDEX_UNSET, C.TIME_UNSET),
                )
            }
            val (queueItems, resolvedIndex) = if (resolvedEntries.size == 1) {
                expandSeriesQueue(resolvedEntries[0])
            } else {
                resolvedEntries to (if (startIndex in resolvedEntries.indices) startIndex else 0)
            }
            completePendingHandoff(succeeded = false, stopPlayback = false, cleanupService = false)
            persistProgressIfDirty()
            val targetCatalogItem = queueItems[resolvedIndex]
            activeItem = targetCatalogItem
            hasUnpersistedProgress = false
            lastKnownPositionMs = targetCatalogItem.positionMs
            lastKnownDurationMs = targetCatalogItem.durationMs
            registerItemHeaders(queueItems, replace = true)
            val resumeMs = if (startPositionMs != C.TIME_UNSET && startPositionMs > 0L) {
                startPositionMs
            } else {
                targetCatalogItem.positionMs.coerceAtLeast(0L)
            }
            VegaPlaybackCoordinator.onPlaybackStarted(VegaPlaybackCoordinator.SURFACE_CAR_AUDIO)
            return Futures.immediateFuture(
                MediaSession.MediaItemsWithStartPosition(
                    queueItems.map(::buildPlayableMediaItem),
                    resolvedIndex,
                    resumeMs,
                ),
            )
        }
    }
}
