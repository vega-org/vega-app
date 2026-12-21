const fs = require('fs');
const path = require('path');
const {
  withDangerousMod,
  withMainApplication,
  withAppBuildGradle,
  withProjectBuildGradle,
  withAndroidManifest,
} = require('expo/config-plugins');

function injectTrimMemoryFrescoClear(contents) {
  const newline = contents.includes('\r\n') ? '\r\n' : '\n';
  let updated = contents;

  const providerImport = 'import com.facebook.react.modules.network.OkHttpClientProvider';
  const factoryLine =
    'OkHttpClientProvider.setOkHttpClientFactory(DohOkHttpFactory(cacheDir))';
  if (!updated.includes(providerImport)) {
    updated = updated.replace(
      /^package .+$/m,
      match => [match, '', providerImport].join(newline),
    );
  }

  // The proxy returns early, so its registration cannot cover the main process.
  const loadIndex = updated.indexOf('loadReactNative(this)');
  if (loadIndex >= 0 && !updated.includes(factoryLine, loadIndex)) {
    updated = updated.replace(
      'loadReactNative(this)',
      match => match + newline + '    ' + factoryLine,
    );
  }

  if (!updated.includes('private fun isProxyProcess(): Boolean')) {
    const proxyHelper = [
      '  private fun isProxyProcess(): Boolean = getProcessName().endsWith(":proxy")',
      '',
    ].join(newline);
    updated = updated.replace(
      /^([ \t]*override fun onCreate\(\))/m,
      match => `${proxyHelper}${match}`,
    );
  }

  if (!updated.includes('if (isProxyProcess()) {')) {
    updated = updated.replace(
      /(override fun onCreate\(\) \{\r?\n[ \t]*super\.onCreate\(\)\r?\n)/,
      match =>
        `${match}${[
          '    if (isProxyProcess()) {',
          '      ' + factoryLine,
          '      return',
          '    }',
        ].join(newline)}${newline}`,
    );
  }

  if (!updated.includes('if (!isProxyProcess()) {\n      ApplicationLifecycleDispatcher.onConfigurationChanged') &&
      !updated.includes('if (!isProxyProcess()) {\r\n      ApplicationLifecycleDispatcher.onConfigurationChanged')) {
    updated = updated.replace(
      /^([ \t]*)ApplicationLifecycleDispatcher\.onConfigurationChanged\(this, newConfig\)/m,
      (_, indent) =>
        [
          `${indent}if (!isProxyProcess()) {`,
          `${indent}  ApplicationLifecycleDispatcher.onConfigurationChanged(this, newConfig)`,
          `${indent}}`,
        ].join(newline),
    );
  }

  if (!updated.includes('override fun onTrimMemory(level: Int)')) {
    const methodBlock = [
      '',
      '  override fun onTrimMemory(level: Int) {',
      '    super.onTrimMemory(level)',
      '    if (!isProxyProcess()) {',
      '      VegaFrescoConfig.onTrimMemory(level)',
      '    }',
      '  }',
    ].join(newline);
    updated = updated.replace(/\r?\n\}\s*$/, `${methodBlock}${newline}}`);
  }

  return updated;
}

const LEGACY_PACKAGE = 'com.vega';
const MIGRATION_PERMISSION = 'com.vega.permission.MIGRATE_DATA';
const MIGRATION_AUTHORITY = 'com.vega.migration';

