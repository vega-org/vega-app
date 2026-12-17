const fs = require('fs');
const path = require('path');
const {withAppBuildGradle, withDangerousMod, withSettingsGradle} = require('expo/config-plugins');
const {
  DISTRIBUTION_MARKER_RELATIVE_PATH,
  PLAYSTORE_BLOCKED_PERMISSIONS,
  PLAYSTORE_EXCLUDED_ANDROID_PACKAGES,
  PLAYSTORE_FORBIDDEN_COMPONENTS,
  UNIVERSAL_BLOCKED_PERMISSIONS,
  resolveDistributionChannel,
} = require('./distributionChannel');

const POLICY_BEGIN = '// @generated begin vega-distribution-policy';
const POLICY_END = '// @generated end vega-distribution-policy';

function formatGroovyStringList(items) {
  return items.map(item => `'${String(item).replace(/['\\]/g, '')}'`).join(',\n            ');
}

function buildPolicyGradleBlock({isPlayStore, channel, expectedPackage}) {
  const safeChannel = String(channel || '').replace(/[^a-zA-Z0-9_-]/g, '') || 'standalone';
  const safePackage = String(expectedPackage || 'vega.app').replace(/[^a-zA-Z0-9._]/g, '') || 'vega.app';
  const expectedFlag = isPlayStore ? 'true' : 'false';

  return `${POLICY_BEGIN}
tasks.register('verifyBundleVariant') {
    group = 'verification'
    description = 'Refuses release AAB builds unless prebuilt for the Play Store channel'
    def expectedPlayStore = ${expectedFlag}
    def expectedChannel = '${safeChannel}'
    def envVariantProvider = providers.environmentVariable('APP_VARIANT')
    def allowStandaloneBundleProvider = providers.gradleProperty('allowStandaloneBundle').map { it.toBoolean() }
    doLast {
        def envVariant = envVariantProvider.getOrNull()?.trim()
        if (envVariant) {
            def envPlayStore = (envVariant == 'playstore')
            if (envPlayStore != expectedPlayStore) {
                throw new GradleException("APP_VARIANT=\${envVariant} does not match prebuilt Android project (IS_PLAYSTORE_BUILD=\${expectedPlayStore}). Re-run expo prebuild --clean.")
            }
        }
        def allowStandaloneBundle = allowStandaloneBundleProvider.getOrElse(false)
        if (!expectedPlayStore && !allowStandaloneBundle) {
            throw new GradleException("Refusing to build a release AAB from non-Play-Store variant ('\${expectedChannel}'). Run expo prebuild with APP_VARIANT=playstore first, or pass -PallowStandaloneBundle=true.")
        }
        logger.lifecycle("Bundle variant verified: channel=\${expectedChannel}, isPlayStore=\${expectedPlayStore}")
    }
}

tasks.register('verifyDistributionPolicy') {
    group = 'verification'
    description = 'Verifies merged release AndroidManifest complies with channel permissions and components'
    dependsOn('processReleaseMainManifest')
    def expectedPlayStore = ${expectedFlag}
    def expectedChannel = '${safeChannel}'
    def expectedPkg = '${safePackage}'
    def envVariantProvider = providers.environmentVariable('APP_VARIANT')
    def manifestFileProvider = layout.buildDirectory.file('intermediates/merged_manifest/release/processReleaseMainManifest/AndroidManifest.xml')
    doLast {
        def envVariant = envVariantProvider.getOrNull()?.trim()
        if (envVariant) {
            def envPlayStore = (envVariant == 'playstore')
            if (envPlayStore != expectedPlayStore) {
                throw new GradleException("APP_VARIANT=\${envVariant} does not match prebuilt Android project (IS_PLAYSTORE_BUILD=\${expectedPlayStore}). Re-run expo prebuild --clean.")
            }
        }
        def manifestFile = manifestFileProvider.get().asFile
        if (!manifestFile.isFile()) {
            throw new GradleException("Merged release manifest not found at: \${manifestFile}")
        }
        def dbf = javax.xml.parsers.DocumentBuilderFactory.newInstance()
        dbf.setNamespaceAware(true)
        def doc = dbf.newDocumentBuilder().parse(manifestFile)
        def androidNs = 'http://schemas.android.com/apk/res/android'
        def toolsNs = 'http://schemas.android.com/tools'
        def pkg = doc.documentElement.getAttribute('package')

        def perms = [] as Set
        def permNodes = doc.getElementsByTagName('uses-permission')
        for (int i = 0; i < permNodes.length; i++) {
            def node = permNodes.item(i)
            def toolsNode = node.getAttributeNS(toolsNs, 'node') ?: node.getAttribute('tools:node')
            if (toolsNode == 'remove') continue
            def name = node.getAttributeNS(androidNs, 'name') ?: node.getAttribute('android:name')
            if (name) perms.add(name)
        }

        def providersSet = [] as Set
        def providerNodes = doc.getElementsByTagName('provider')
        for (int i = 0; i < providerNodes.length; i++) {
            def node = providerNodes.item(i)
            def name = node.getAttributeNS(androidNs, 'name') ?: node.getAttribute('android:name')
            if (name) providersSet.add(name)
        }

        def universalBlocked = [
            ${formatGroovyStringList(UNIVERSAL_BLOCKED_PERMISSIONS)}
        ] as Set
        def hitUniversal = perms.intersect(universalBlocked)
        if (!hitUniversal.isEmpty()) {
            throw new GradleException("Forbidden universal permission(s) in release manifest: \${hitUniversal.sort().join(', ')}")
        }

        if (expectedPlayStore) {
            if (pkg != expectedPkg) {
                throw new GradleException("Play Store release must use package '\${expectedPkg}', found '\${pkg}'")
            }
            def playBlocked = [
                ${formatGroovyStringList(PLAYSTORE_BLOCKED_PERMISSIONS)}
            ] as Set
            def hitPlay = perms.intersect(playBlocked)
            if (!hitPlay.isEmpty()) {
                throw new GradleException("Forbidden Play Store permission(s) in release manifest: \${hitPlay.sort().join(', ')}")
            }
            def forbiddenProviders = [
                ${formatGroovyStringList(PLAYSTORE_FORBIDDEN_COMPONENTS)}
            ] as Set
            def hitProviders = providersSet.intersect(forbiddenProviders)
            if (!hitProviders.isEmpty()) {
                throw new GradleException("Forbidden Play Store provider(s) in release manifest: \${hitProviders.sort().join(', ')}")
            }
        }
        logger.lifecycle("Distribution policy verified: channel=\${expectedChannel}, isPlayStore=\${expectedPlayStore}, package=\${pkg}, permissions=\${perms.size()}")
    }
}

tasks.configureEach { task ->
    if (task.name == 'bundleRelease' || task.name == 'packageReleaseBundle') {
        task.dependsOn(verifyBundleVariant)
    }
    if (task.name == 'assembleRelease' || task.name == 'bundleRelease') {
        task.dependsOn(verifyDistributionPolicy)
    }
}
${POLICY_END}`;
}

