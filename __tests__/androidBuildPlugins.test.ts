const fs = require('fs');
const os = require('os');
const path = require('path');
const withProguardRules = require('../plugins/with-proguard-rules');
const withCustomNativeModules = require('../plugins/with-custom-native-modules');
const withDistributionChannel = require('../plugins/with-distribution-channel');
const distributionChannel = require('../plugins/distributionChannel');

describe('withProguardRules.enableOptimizedProguardFile', () => {
  it('rewrites double-quoted proguard-android.txt while preserving proguard-rules.pro', () => {
    const input =
      'proguardFiles getDefaultProguardFile("proguard-android.txt"), "proguard-rules.pro"\n';
    const output = withProguardRules.enableOptimizedProguardFile(input);

    expect(output).toBe(
      'proguardFiles getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro"\n',
    );
  });

  it('rewrites single-quoted proguard-android.txt with whitespace and is idempotent', () => {
    const input =
      "proguardFiles getDefaultProguardFile( 'proguard-android.txt' ), 'proguard-rules.pro'\n";
    const once = withProguardRules.enableOptimizedProguardFile(input);
    const twice = withProguardRules.enableOptimizedProguardFile(once);

    expect(once).toBe(
      'proguardFiles getDefaultProguardFile("proguard-android-optimize.txt"), \'proguard-rules.pro\'\n',
    );
    expect(twice).toBe(once);
  });

  it('appends @expo/ui, Pika, and parameter-name keep rules idempotently', () => {
    const base = '# base rules\n';
    const once = withProguardRules.appendProjectProguardRules(base, 'vega.app');
    const twice = withProguardRules.appendProjectProguardRules(once, 'vega.app');

    expect(once).toContain('-keepparameternames');
    expect(once).toContain('MethodParameters');
    expect(once).toContain('-keep class expo.modules.ui.** { *; }');
    expect(once).toContain('-keep class io.github.lukmccall.pika.** { *; }');
    expect(once).toContain('-keep class vega.app.** { *; }');
    expect(twice).toBe(once);
  });
});

describe('withCustomNativeModules.injectTrimMemoryFrescoClear', () => {
  const sampleMainAppLf = [
    'package com.vega',
    '',
    'import android.app.Application',
    'import android.content.res.Configuration',
    '',
    'class MainApplication : Application() {',
    '  override fun onCreate() {',
    '    super.onCreate()',
    '    loadReactNative(this)',
    '    ApplicationLifecycleDispatcher.onApplicationCreate(this)',
    '  }',
    '',
    '  override fun onConfigurationChanged(newConfig: Configuration) {',
    '    super.onConfigurationChanged(newConfig)',
    '    ApplicationLifecycleDispatcher.onConfigurationChanged(this, newConfig)',
    '  }',
    '}',
    '',
  ].join('\n');

  const sampleMainAppCrlf = sampleMainAppLf.replace(/\n/g, '\r\n');

  it('imports OkHttp once and registers it in both processes on clean prebuild', () => {
    const output = withCustomNativeModules.injectTrimMemoryFrescoClear(sampleMainAppLf);
    expect(output.match(/^import com\.facebook\.react\.modules\.network\.OkHttpClientProvider$/gm)).toHaveLength(1);
    const factory = 'OkHttpClientProvider.setOkHttpClientFactory(DohOkHttpFactory(cacheDir))';
    expect(output).toContain('if (isProxyProcess()) {\n      ' + factory + '\n      return');
    expect(output).toContain('loadReactNative(this)\n    ' + factory);
  });

  it('injects proxy process guard and VegaFrescoConfig.onTrimMemory into LF MainApplication.kt idempotently', () => {
    const once = withCustomNativeModules.injectTrimMemoryFrescoClear(sampleMainAppLf);
    const twice = withCustomNativeModules.injectTrimMemoryFrescoClear(once);

    expect(once).toContain('private fun isProxyProcess(): Boolean = getProcessName().endsWith(":proxy")');
    expect(once).toContain('if (isProxyProcess()) {');
    expect(once).toContain('OkHttpClientProvider.setOkHttpClientFactory(DohOkHttpFactory(cacheDir))');
    expect(once).toContain('if (!isProxyProcess()) {');
    expect(once).toContain('override fun onTrimMemory(level: Int)');
    expect(once).toContain('VegaFrescoConfig.onTrimMemory(level)');
    expect(twice).toBe(once);
  });

  it('preserves CRLF line endings when injecting into CRLF MainApplication.kt', () => {
    const output = withCustomNativeModules.injectTrimMemoryFrescoClear(sampleMainAppCrlf);

    expect(output).toContain('\r\n');
    expect(output.replace(/\r\n/g, '')).not.toContain('\n');
    expect(output).toContain('override fun onTrimMemory(level: Int)');
    expect(output).toContain('VegaFrescoConfig.onTrimMemory(level)');
    expect(withCustomNativeModules.injectTrimMemoryFrescoClear(output)).toBe(output);
  });
});

