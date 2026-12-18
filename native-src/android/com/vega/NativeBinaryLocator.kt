package com.vega

import android.content.Context
import android.os.Build
import java.io.File
import java.io.IOException
import java.util.zip.ZipFile

/**
 * Locates an executable native binary (e.g. `libciadpi.so`, `libusque.so`) in
 * `nativeLibraryDir`, falling back to extracting the matching ABI entry from the APK.
 */
internal object NativeBinaryLocator {
    fun resolve(appCtx: Context, libName: String, logTag: String): File {
        val nativeLib = File(appCtx.applicationInfo.nativeLibraryDir, libName)
        if (nativeLib.exists()) {
            if (!nativeLib.canExecute()) {
                nativeLib.setExecutable(true, false)
            }
            return nativeLib
        }

        // Older builds extracted an arm64-only copy to the files root; it can never run on 32-bit devices.
        val legacyCopy = File(appCtx.filesDir, libName)
        if (legacyCopy.exists() && !legacyCopy.delete()) {
            VegaLog.w(logTag, "Failed to delete legacy $libName copy at ${legacyCopy.absolutePath}")
        }

        try {
            val apkPath = appCtx.applicationInfo.sourceDir
            if (apkPath != null) {
                val apkFile = File(apkPath)
                if (apkFile.exists()) {
                    ZipFile(apkFile).use { zip ->
                        for (abi in Build.SUPPORTED_ABIS) {
                            val entry = zip.getEntry("lib/$abi/$libName") ?: continue
                            val fallback = File(File(File(appCtx.filesDir, "native"), abi), libName)
                            val stale = !fallback.exists() ||
                                fallback.length() == 0L ||
                                (entry.size >= 0L && fallback.length() != entry.size)
                            if (stale) {
                                fallback.parentFile?.mkdirs()
                                val temp = File(fallback.parentFile, "$libName.tmp")
                                zip.getInputStream(entry).use { input ->
                                    temp.outputStream().use { output ->
                                        input.copyTo(output)
                                    }
                                }
                                if (fallback.exists()) fallback.delete()
                                if (!temp.renameTo(fallback)) {
                                    temp.delete()
                                    throw IOException("Cannot move extracted binary to ${fallback.absolutePath}")
                                }
                                VegaLog.i(logTag, "Extracted $libName ($abi) from APK to ${fallback.absolutePath}")
                            }
                            fallback.setExecutable(true, false)
                            VegaLog.i(logTag, "Using $libName for ABI $abi")
                            return fallback
                        }
                        VegaLog.w(logTag, "APK has no $libName for supported ABIs ${Build.SUPPORTED_ABIS.joinToString()}")
                    }
                }
            }
        } catch (e: Exception) {
            VegaLog.w(logTag, "Failed to extract $libName fallback from APK: ${e.message}")
        }

        return nativeLib
    }
}