function injectDistributionConfig(
  gradleContents,
  {isPlayStore, channel, expectedPackage = 'vega.app'},
) {
  const newline = gradleContents.includes('\r\n') ? '\r\n' : '\n';
  const safeChannel = String(channel || '').replace(/[^a-zA-Z0-9_-]/g, '') || 'standalone';
  const flag = Boolean(isPlayStore);

  let next = gradleContents
    .replace(
      /^[ \t]*buildConfigField\s+["']boolean["'],\s*["']IS_PLAYSTORE_BUILD["'],[^\r\n]*\r?\n?/gm,
      '',
    )
    .replace(
      /^[ \t]*buildConfigField\s+["']String["'],\s*["']DISTRIBUTION_CHANNEL["'],[^\r\n]*\r?\n?/gm,
      '',
    )
    .replace(
      /\r?\n?\/\/ @generated begin vega-distribution-policy[\s\S]*?\/\/ @generated end vega-distribution-policy\r?\n?/g,
      '',
    );

  const buildConfigLines =
    `buildConfigField "boolean", "IS_PLAYSTORE_BUILD", "${flag}"` +
    `${newline}        buildConfigField "String", "DISTRIBUTION_CHANNEL", "\\"${safeChannel}\\""`;

  const releaseLevelPattern =
    /^([ \t]*buildConfigField\s+["']String["'],\s*["']REACT_NATIVE_RELEASE_LEVEL["'][^\r\n]*)/m;
  const versionNamePattern = /^([ \t]*versionName\s+[^\r\n]*)/m;

  if (releaseLevelPattern.test(next)) {
    next = next.replace(releaseLevelPattern, `$1${newline}        ${buildConfigLines}`);
  } else if (versionNamePattern.test(next)) {
    next = next.replace(versionNamePattern, `$1${newline}        ${buildConfigLines}`);
  } else {
    throw new Error('Could not find defaultConfig insertion point in android/app/build.gradle');
  }

  const trimmed = next.replace(/[\r\n]+$/, '');
  const policyBlock = buildPolicyGradleBlock({
    isPlayStore: flag,
    channel: safeChannel,
    expectedPackage,
  }).replace(/\r?\n/g, newline);

  return `${trimmed}${newline}${newline}${policyBlock}${newline}`;
}

function injectSettingsGradleAutolinkExclusions(settingsContents, {isPlayStore}) {
  const normalized = settingsContents.replace(
    /ex\.autolinkLibrariesFromCommand\(\s*expoAutolinking\.rnConfigCommand(?:\s*\+\s*\[[^\]]*\])?\s*\)/g,
    'ex.autolinkLibrariesFromCommand(expoAutolinking.rnConfigCommand)',
  );

  if (!isPlayStore) {
    return normalized;
  }

  if (
    !normalized.includes(
      'ex.autolinkLibrariesFromCommand(expoAutolinking.rnConfigCommand)',
    )
  ) {
    throw new Error(
      'Could not find expoAutolinking.rnConfigCommand in android/settings.gradle',
    );
  }

  const excludeArgs = PLAYSTORE_EXCLUDED_ANDROID_PACKAGES.flatMap(pkg => [
    `'--exclude'`,
    `'${pkg}'`,
  ]).join(', ');

  return normalized.replace(
    'ex.autolinkLibrariesFromCommand(expoAutolinking.rnConfigCommand)',
    `ex.autolinkLibrariesFromCommand(expoAutolinking.rnConfigCommand + [${excludeArgs}])`,
  );
}

function getChannelFromConfig(config) {
  const resolved = resolveDistributionChannel();
  const isPlayStore =
    typeof config.extra?.isPlayStore === 'boolean'
      ? config.extra.isPlayStore
      : resolved.isPlayStore;
  const channel =
    (typeof config.extra?.distributionChannel === 'string' &&
      config.extra.distributionChannel.trim()) ||
    (typeof config.extra?.startupNoticeBuild === 'string' &&
      config.extra.startupNoticeBuild.trim()) ||
    resolved.channel;
  return {isPlayStore, channel};
}

function withDistributionChannel(config) {
  config = withSettingsGradle(config, cfg => {
    const {isPlayStore} = getChannelFromConfig(cfg);
    cfg.modResults.contents = injectSettingsGradleAutolinkExclusions(
      cfg.modResults.contents,
      {isPlayStore},
    );
    return cfg;
  });

  config = withAppBuildGradle(config, cfg => {
    const {isPlayStore, channel} = getChannelFromConfig(cfg);
    cfg.modResults.contents = injectDistributionConfig(cfg.modResults.contents, {
      isPlayStore,
      channel,
      expectedPackage: 'vega.app',
    });
    return cfg;
  });

  config = withDangerousMod(config, [
    'android',
    async cfg => {
      const projectRoot = cfg.modRequest.projectRoot;
      const markerPath = path.join(projectRoot, DISTRIBUTION_MARKER_RELATIVE_PATH);
      fs.mkdirSync(path.dirname(markerPath), {recursive: true});
      const {isPlayStore, channel} = getChannelFromConfig(cfg);
      const packageName = cfg.android?.package || (isPlayStore ? 'vega.app' : 'com.vega');
      fs.writeFileSync(
        markerPath,
        `${JSON.stringify({isPlayStore, channel, packageName}, null, 2)}\n`,
        'utf8',
      );
      return cfg;
    },
  ]);

  return config;
}

withDistributionChannel.injectDistributionConfig = injectDistributionConfig;
withDistributionChannel.injectSettingsGradleAutolinkExclusions =
  injectSettingsGradleAutolinkExclusions;
withDistributionChannel.buildPolicyGradleBlock = buildPolicyGradleBlock;
module.exports = withDistributionChannel;
