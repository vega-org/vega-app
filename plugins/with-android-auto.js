const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
} = require('expo/config-plugins');

const CAR_APP_META_NAME = 'com.google.android.gms.car.application';
const CAR_APP_DESC_RESOURCE = '@xml/automotive_app_desc';
const AUTOMOTIVE_FEATURE_NAME = 'android.hardware.type.automotive';
const CAR_MEDIA_SERVICE_NAME = '.VegaCarMediaService';
const MEDIA_LIBRARY_ACTION = 'androidx.media3.session.MediaLibraryService';
const MEDIA_BROWSER_ACTION = 'android.media.browse.MediaBrowserService';
const MEDIA3_SESSION_DEP = "implementation 'androidx.media3:media3-session:1.8.0'";
const MEDIA3_OKHTTP_DEP =
  "implementation 'androidx.media3:media3-datasource-okhttp:1.8.0'";

const AUTOMOTIVE_APP_DESC_XML = `<?xml version="1.0" encoding="utf-8"?>
<automotiveApp>
  <uses name="media" />
</automotiveApp>
`;

function resolveIsTV(cfg) {
  return (
    cfg?.extra?.isTV === true ||
    process.env.EXPO_TV === '1' ||
    process.env.APP_VARIANT === 'tv'
  );
}

function isCarMediaServiceEntry(service, packageName) {
  const name = service?.$?.['android:name'];
  return (
    name === CAR_MEDIA_SERVICE_NAME ||
    name === 'com.vega.VegaCarMediaService' ||
    (packageName && name === `${packageName}.VegaCarMediaService`)
  );
}

function configureAndroidAutoManifest(manifest, options = {}) {
  const {isTV = false, packageName = 'com.vega'} = options;
  const app = manifest?.application?.[0];

  if (isTV) {
    if (Array.isArray(manifest['uses-feature'])) {
      manifest['uses-feature'] = manifest['uses-feature'].filter(
        item => item?.$?.['android:name'] !== AUTOMOTIVE_FEATURE_NAME,
      );
    }
    if (app) {
      if (Array.isArray(app['meta-data'])) {
        app['meta-data'] = app['meta-data'].filter(
          item => item?.$?.['android:name'] !== CAR_APP_META_NAME,
        );
      }
      if (Array.isArray(app.service)) {
        app.service = app.service.filter(
          service => !isCarMediaServiceEntry(service, packageName),
        );
      }
    }
    return manifest;
  }

  manifest['uses-feature'] = manifest['uses-feature'] || [];
  const automotiveFeature = manifest['uses-feature'].find(
    item => item?.$?.['android:name'] === AUTOMOTIVE_FEATURE_NAME,
  );
  if (automotiveFeature) {
    automotiveFeature.$['android:required'] = 'false';
  } else {
    manifest['uses-feature'].push({
      $: {'android:name': AUTOMOTIVE_FEATURE_NAME, 'android:required': 'false'},
    });
  }

  if (!app) {
    return manifest;
  }

  app.$ = app.$ || {};
  // Signal parked-only video support for Car Ready Mobile Apps / AAOS.
  // Never set distractionOptimized=true on video, browse, or WebView activities.
  app.$['android:appCategory'] = 'video';

  app['meta-data'] = app['meta-data'] || [];
  const carMeta = app['meta-data'].find(
    item => item?.$?.['android:name'] === CAR_APP_META_NAME,
  );
  if (carMeta) {
    carMeta.$['android:resource'] = CAR_APP_DESC_RESOURCE;
  } else {
    app['meta-data'].push({
      $: {
        'android:name': CAR_APP_META_NAME,
        'android:resource': CAR_APP_DESC_RESOURCE,
      },
    });
  }

  app.service = app.service || [];
  const serviceEntry = {
    $: {
      'android:name': CAR_MEDIA_SERVICE_NAME,
      'android:exported': 'true',
      'android:foregroundServiceType': 'mediaPlayback',
      'android:stopWithTask': 'false',
    },
    'intent-filter': [
      {
        action: [
          {$: {'android:name': MEDIA_LIBRARY_ACTION}},
          {$: {'android:name': MEDIA_BROWSER_ACTION}},
        ],
      },
    ],
  };
  const existingIndex = app.service.findIndex(service =>
    isCarMediaServiceEntry(service, packageName),
  );
  if (existingIndex !== -1) {
    app.service[existingIndex] = serviceEntry;
  } else {
    app.service.push(serviceEntry);
  }

  return manifest;
}

function ensureMedia3Dependency(contents, artifact, depLine) {
  if (contents.includes(artifact)) {
    return contents;
  }
  return contents.replace(
    /dependencies\s*\{/,
    match => `${match}\n    ${depLine}\n`,
  );
}

function ensureMedia3SessionDependency(contents) {
  return ensureMedia3Dependency(
    contents,
    'androidx.media3:media3-session',
    MEDIA3_SESSION_DEP,
  );
}

function ensureMedia3OkHttpDependency(contents) {
  return ensureMedia3Dependency(
    contents,
    'androidx.media3:media3-datasource-okhttp',
    MEDIA3_OKHTTP_DEP,
  );
}

function ensureMedia3Dependencies(contents) {
  return ensureMedia3OkHttpDependency(ensureMedia3SessionDependency(contents));
}

function withAndroidAuto(config) {
  config = withAndroidManifest(config, cfg => {
    const isTV = resolveIsTV(cfg);
    const packageName = cfg.android?.package || 'com.vega';
    configureAndroidAutoManifest(cfg.modResults.manifest, {isTV, packageName});
    return cfg;
  });

  // Always add compile-scope Media3 dependencies because VegaCarMediaService.kt
  // and HttpDownloadPackage.kt are compiled into :app on EXPO_TV=1 builds too.
  config = withAppBuildGradle(config, cfg => {
    cfg.modResults.contents = ensureMedia3Dependencies(cfg.modResults.contents);
    return cfg;
  });

  config = withDangerousMod(config, [
    'android',
    async cfg => {
      const xmlDir = path.join(
        cfg.modRequest.projectRoot,
        'android',
        'app',
        'src',
        'main',
        'res',
        'xml',
      );
      const xmlPath = path.join(xmlDir, 'automotive_app_desc.xml');
      if (resolveIsTV(cfg)) {
        fs.rmSync(xmlPath, {force: true});
      } else {
        fs.mkdirSync(xmlDir, {recursive: true});
        fs.writeFileSync(xmlPath, AUTOMOTIVE_APP_DESC_XML, 'utf8');
      }
      return cfg;
    },
  ]);

  return config;
}

withAndroidAuto.AUTOMOTIVE_APP_DESC_XML = AUTOMOTIVE_APP_DESC_XML;
withAndroidAuto.configureAndroidAutoManifest = configureAndroidAutoManifest;
withAndroidAuto.ensureMedia3SessionDependency = ensureMedia3SessionDependency;
withAndroidAuto.ensureMedia3OkHttpDependency = ensureMedia3OkHttpDependency;
withAndroidAuto.ensureMedia3Dependencies = ensureMedia3Dependencies;
module.exports = withAndroidAuto;
