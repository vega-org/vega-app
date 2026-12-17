const fs = require('node:fs');
const path = require('node:path');

const EXPECTED_PACKAGES = {apk: 'com.vega', aab: 'vega.app'};
const EXPECTED_PLAYSTORE_FLAG = {apk: 'false', aab: 'true'};

const collectAndroidArtifact = (kind, destination) => {
  const expectedPackage = EXPECTED_PACKAGES[kind];
  const expectedPlayStore = EXPECTED_PLAYSTORE_FLAG[kind];
  const gradle = fs.readFileSync('android/app/build.gradle', 'utf8');
  const packageMatch = gradle.match(/^\s*applicationId\s*(?:=\s*)?(["'])([^"']+)\1\s*;?\s*$/m);
  if (packageMatch?.[2] !== expectedPackage) {
    throw new Error(`Wrong package: expected ${expectedPackage}, found ${packageMatch?.[2] || 'no applicationId'}`);
  }
  const playStoreMatch = gradle.match(
    /^\s*buildConfigField\s*(?:\(\s*)?["']boolean["'],\s*["']IS_PLAYSTORE_BUILD["'],\s*["'](true|false)["']\s*\)?\s*$/m,
  );
  if (playStoreMatch?.[1] !== expectedPlayStore) {
    throw new Error(
      `Wrong distribution flag: expected IS_PLAYSTORE_BUILD=${expectedPlayStore}, found ${playStoreMatch?.[1] || 'missing'}`,
    );
  }
  const folder = kind === 'apk' ? 'android/app/build/outputs/apk/release' : 'android/app/build/outputs/bundle/release';
  const files = fs.readdirSync(folder).filter(name => name.endsWith(`.${kind}`) && !name.includes('unsigned'));
  // The release plugin builds one universal ARM APK; fail instead of choosing an ABI at random.
  if (files.length !== 1) throw new Error(`Expected one signed ${kind.toUpperCase()}, found ${files.length}`);
  fs.copyFileSync(path.join(folder, files[0]), destination);
  if (kind === 'apk') fs.writeFileSync(path.join(path.dirname(destination), 'apk-name.txt'), files[0]);
};

const collectIosIpa = destination => {
  const {version} = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  if (!/^[0-9][a-zA-Z0-9.+_-]*$/.test(String(version || ''))) {
    throw new Error(`Invalid package.json version: ${version}`);
  }
  const source = path.join('artifacts', 'ios', 'Vega-iOS-unsigned.ipa');
  if (!fs.existsSync(source) || !fs.statSync(source).size) {
    throw new Error(`Missing or empty iOS IPA: ${source}`);
  }
  fs.mkdirSync(path.dirname(destination), {recursive: true});
  fs.copyFileSync(source, destination);
  fs.writeFileSync(path.join(path.dirname(destination), 'ipa-name.txt'), `vega-v${version}-ios-unsigned.ipa`);
};

const [kind, destination] = process.argv.slice(2);
if (!['apk', 'aab', 'ipa'].includes(kind) || !destination) {
  throw new Error('Usage: collect-action-build.cjs apk|aab|ipa destination');
}
if (kind === 'ipa') collectIosIpa(destination);
else collectAndroidArtifact(kind, destination);
console.log(`Prepared ${path.basename(destination)}`);