describe('distributionChannel and withDistributionChannel', () => {
  const sampleGradle = `android {
    namespace 'com.vega'
    defaultConfig {
        applicationId 'com.vega'
        versionCode 226
        versionName "5.7.0"

        buildConfigField "String", "REACT_NATIVE_RELEASE_LEVEL", "\\"stable\\""
    }
}
`;

  it('resolves distribution channels from environment variables', () => {
    expect(distributionChannel.resolveDistributionChannel({APP_VARIANT: 'playstore', GITHUB_ACTIONS: 'true'})).toEqual({
      isPlayStore: true,
      channel: 'playstore',
    });
    expect(distributionChannel.resolveDistributionChannel({APP_VARIANT: 'standalone', GITHUB_ACTIONS: 'true'})).toEqual({
      isPlayStore: false,
      channel: 'github',
    });
    expect(distributionChannel.resolveDistributionChannel({})).toEqual({
      isPlayStore: false,
      channel: 'standalone',
    });
  });

  it('uses APP_VARIANT override or persisted android/.vega-distribution.json for autolinking', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vega-dist-'));
    try {
      expect(distributionChannel.resolveAutolinkIsPlayStore(tmpRoot, {})).toBe(false);

      const markerPath = path.join(tmpRoot, distributionChannel.DISTRIBUTION_MARKER_RELATIVE_PATH);
      fs.mkdirSync(path.dirname(markerPath), {recursive: true});
      fs.writeFileSync(markerPath, JSON.stringify({isPlayStore: true, channel: 'playstore'}), 'utf8');

      expect(distributionChannel.resolveAutolinkIsPlayStore(tmpRoot, {})).toBe(true);
      expect(distributionChannel.resolveAutolinkIsPlayStore(tmpRoot, {APP_VARIANT: 'standalone'})).toBe(false);
    } finally {
      fs.rmSync(tmpRoot, {recursive: true, force: true});
    }
  });

  it('injects buildConfigFields and policy tasks idempotently and updates cleanly across variants', () => {
    const standalone = withDistributionChannel.injectDistributionConfig(sampleGradle, {
      isPlayStore: false,
      channel: 'standalone',
    });
    expect(withDistributionChannel.injectDistributionConfig(standalone, {
      isPlayStore: false,
      channel: 'standalone',
    })).toBe(standalone);
    expect(standalone).toContain('buildConfigField "boolean", "IS_PLAYSTORE_BUILD", "false"');
    expect(standalone).toContain('buildConfigField "String", "DISTRIBUTION_CHANNEL", "\\"standalone\\""');
    expect(standalone).toContain("tasks.register('verifyDistributionPolicy')");
    expect(standalone).toContain("tasks.register('verifyBundleVariant')");
    expect(standalone).toContain('layout.buildDirectory');
    expect(standalone).not.toContain('project.buildDir');

    const playstore = withDistributionChannel.injectDistributionConfig(standalone, {
      isPlayStore: true,
      channel: 'playstore',
    });
    expect(playstore.match(/buildConfigField "boolean", "IS_PLAYSTORE_BUILD"/g)).toHaveLength(1);
    expect(playstore).toContain('buildConfigField "boolean", "IS_PLAYSTORE_BUILD", "true"');
    expect(playstore).toContain('buildConfigField "String", "DISTRIBUTION_CHANNEL", "\\"playstore\\""');
  });

  it('injects Play Store autolink --exclude flags in settings.gradle idempotently and clears on standalone', () => {
    const baseSettings = `extensions.configure(com.facebook.react.ReactSettingsExtension) { ex ->
  if (System.getenv('EXPO_USE_COMMUNITY_AUTOLINKING') == '1') {
    ex.autolinkLibrariesFromCommand()
  } else {
    ex.autolinkLibrariesFromCommand(expoAutolinking.rnConfigCommand)
  }
}
`;
    const play = withDistributionChannel.injectSettingsGradleAutolinkExclusions(
      baseSettings,
      {isPlayStore: true},
    );
    expect(
      withDistributionChannel.injectSettingsGradleAutolinkExclusions(play, {
        isPlayStore: true,
      }),
    ).toBe(play);
    expect(play).toContain(
      "expoAutolinking.rnConfigCommand + ['--exclude', '@himanshu8443/react-native-apk-installer', '--exclude', '@react-native-firebase/app', '--exclude', '@react-native-firebase/analytics', '--exclude', '@react-native-firebase/crashlytics']",
    );

    const standalone =
      withDistributionChannel.injectSettingsGradleAutolinkExclusions(play, {
        isPlayStore: false,
      });
    expect(standalone).toBe(baseSettings);
  });
});

describe('withCustomNativeModules.configureMigrationManifest', () => {
  it('configures producer permission/provider on com.vega and consumer queries/uses-permission on vega.app', () => {
    const manifest: any = {
      $: {'xmlns:android': 'http://schemas.android.com/apk/res/android'},
      application: [{$: {'android:name': '.MainApplication'}}],
    };

    withCustomNativeModules.configureMigrationManifest(manifest, 'com.vega');
    withCustomNativeModules.configureMigrationManifest(manifest, 'com.vega');
    expect(manifest.permission).toEqual([
      {$: {'android:name': 'com.vega.permission.MIGRATE_DATA', 'android:protectionLevel': 'signature'}},
    ]);
    expect(manifest.application[0].provider).toEqual([
      {
        $: {
          'android:name': '.MigrationContentProvider',
          'android:authorities': 'com.vega.migration',
          'android:exported': 'true',
          'android:readPermission': 'com.vega.permission.MIGRATE_DATA',
        },
      },
    ]);
    expect(manifest['uses-permission']).toBeUndefined();

    withCustomNativeModules.configureMigrationManifest(manifest, 'vega.app');
    withCustomNativeModules.configureMigrationManifest(manifest, 'vega.app');
    expect(manifest.permission).toEqual([]);
    expect(manifest['uses-permission']).toEqual([
      {$: {'android:name': 'com.vega.permission.MIGRATE_DATA'}},
    ]);
    expect(manifest.queries[0].package).toEqual([{$: {'android:name': 'com.vega'}}]);
    expect(manifest.queries[0].provider).toEqual([{$: {'android:authorities': 'com.vega.migration'}}]);
    expect(manifest.application[0].provider).toEqual([]);
  });
});
