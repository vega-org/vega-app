const fs = require('fs');
const path = require('path');
const vm = require('vm');
const withAndroidAuto = require('../plugins/with-android-auto');

const {
  AUTOMOTIVE_APP_DESC_XML,
  configureAndroidAutoManifest,
  ensureMedia3SessionDependency,
  ensureMedia3OkHttpDependency,
  ensureMedia3Dependencies,
} = withAndroidAuto;

function runAndroidAutoPlugin(env = {}, configOverrides = {}) {
  const mods = {};
  const ctx = {
    module: {exports: {}},
    process: {env: {...env}},
    require(name) {
      if (name === 'expo/config-plugins') {
        return Object.fromEntries(
          ['withAndroidManifest', 'withAppBuildGradle', 'withDangerousMod'].map(
            key => [
              key,
              (cfg, fn) => {
                mods[key] = Array.isArray(fn) ? fn[1] : fn;
                return cfg;
              },
            ],
          ),
        );
      }
      return require(name);
    },
  };
  const pluginPath = path.resolve(__dirname, '../plugins/with-android-auto.js');
  vm.runInNewContext(fs.readFileSync(pluginPath, 'utf8'), ctx);
  ctx.module.exports(configOverrides);
  return mods;
}

function makeManifest(overrides = {}) {
  return {
    'uses-feature': [],
    application: [
      {
        $: {},
        'meta-data': [],
        service: [],
        activity: [
          {
            $: {'android:name': '.MainActivity'},
          },
        ],
        ...overrides,
      },
    ],
  };
}

describe('with-android-auto config plugin helpers', () => {
  test('declares media app descriptor for Android Auto', () => {
    expect(AUTOMOTIVE_APP_DESC_XML).toContain('<automotiveApp>');
    expect(AUTOMOTIVE_APP_DESC_XML).toContain('<uses name="media" />');
  });

  test('configures parked video category and exported MediaLibraryService without distractionOptimized', () => {
    const manifest = makeManifest();
    configureAndroidAutoManifest(manifest, {isTV: false, packageName: 'com.vega'});

    expect(manifest['uses-feature']).toContainEqual({
      $: {
        'android:name': 'android.hardware.type.automotive',
        'android:required': 'false',
      },
    });

    const app = manifest.application[0];
    expect(app.$['android:appCategory']).toBe('video');
    expect(app['meta-data']).toContainEqual({
      $: {
        'android:name': 'com.google.android.gms.car.application',
        'android:resource': '@xml/automotive_app_desc',
      },
    });

    const service = app.service.find(
      item => item.$['android:name'] === '.VegaCarMediaService',
    );
    expect(service).toBeDefined();
    expect(service.$).toEqual({
      'android:name': '.VegaCarMediaService',
      'android:exported': 'true',
      'android:foregroundServiceType': 'mediaPlayback',
      'android:stopWithTask': 'false',
    });
    const actions = service['intent-filter'][0].action.map(
      a => a.$['android:name'],
    );
    expect(actions).toContain('androidx.media3.session.MediaLibraryService');
    expect(actions).toContain('android.media.browse.MediaBrowserService');

    // Never mark video/main activities as distractionOptimized.
    expect(JSON.stringify(manifest)).not.toContain('distractionOptimized');
  });

  test('is idempotent across repeated prebuilds', () => {
    const manifest = makeManifest();
    configureAndroidAutoManifest(manifest, {isTV: false, packageName: 'vega.app'});
    configureAndroidAutoManifest(manifest, {isTV: false, packageName: 'vega.app'});

    const app = manifest.application[0];
    expect(
      manifest['uses-feature'].filter(
        f => f.$['android:name'] === 'android.hardware.type.automotive',
      ),
    ).toHaveLength(1);
    expect(
      app['meta-data'].filter(
        m => m.$['android:name'] === 'com.google.android.gms.car.application',
      ),
    ).toHaveLength(1);
    expect(
      app.service.filter(s => s.$['android:name'] === '.VegaCarMediaService'),
    ).toHaveLength(1);
  });

  test('removes car entries for TV builds', () => {
    const manifest = makeManifest();
    configureAndroidAutoManifest(manifest, {isTV: false, packageName: 'vega.app'});
    configureAndroidAutoManifest(manifest, {isTV: true, packageName: 'vega.app'});

    const app = manifest.application[0];
    expect(
      manifest['uses-feature'].some(
        f => f.$['android:name'] === 'android.hardware.type.automotive',
      ),
    ).toBe(false);
    expect(
      app['meta-data'].some(
        m => m.$['android:name'] === 'com.google.android.gms.car.application',
      ),
    ).toBe(false);
    expect(
      app.service.some(s => s.$['android:name'] === '.VegaCarMediaService'),
    ).toBe(false);
  });

  test('adds media3-session and media3-datasource-okhttp dependencies once', () => {
    const input = 'dependencies {\n    implementation "androidx.core:core:1.0.0"\n}\n';
    const sessionOnce = ensureMedia3SessionDependency(input);
    expect(sessionOnce).toContain("implementation 'androidx.media3:media3-session:1.8.0'");
    expect(ensureMedia3SessionDependency(sessionOnce)).toBe(sessionOnce);

    const okhttpOnce = ensureMedia3OkHttpDependency(input);
    expect(okhttpOnce).toContain(
      "implementation 'androidx.media3:media3-datasource-okhttp:1.8.0'",
    );
    expect(ensureMedia3OkHttpDependency(okhttpOnce)).toBe(okhttpOnce);

    const allOnce = ensureMedia3Dependencies(input);
    const allTwice = ensureMedia3Dependencies(allOnce);
    expect(allOnce).toContain("implementation 'androidx.media3:media3-session:1.8.0'");
    expect(allOnce).toContain(
      "implementation 'androidx.media3:media3-datasource-okhttp:1.8.0'",
    );
    expect(allTwice).toBe(allOnce);
  });

  test('adds compile-scope Media3 dependencies even when EXPO_TV=1', () => {
    const mods = runAndroidAutoPlugin({EXPO_TV: '1'});
    const updated = mods.withAppBuildGradle({
      extra: {isTV: true},
      modResults: {contents: 'dependencies {\n}\n'},
    }).modResults.contents;
    expect(updated).toContain("implementation 'androidx.media3:media3-session:1.8.0'");
    expect(updated).toContain(
      "implementation 'androidx.media3:media3-datasource-okhttp:1.8.0'",
    );
  });
});