function configureMigrationManifest(manifest, packageName = LEGACY_PACKAGE) {
  if (!manifest.queries) manifest.queries = [];
  if (!manifest.queries[0]) manifest.queries[0] = {};
  const queries = manifest.queries[0];
  const isLegacyProducer = packageName === LEGACY_PACKAGE;
  const manifestApp = manifest.application?.[0];

  if (isLegacyProducer) {
    if (!manifest.permission) manifest.permission = [];
    if (!manifest.permission.some(p => p.$?.['android:name'] === MIGRATION_PERMISSION)) {
      manifest.permission.push({
        $: {
          'android:name': MIGRATION_PERMISSION,
          'android:protectionLevel': 'signature',
        },
      });
    }
    if (Array.isArray(manifest['uses-permission'])) {
      manifest['uses-permission'] = manifest['uses-permission'].filter(
        p => p.$?.['android:name'] !== MIGRATION_PERMISSION,
      );
    }
    if (Array.isArray(queries.package)) {
      queries.package = queries.package.filter(
        p => p.$?.['android:name'] !== LEGACY_PACKAGE,
      );
    }
    if (Array.isArray(queries.provider)) {
      queries.provider = queries.provider.filter(
        p => p.$?.['android:authorities'] !== MIGRATION_AUTHORITY,
      );
    }
    if (manifestApp) {
      if (!manifestApp.provider) manifestApp.provider = [];
      const hasMigrationProvider = manifestApp.provider.some(
        p =>
          p.$ &&
          (p.$['android:authorities'] === MIGRATION_AUTHORITY ||
            p.$['android:name'] === '.MigrationContentProvider' ||
            p.$['android:name'] === 'com.vega.MigrationContentProvider'),
      );
      if (!hasMigrationProvider) {
        manifestApp.provider.push({
          $: {
            'android:name': '.MigrationContentProvider',
            'android:authorities': MIGRATION_AUTHORITY,
            'android:exported': 'true',
            'android:readPermission': MIGRATION_PERMISSION,
          },
        });
      }
    }
  } else {
    if (Array.isArray(manifest.permission)) {
      manifest.permission = manifest.permission.filter(
        p => p.$?.['android:name'] !== MIGRATION_PERMISSION,
      );
    }
    if (!manifest['uses-permission']) manifest['uses-permission'] = [];
    if (!manifest['uses-permission'].some(p => p.$?.['android:name'] === MIGRATION_PERMISSION)) {
      manifest['uses-permission'].push({
        $: {'android:name': MIGRATION_PERMISSION},
      });
    }
    if (!queries.package) queries.package = [];
    if (!queries.package.some(p => p.$?.['android:name'] === LEGACY_PACKAGE)) {
      queries.package.push({$: {'android:name': LEGACY_PACKAGE}});
    }
    if (!queries.provider) queries.provider = [];
    if (!queries.provider.some(p => p.$?.['android:authorities'] === MIGRATION_AUTHORITY)) {
      queries.provider.push({$: {'android:authorities': MIGRATION_AUTHORITY}});
    }
    if (manifestApp && Array.isArray(manifestApp.provider)) {
      manifestApp.provider = manifestApp.provider.filter(
        p =>
          !(
            p.$ &&
            (p.$['android:authorities'] === MIGRATION_AUTHORITY ||
              p.$['android:name'] === '.MigrationContentProvider' ||
              p.$['android:name'] === 'com.vega.MigrationContentProvider' ||
              p.$['android:name'] === `${packageName}.MigrationContentProvider`)
          ),
      );
    }
  }

  return manifest;
}

// Discord Social SDK is proprietary and never committed. Builds include Rich
// Presence only when DISCORD_SDK_AAR points at discord_partner_sdk.aar.
function discordSdkAar(projectRoot) {
  const configured = (process.env.DISCORD_SDK_AAR || '').trim();
  if (!configured) return null;
  const resolved = path.resolve(projectRoot, configured);
  return fs.existsSync(resolved) ? resolved : null;
}

