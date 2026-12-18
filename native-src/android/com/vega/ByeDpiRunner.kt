package com.vega

import android.content.Context
import java.io.File
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.TimeUnit

/**
 * Manages the `libciadpi.so` (ByeDPI) subprocess inside the current process.
 * Hosted in `:proxy` by [CommonProxyService] so ByeDPI survives main-process LMK kills
 * during external player playback.
 */
object ByeDpiRunner {
    private const val TAG = "ByeDpiRunner"
    private val lock = Any()

    @Volatile
    private var byeDpiProcess: Process? = null

    @Volatile
    var currentPort: Int? = null
        private set

    fun isRunning(): Boolean = byeDpiProcess?.isAlive == true && currentPort != null

    fun start(context: Context, customArgs: String?): Int {
        synchronized(lock) {
            val existing = byeDpiProcess
            val existingPort = currentPort
            if (existing?.isAlive == true && existingPort != null) {
                return existingPort
            }

            killOrphanProcesses()

            val appCtx = context.applicationContext
            val binary = NativeBinaryLocator.resolve(appCtx, "libciadpi.so", TAG)
            if (!binary.exists()) {
                throw IllegalStateException("libciadpi.so not found at ${binary.absolutePath}")
            }

            val port = try {
                ServerSocket(0).use { it.localPort }
            } catch (_: Exception) {
                1080
            }

            // No -I: binding outgoing connections to 0.0.0.0 made every IPv6 site fail,
            // and on IPv6-first networks blocked sites are often reachable only over IPv6.
            val cmdList = mutableListOf(
                binary.absolutePath,
                "-i", "127.0.0.1",
                "-p", port.toString(),
            )

            val userTokens = if (!customArgs.isNullOrBlank()) {
                customArgs.trim().split("\\s+".toRegex()).filter { it.isNotEmpty() }
            } else {
                listOf("--split", "1", "--disorder", "1", "--auto=torst")
            }

            var hasDebug = false
            var skipNext = false
            for (token in userTokens) {
                if (skipNext) {
                    skipNext = false
                    continue
                }
                if (token == "-i" || token == "--ip" || token == "-p" || token == "--port" ||
                    token == "-I" || token == "--conn-ip"
                ) {
                    skipNext = true
                    continue
                }
                if (token.startsWith("-i=") || token.startsWith("--ip=") ||
                    token.startsWith("-p=") || token.startsWith("--port=") ||
                    token.startsWith("-I=") || token.startsWith("--conn-ip=")
                ) {
                    continue
                }
                if (token == "-x" || token == "--debug" || token.startsWith("-x=") || token.startsWith("--debug=")) {
                    hasDebug = true
                }
                cmdList.add(token)
            }

            if (!hasDebug) {
                cmdList.add("-x")
                cmdList.add("1")
            }

            VegaLog.i(TAG, "Starting ByeDPI with args: ${cmdList.joinToString(" ")}")

            val pb = ProcessBuilder(cmdList)
            pb.directory(appCtx.filesDir)
            pb.redirectErrorStream(true)
            val proc = pb.start()
            byeDpiProcess = proc
            currentPort = port

            val logLines = StringBuilder()
            Thread({
                try {
                    proc.inputStream.bufferedReader().forEachLine { line ->
                        VegaLog.d("ByeDpiProcess", line)
                        if (logLines.length < 4096) {
                            logLines.append(line).append('\n')
                        }
                    }
                } catch (_: Exception) {}
            }, "VegaByeDpiLog").apply {
                isDaemon = true
                start()
            }

            Thread({
                try {
                    proc.waitFor()
                } catch (_: Exception) {}
                synchronized(lock) {
                    if (byeDpiProcess === proc) {
                        VegaLog.i(TAG, "ByeDPI process terminated unexpectedly")
                        stopLocked()
                    }
                }
            }, "VegaByeDpiWait").apply {
                isDaemon = true
                start()
            }

            var isListening = false
            val deadline = System.currentTimeMillis() + 3000
            while (System.currentTimeMillis() < deadline && proc.isAlive) {
                try {
                    Socket().use { socket ->
                        socket.connect(InetSocketAddress("127.0.0.1", port), 200)
                        isListening = true
                    }
                    break
                } catch (_: Exception) {
                    Thread.sleep(100)
                }
            }

            if (!proc.isAlive || !isListening) {
                stopLocked()
                throw IllegalStateException("ByeDPI failed to start or listen on port $port: $logLines")
            }

            DohOkHttpFactory.instance?.byeDpiProxyPort = port
            return port
        }
    }

    fun stop() {
        synchronized(lock) {
            stopLocked()
        }
    }

    private fun stopLocked() {
        try {
            val proc = byeDpiProcess
            if (proc != null && proc.isAlive) {
                proc.destroy()
                proc.waitFor(2, TimeUnit.SECONDS)
                if (proc.isAlive) {
                    proc.destroyForcibly()
                }
            }
        } catch (e: Exception) {
            VegaLog.w(TAG, "Error stopping ByeDPI process: ${e.message}")
        } finally {
            byeDpiProcess = null
            currentPort = null
            DohOkHttpFactory.instance?.byeDpiProxyPort = null
            killOrphanProcesses()
        }
    }

    private fun killOrphanProcesses() {
        try {
            Runtime.getRuntime().exec(arrayOf("killall", "libciadpi.so")).waitFor(500, TimeUnit.MILLISECONDS)
        } catch (_: Exception) {}
    }
}
