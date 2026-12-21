const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');

function plugin() {
  let copyNative, configureGradle, configureManifest;
  const module = {exports: {}};
  const code = fs.readFileSync(path.resolve(__dirname, '../../plugins/with-custom-native-modules.js'), 'utf8');
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`, {process: {env: {}}})(name => {
    if (name === 'expo/config-plugins') return {
      withProjectBuildGradle: config => config,
      withMainApplication: config => config,
      withAndroidManifest: (config, callback) => {configureManifest = callback; return config;},
      withDangerousMod: (config, [, callback]) => {copyNative = callback; return config;},
      withAppBuildGradle: (config, callback) => {configureGradle = callback; return config;},
    };
    return require(name);
  }, module, module.exports);
  module.exports({});
  return {copyNative, configureGradle, configureManifest};
}

test('prebuild copies both ARM FFmpeg builds and license notices without replacing other native libraries', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vega-ffmpeg-prebuild-'));
  try {
    const write = (relative, content) => {
      const target = path.join(root, relative);
      fs.mkdirSync(path.dirname(target), {recursive: true});
      fs.writeFileSync(target, content);
    };
    write('native-src/android/jniLibs/armeabi-v7a/libciadpi.so', 'existing');
    write('native-src/android/jniLibs/arm64-v8a/libciadpi.so', 'existing64');
    write('.native/ffmpeg/armeabi-v7a/libffmpegkit.so', 'armv7');
    write('.native/ffmpeg/arm64-v8a/libavcodec.so', 'arm64');
    write('.native/ffmpeg/licenses/SOURCE.txt', 'pinned source');
    await plugin().copyNative({modRequest: {projectRoot: root}, android: {package: 'vega.app'}});
    const base = path.join(root, 'android/app/src/main');
    assert.equal(fs.readFileSync(path.join(base, 'jniLibs/armeabi-v7a/libciadpi.so'), 'utf8'), 'existing');
    assert.equal(fs.readFileSync(path.join(base, 'jniLibs/arm64-v8a/libciadpi.so'), 'utf8'), 'existing64');
    assert.equal(fs.readFileSync(path.join(base, 'jniLibs/armeabi-v7a/libffmpegkit.so'), 'utf8'), 'armv7');
    assert.equal(fs.readFileSync(path.join(base, 'jniLibs/arm64-v8a/libavcodec.so'), 'utf8'), 'arm64');
    assert.equal(fs.readFileSync(path.join(base, 'assets/ffmpeg/SOURCE.txt'), 'utf8'), 'pinned source');
  } finally { fs.rmSync(root, {recursive: true, force: true}); }
});

test('prebuild aligns existing Maven dependency and adds one mandatory release check', () => {
  const {configureGradle} = plugin();
  const cfg = {modRequest: {projectRoot: __dirname}, modResults: {contents: "dependencies {\n implementation 'dev.ffmpegkit-maintained:ffmpeg-kit-https:8.1.8'\n}\n"}};
  configureGradle(cfg);
  configureGradle(cfg);
  const gradle = cfg.modResults.contents;
  assert.match(gradle, /ffmpeg-kit-https:8\.1\.9/);
  assert.doesNotMatch(gradle, /ffmpeg-kit-https:8\.1\.8/);
  assert.equal((gradle.match(/tasks.register\('verifyFfmpegNative'\)/g) || []).length, 1);
  assert.equal((gradle.match(/android\.packaging\.jniLibs\.pickFirsts\.addAll\(/g) || []).length, 1);
  assert.match(gradle, /"lib\/arm64-v8a\/lib\$\{it\}\.so"/);
  assert.match(gradle, /\(System\.getenv\('CI'\) \?: ''\)\.toLowerCase\(\) in \['true', '1'\] \|\| System\.getenv\('GITHUB_ACTIONS'\) == 'true'/);
  assert.match(gradle, /endsWith\('ReleaseNativeLibs'\).*dependsOn\(verifyFfmpegNative\)/);
  assert.match(gradle, /ffmpegkit_abidetect/);
  assert.match(gradle, /abi == 'armeabi-v7a' \|\| ci/);
});

test('prebuild upgrades an earlier verifyFfmpegNative block without pickFirsts', () => {
  const {configureGradle} = plugin();
  const cfg = {modRequest: {projectRoot: __dirname}, modResults: {contents: `
dependencies {}
// Vega: require speed-built FFmpegKit in release builds
def verifyFfmpegNative = tasks.register('verifyFfmpegNative') {
    doLast {
        def ci = System.getenv('CI') == 'true'
    }
}
tasks.configureEach { task ->
    if (task.name.startsWith('merge') && task.name.endsWith('ReleaseNativeLibs')) task.dependsOn(verifyFfmpegNative)
}
`}};
  configureGradle(cfg);
  configureGradle(cfg);
  const gradle = cfg.modResults.contents;
  assert.equal((gradle.match(/tasks.register\('verifyFfmpegNative'\)/g) || []).length, 1);
  assert.equal((gradle.match(/android\.packaging\.jniLibs\.pickFirsts\.addAll\(/g) || []).length, 1);
  assert.match(gradle, /"lib\/arm64-v8a\/lib\$\{it\}\.so"/);
  assert.match(gradle, /\['true', '1'\]/);
});

test('prebuild replaces the earlier ARMv7-only verification in an existing project', () => {
  const {configureGradle} = plugin();
  const cfg = {modRequest: {projectRoot: __dirname}, modResults: {contents: `
dependencies {}
// Vega: require complete ARMv7 FFmpegKit in release builds
def verifyFfmpegArmv7 = tasks.register('verifyFfmpegArmv7') {
    onlyIf { android.defaultConfig.ndk.abiFilters.contains('armeabi-v7a') }
    doLast {}
}
tasks.configureEach { task ->
    if (task.name.startsWith('merge') && task.name.endsWith('ReleaseNativeLibs')) task.dependsOn(verifyFfmpegArmv7)
}
`}};
  configureGradle(cfg);
  configureGradle(cfg);
  assert.doesNotMatch(cfg.modResults.contents, /verifyFfmpegArmv7/);
  assert.equal((cfg.modResults.contents.match(/tasks.register\('verifyFfmpegNative'\)/g) || []).length, 1);
});

test('prebuild isolates the private proxy service on new and existing installs', () => {
  const {configureManifest} = plugin();
  for (const service of [[], [{$: {'android:name': 'com.vega.CommonProxyService', 'android:exported': 'true'}}]]) {
    const app = {service};
    const cfg = {modRequest: {projectRoot: __dirname}, modResults: {manifest: {application: [app]}}};
    configureManifest(cfg);
    configureManifest(cfg);
    const entries = app.service.filter(item => item.$['android:name'].endsWith('.CommonProxyService'));
    assert.equal(entries.length, 1);
    const attrs = entries[0].$;
    assert.equal(attrs['android:process'], ':proxy');
    assert.equal(attrs['android:exported'], 'false');
    assert.equal(attrs['android:stopWithTask'], 'false');
    assert.equal(attrs['android:foregroundServiceType'], 'dataSync');
  }
});