function withCustomNativeModules(config) {
  config = withProjectBuildGradle(config, cfg => {
    const frescoMarker = '// Vega: Fresco image reference lifetime fix (issue #637).';
    if (!cfg.modResults.contents.includes(frescoMarker)) {
      // RN 0.86 still selects 3.6.0. Fresco 3.7.0 includes upstream #2839:
      // read image info before drawable callbacks can close its reference.
      // Align the entire group, including optional GIF/WebP and OkHttp modules.
      cfg.modResults.contents += `
${frescoMarker}
allprojects {
    configurations.configureEach {
        resolutionStrategy.eachDependency { details ->
            if (details.requested.group == 'com.facebook.fresco') {
                details.useVersion '3.7.0'
                details.because 'Fresco 3.7 fixes the closed image reference startup crash (#637)'
            }
        }
    }
}
`;
    }
    const marker = '// Vega: align Media3 with react-native-video and its FFmpeg decoder.';
    if (!cfg.modResults.contents.includes(marker)) {
      cfg.modResults.contents += `
${marker}
allprojects {
    configurations.configureEach {
        resolutionStrategy.eachDependency { details ->
            if (details.requested.group == 'androidx.media3') {
                details.useVersion '1.8.0'
                details.because 'react-native-video and the FFmpeg decoder require the Media3 1.8 API'
            }
        }
    }
}
`;
    }
    return cfg;
  });
  // 1. Copy the files over
  config = withDangerousMod(config, [
    'android',
    async cfg => {
      const projectRoot = cfg.modRequest.projectRoot;
      const packageName = cfg.android?.package || 'com.vega';
      const packagePath = packageName.replace(/\./g, '/');
      const targetDir = path.join(
        projectRoot,
        'android',
        'app',
        'src',
        'main',
        'java',
        packagePath,
      );

      fs.mkdirSync(targetDir, {recursive: true});

      // Copy from native-src/android/com/vega
      const sourceDir = path.join(
        projectRoot,
        'native-src',
        'android',
        'com',
        'vega',
      );

      if (fs.existsSync(sourceDir)) {
        const isPlayStore = cfg.extra?.isPlayStore === true;
        const files = fs.readdirSync(sourceDir);
        for (const file of files) {
          if (file.endsWith('.kt') || file.endsWith('.java')) {
            const sourceFile = path.join(sourceDir, file);
            const targetFile = path.join(targetDir, file);
            if (file === 'PlayBillingModule.kt' && !isPlayStore) {
              fs.rmSync(targetFile, {force: true});
              continue;
            }

            // Read the file and update the package name
            let content = fs.readFileSync(sourceFile, 'utf8');
            if (file === 'HttpDownloadPackage.kt' && isPlayStore) {
              content = content.replace(
                /^([ \t]*)PlayUpdateModule\(reactContext\),/m,
                '$&\n$1PlayBillingModule(reactContext),',
              );
              if (!content.includes('PlayBillingModule(reactContext),')) {
                throw new Error('Could not register Google Play Billing');
              }
            }
            content = content.replace(
              /^package com\.vega(;?)$/m,
              (_, terminator) => `package ${packageName}${terminator}`,
            );
            // Imports between these files must follow the package rename,
            // or variant builds (e.g. vega.app) cannot resolve com.vega.*.
            content = content.replace(
              /^import com\.vega\./gm,
              `import ${packageName}.`,
            );

            fs.writeFileSync(targetFile, content, 'utf8');
          }
        }
      }

      const discordAar = discordSdkAar(projectRoot);
      const discordSrc = path.join(projectRoot, 'native-src', 'android', 'discord');
      const discordKt = path.join(targetDir, 'DiscordPresenceModule.kt');
      if (discordAar) {
        let kt = fs.readFileSync(path.join(discordSrc, 'DiscordPresenceModule.kt'), 'utf8');
        kt = kt.replace(/^package com\.vega$/m, `package ${packageName}`);
        fs.writeFileSync(discordKt, kt, 'utf8');
        const pkgFile = path.join(targetDir, 'HttpDownloadPackage.kt');
        let pkg = fs.readFileSync(pkgFile, 'utf8');
        if (!pkg.includes('DiscordPresenceModule(reactContext),')) {
          pkg = pkg.replace(/^([ \t]*)HttpDownloadModule\(reactContext\),/m, '$1HttpDownloadModule(reactContext),\n$1DiscordPresenceModule(reactContext),');
          if (!pkg.includes('DiscordPresenceModule(reactContext),')) throw new Error('Could not register Discord Rich Presence');
          fs.writeFileSync(pkgFile, pkg, 'utf8');
        }
      } else {
        fs.rmSync(discordKt, {force: true});
      }

      // Copy jniLibs if present
      const sourceJniDir = path.join(projectRoot, 'native-src', 'android', 'jniLibs');
      const targetJniDir = path.join(projectRoot, 'android', 'app', 'src', 'main', 'jniLibs');
      if (fs.existsSync(sourceJniDir)) {
        fs.cpSync(sourceJniDir, targetJniDir, {recursive: true});
      }

      // Copy custom JNI C++ sources and ensure CMake builds vegaffmpegvideo
      const sourceJniCppDir = path.join(projectRoot, 'native-src', 'android', 'jni', 'vega');
      const targetJniDirRoot = path.join(projectRoot, 'android', 'app', 'src', 'main', 'jni');
      const targetJniCppDir = path.join(targetJniDirRoot, 'vega');
      if (fs.existsSync(sourceJniCppDir)) {
        fs.mkdirSync(targetJniCppDir, {recursive: true});
        const jniPackagePath = packagePath.replace(/\\/g, '/');
        for (const file of fs.readdirSync(sourceJniCppDir)) {
          if (file.endsWith('.cpp') || file.endsWith('.h')) {
            let jniContent = fs.readFileSync(path.join(sourceJniCppDir, file), 'utf8');
            jniContent = jniContent.replace(/com\/vega\/FfmpegVideoDecoder/g, `${jniPackagePath}/FfmpegVideoDecoder`);
            fs.writeFileSync(path.join(targetJniCppDir, file), jniContent, 'utf8');
          }
        }
        const cmakePath = path.join(targetJniDirRoot, 'CMakeLists.txt');
        if (fs.existsSync(cmakePath)) {
          let cmake = fs.readFileSync(cmakePath, 'utf8');
          if (!cmake.includes('vegaffmpegvideo')) {
            cmake +=
              '\nadd_library(vegaffmpegvideo SHARED vega/vega_ffmpeg_video.cpp)\n' +
              'target_compile_features(vegaffmpegvideo PRIVATE cxx_std_17)\n' +
              'target_link_libraries(vegaffmpegvideo android log dl EGL GLESv2)\n';
            fs.writeFileSync(cmakePath, cmake, 'utf8');
          }
        }
      }

      {
        const discordAar = discordSdkAar(projectRoot);
        const cmakePath = path.join(targetJniDirRoot, 'CMakeLists.txt');
        const discordCpp = path.join(targetJniDirRoot, 'discord', 'vega_discord_presence.cpp');
        const jniName = packageName.replace(/_/g, '_1').replace(/\./g, '_');
        if (discordAar && fs.existsSync(cmakePath)) {
          fs.mkdirSync(path.dirname(discordCpp), {recursive: true});
          let cpp = fs.readFileSync(path.join(projectRoot, 'native-src', 'android', 'discord', 'vega_discord_presence.cpp'), 'utf8');
          cpp = cpp.replace('Java_com_vega_DiscordPresenceModule_', `Java_${jniName}_DiscordPresenceModule_`);
          fs.writeFileSync(discordCpp, cpp, 'utf8');
          let cmake = fs.readFileSync(cmakePath, 'utf8');
          if (!cmake.includes('vegadiscord')) {
            cmake +=
              '\nfind_package(discord_partner_sdk REQUIRED CONFIG)\n' +
              'add_library(vegadiscord SHARED discord/vega_discord_presence.cpp)\n' +
              'target_compile_features(vegadiscord PRIVATE cxx_std_17)\n' +
              'target_link_libraries(vegadiscord discord_partner_sdk::discord_partner_sdk android log)\n';
            fs.writeFileSync(cmakePath, cmake, 'utf8');
          }
        } else {
          fs.rmSync(discordCpp, {force: true});
        }
      }

      // Speed-optimized FFmpegKit from scripts/build-ffmpeg.sh. It replaces the
      // Maven artifact's size-optimized arm64 libraries and supplies ARMv7.
      const ffmpeg = path.join(projectRoot, '.native', 'ffmpeg');
      let copiedFfmpeg = false;
      for (const abi of ['armeabi-v7a', 'arm64-v8a']) {
        if (!fs.existsSync(path.join(ffmpeg, abi))) continue;
        fs.cpSync(path.join(ffmpeg, abi), path.join(targetJniDir, abi), {recursive: true});
        copiedFfmpeg = true;
      }
      const licenses = path.join(ffmpeg, 'licenses');
      if (copiedFfmpeg && fs.existsSync(licenses)) {
        fs.cpSync(licenses, path.join(projectRoot, 'android/app/src/main/assets/ffmpeg'), {recursive: true});
      }

      return cfg;
    },
  ]);

  // 2. Add packages and DoH factory registration to MainApplication.kt
  config = withMainApplication(config, cfg => {
    let currentContents = cfg.modResults.contents;

    const packagesToAdd = [
      'DohPackage()',
      'WarpPackage()',
      'ByeDpiPackage()',
      'HttpDownloadPackage()',
      'TorrentPackage()',
      'LauncherIconPackage()',
      'VideoThumbnailPackage()',
      'AmbientVideoPackage()',
      'VideoDecoderPackage()',
      'ExternalAppsPackage()',
      'ProviderHttpPackage()',
      'RemoteDeliveryPackage()',
      'DlnaPackage()',
      'VideoIntentPackage()',
      'AnimatedSplashPackage()',
      'EpisodeCheckPackage()',
      'TvCursorPackage()',
      'VegaFrescoPackage()',
    ];

    for (const pkg of packagesToAdd) {
      if (!currentContents.includes(`add(${pkg})`)) {
        currentContents = currentContents.replace(
          /PackageList\(this\)\.packages\.apply \{\n/,
          match => `${match}              add(${pkg})\n`,
        );
      }
    }

    cfg.modResults.contents = currentContents;
    return cfg;
  });

  // 2b. Survive prebuild: RN 0.86 asserts when onHostPause sees a stale activity.
  // That assertion is fatal in release builds, so force the skip flag on.
  config = withMainApplication(config, cfg => {
    let contents = cfg.modResults.contents;
    const hostPauseMarker =
      'ReactNativeFeatureFlags.dangerouslyForceOverride';
    if (!contents.includes(hostPauseMarker)) {
      for (const importLine of [
        'import com.facebook.react.internal.featureflags.ReactNativeFeatureFlags',
        'import com.facebook.react.internal.featureflags.ReactNativeNewArchitectureFeatureFlagsDefaults',
      ]) {
        if (!contents.includes(importLine)) {
          contents = contents.replace(
            /^(package .+\n)/m,
            match => `${match}\n${importLine}\n`,
          );
        }
      }
      // Must run after loadReactNative: it initializes SoLoader and already
      // calls override() once, and override() cannot be called twice.
      contents = contents.replace(
        /loadReactNative\(this\)\n/,
        match => `${match}    ReactNativeFeatureFlags.dangerouslyForceOverride(
      object : ReactNativeNewArchitectureFeatureFlagsDefaults() {
        override fun skipActivityIdentityAssertionOnHostPause(): Boolean = true
      },
    )
`,
      );
    }
    cfg.modResults.contents = contents;
    return cfg;
  });

  // 2c. Release Fresco in-memory bitmap caches when UI is hidden / backgrounded.
  config = withMainApplication(config, cfg => {
    cfg.modResults.contents = injectTrimMemoryFrescoClear(cfg.modResults.contents);
    return cfg;
  });

  // 3. Add necessary dependencies to app/build.gradle
  config = withAppBuildGradle(config, cfg => {
    let contents = cfg.modResults.contents;

    // Discord Rich Presence: link the private Social SDK AAR only when provided.
    {
      const discordAar = discordSdkAar(cfg.modRequest.projectRoot);
      const marker = '// Vega: Discord Social SDK';
      if (discordAar && !contents.includes(marker)) {
        const aarPath = discordAar.replace(/\\/g, '/');
        contents = contents.replace(
          /dependencies\s*\{/,
          match => `${match}\n    ${marker}\n    implementation files('${aarPath}')\n`,
        );
        contents = contents.replace(
          /android\s*\{/,
          match => `${match}\n    buildFeatures { prefab true }\n`,
        );
      }
    }

    // Add okhttp-dnsoverhttps if not present
    if (!contents.includes('okhttp-dnsoverhttps')) {
      // Find the dependencies block
      contents = contents.replace(
        /dependencies\s*\{/,
        match =>
          `${match}\n    implementation 'com.squareup.okhttp3:okhttp-dnsoverhttps:4.12.0'\n`,
      );
    }

    if (!contents.includes('com.squareup.okhttp3:okhttp:4.12.0')) {
      contents = contents.replace(
        /dependencies\s*\{/,
        match =>
          `${match}\n    implementation 'com.squareup.okhttp3:okhttp:4.12.0'\n`,
      );
    }

    // MediaMetadataRetriever can return the first frame for every timestamp
    // on remote videos. Media3's frame extractor performs a real HTTP/HLS seek.
    if (!contents.includes('androidx.media3:media3-transformer')) {
      contents = contents.replace(
        /dependencies\s*\{/,
        match =>
          `${match}\n    implementation 'androidx.media3:media3-transformer:1.8.0'\n`,
      );
    }

    // The authenticated preview extractor uses Media3's callback future adapter.
    if (!contents.includes('androidx.concurrent:concurrent-futures')) {
      contents = contents.replace(
        /dependencies\s*\{/,
        match => `${match}\n    implementation 'androidx.concurrent:concurrent-futures:1.2.0'\n`,
      );
    }

    // Read the active player and rendering surface for confirmed HDR status.
    if (!contents.includes('androidx.work:work-runtime-ktx')) {
      contents = contents.replace(
        /dependencies\s*\{/,
        match => `${match}\n    implementation 'androidx.work:work-runtime-ktx:2.10.0'\n`,
      );
    }

    if (!contents.includes('androidx.webkit:webkit')) {
      contents = contents.replace(
        /dependencies\s*\{/,
        match => `${match}\n    implementation 'androidx.webkit:webkit:1.14.0'\n`,
      );
    }
    if (!contents.includes('androidx.media3:media3-ui')) {
      contents = contents.replace(
        /dependencies\s*\{/,
        match => `${match}\n    implementation 'androidx.media3:media3-ui:1.8.0'\n`,
      );
    }

    if (!contents.includes('androidx.media3:media3-muxer')) {
      contents = contents.replace(
        /dependencies\s*\{/,
        match => `${match}\n    implementation 'androidx.media3:media3-muxer:1.8.0'\n`,
      );
    }

    // Make sure nanohttpd and libtorrent4j are re-added during prebuild
    if (!contents.includes('org.nanohttpd:nanohttpd')) {
      contents = contents.replace(
        /dependencies\s*\{/,
        match =>
          `${match}\n    implementation 'org.nanohttpd:nanohttpd:2.3.1'\n`,
      );
    }

    if (!contents.includes('ffmpeg-kit-https')) {
      contents = contents.replace(
        /dependencies\s*\{/,
        match =>
          `${match}\n    implementation 'dev.ffmpegkit-maintained:ffmpeg-kit-https:8.1.9'\n`,
      );
    }

    // Keep pre-existing native projects aligned with the source-built JNI API.
    contents = contents.replace(/dev\.ffmpegkit-maintained:ffmpeg-kit-https:[^'"\s]+/g,
      'dev.ffmpegkit-maintained:ffmpeg-kit-https:8.1.9');
    // Replace any earlier FFmpegKit guard block in an existing Expo prebuild.
    contents = contents.replace(
      /\r?\n\/\/ Vega: require complete ARMv7 FFmpegKit in release builds[\s\S]*?dependsOn\(verifyFfmpegArmv7\)\r?\n\}\r?\n?/,
      '\n',
    );
    contents = contents.replace(
      /\r?\n\/\/ Vega: require speed-built FFmpegKit in release builds[\s\S]*?dependsOn\(verifyFfmpegNative\)\r?\n\}\r?\n?/,
      '\n',
    );
    const ffmpegGuard = '// Vega: require speed-built FFmpegKit in release builds';
    if (!contents.includes(ffmpegGuard)) contents += `
${ffmpegGuard}
def vegaFfmpegLibs = ['ffmpegkit', 'ffmpegkit_abidetect', 'avcodec', 'avformat', 'avutil', 'avfilter', 'avdevice', 'swresample', 'swscale']
// When speed-built arm64 libraries are copied into src/main/jniLibs, AGP visits
// project jniLibs before the Maven AAR; pickFirsts avoids duplicate-file warnings
// and future AGP errors while preserving local Maven fallback when absent.
android.packaging.jniLibs.pickFirsts.addAll(
    vegaFfmpegLibs.collect { "lib/arm64-v8a/lib\${it}.so" }
)
def verifyFfmpegNative = tasks.register('verifyFfmpegNative') {
    doLast {
        // ARMv7 has no Maven libraries. CI must also replace the Maven
        // artifact's size-optimized arm64 libraries; local builds may use them.
        def ci = (System.getenv('CI') ?: '').toLowerCase() in ['true', '1'] || System.getenv('GITHUB_ACTIONS') == 'true'
        android.defaultConfig.ndk.abiFilters.each { abi ->
            vegaFfmpegLibs.each { name ->
                def library = file("src/main/jniLibs/" + abi + "/lib" + name + ".so")
                if (library.isFile()) return
                def message = "Missing speed-built FFmpegKit: " + library + ". Run bash scripts/build-ffmpeg.sh before Expo prebuild."
                if (abi == 'armeabi-v7a' || ci) throw new GradleException(message)
                logger.warn(message + " Falling back to the slower Maven build.")
            }
        }
    }
}
tasks.configureEach { task ->
    if (task.name.startsWith('merge') && task.name.endsWith('ReleaseNativeLibs')) task.dependsOn(verifyFfmpegNative)
}
`;

    if (!contents.includes('libtorrent4j:2.1.0-39')) {
      contents = contents.replace(
        /dependencies\s*\{/,
        match =>
          `${match}\n    implementation 'org.libtorrent4j:libtorrent4j:2.1.0-39'\n    implementation 'org.libtorrent4j:libtorrent4j-android-arm64:2.1.0-39'\n`,
      );
    }

    if (!contents.includes('com.google.android.play:app-update:')) {
      contents = contents.replace(
        /dependencies\s*\{/,
        match =>
          `${match}\n    implementation 'com.google.android.play:app-update:2.1.0'\n`,
      );
    }

    contents = contents.replace(
      /^[ \t]*implementation 'com\.android\.billingclient:billing:[^']+'\r?\n/gm,
      '',
    );
    if (cfg.extra?.isPlayStore === true) {
      contents = contents.replace(
        /dependencies\s*\{/,
        "$&\n    implementation 'com.android.billingclient:billing:9.2.1'",
      );
    }

    cfg.modResults.contents = contents;
    return cfg;
  });

  // 4. Ensure RemoteDeliveryService is declared in AndroidManifest.xml
  config = withAndroidManifest(config, cfg => {
    const manifest = cfg.modResults.manifest;
    // The Discord SDK AAR asks for BLUETOOTH_CONNECT for voice chat. Rich Presence
    // never uses it, so strip it from the merged manifest.
    if (discordSdkAar(cfg.modRequest.projectRoot)) {
      manifest.$ = manifest.$ || {};
      manifest.$['xmlns:tools'] = manifest.$['xmlns:tools'] || 'http://schemas.android.com/tools';
      if (!manifest['uses-permission']) manifest['uses-permission'] = [];
      const name = 'android.permission.BLUETOOTH_CONNECT';
      if (!manifest['uses-permission'].some(p => p.$?.['android:name'] === name)) {
        manifest['uses-permission'].push({$: {'android:name': name, 'tools:node': 'remove'}});
      }
    }
    if (!manifest.queries) manifest.queries = [];
    if (!manifest.queries[0]) manifest.queries[0] = {};
    const queries = manifest.queries[0];
    if (!queries.intent) queries.intent = [];
    for (const [scheme, mime] of [['https', 'video/*'], ['http', 'video/*'], ['content', 'video/*'], ['https', 'application/octet-stream'], ['http', 'application/octet-stream'], ['magnet', null]]) {
      if (!queries.intent.some(item => item.data?.some(data => data.$?.['android:scheme'] === scheme && (data.$?.['android:mimeType'] || null) === mime))) {
        queries.intent.push({action: [{$: {'android:name': 'android.intent.action.VIEW'}}], data: [{$: {'android:scheme': scheme, ...(mime ? {'android:mimeType': mime} : {})}}]});
      }
    }
    const packageName = cfg.android?.package || LEGACY_PACKAGE;
    configureMigrationManifest(manifest, packageName);
    const app = cfg.modResults.manifest.application?.[0];
    if (app) {
      if (!app.service) app.service = [];
      const serviceName = '.RemoteDeliveryService';
      const exists = app.service.some(
        s => s.$ && (s.$['android:name'] === serviceName || s.$['android:name'] === 'com.vega.RemoteDeliveryService'),
      );
      if (!exists) {
        app.service.push({
          $: {
            'android:name': serviceName,
            'android:exported': 'false',
            'android:foregroundServiceType': 'mediaPlayback',
            'android:stopWithTask': 'false',
          },
        });
      }
      const deliveryService = app.service.find(
        s => s.$ && (s.$['android:name'] === serviceName || s.$['android:name'] === 'com.vega.RemoteDeliveryService'),
      );
      if (deliveryService) deliveryService.$['android:stopWithTask'] = 'false';
      const proxyServiceName = '.CommonProxyService';
      const proxyExists = app.service.some(
        s => s.$ && (s.$['android:name'] === proxyServiceName || s.$['android:name'] === 'com.vega.CommonProxyService'),
      );
      if (!proxyExists) {
        app.service.push({
          $: {
            'android:name': proxyServiceName,
            'android:exported': 'false',
            'android:foregroundServiceType': 'dataSync',
            'android:process': ':proxy',
            'android:stopWithTask': 'false',
          },
        });
      }
      const proxyService = app.service.find(
        s => s.$ && (s.$['android:name'] === proxyServiceName || s.$['android:name'] === 'com.vega.CommonProxyService'),
      );
      if (proxyService) {
        proxyService.$['android:exported'] = 'false';
        proxyService.$['android:foregroundServiceType'] = 'dataSync';
        proxyService.$['android:process'] = ':proxy';
        proxyService.$['android:stopWithTask'] = 'false';
      }
    }
    return cfg;
  });

  return config;
}

withCustomNativeModules.injectTrimMemoryFrescoClear = injectTrimMemoryFrescoClear;
withCustomNativeModules.configureMigrationManifest = configureMigrationManifest;
module.exports = withCustomNativeModules;
