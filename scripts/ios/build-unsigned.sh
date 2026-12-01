#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
if [[ "$(uname -s)" != Darwin ]]; then
  echo 'This build requires macOS and Xcode. Use the manual iOS port build GitHub workflow.' >&2
  exit 1
fi
command -v xcodebuild >/dev/null
command -v pod >/dev/null
stage=${1:-all}
case "$stage" in all|prepare|pods|archive) ;; *) echo "Unknown build stage: $stage" >&2; exit 2 ;; esac
mkdir -p artifacts/ios
if [[ "$stage" == all || "$stage" == prepare ]]; then
npm run ios:check
npm run build:sandbox
npx tsc --project tsconfig.ios.json
mkdir -p artifacts/ios
cp assets/bootsplash/logo@3x.png artifacts/ios/splash-source.png
npx react-native-bootsplash generate artifacts/ios/splash-source.png --project-type=expo --platforms=ios --background=000000 --logo-width=200 --assets-output=assets/bootsplash
test -d assets/bootsplash/ios
npx expo export --platform ios --output-dir dist-ios
npx expo prebuild --platform ios --clean --no-install
test -f ios/Podfile
fi
if [[ "$stage" == all || "$stage" == pods ]]; then
python3 scripts/ios/prepare-native-build.py
(cd ios && pod install)
ruby scripts/ios/link-playback.rb
fi
if [[ "$stage" == all || "$stage" == archive ]]; then
mkdir -p artifacts/ios
workspace=$(find ios -maxdepth 1 -name '*.xcworkspace' -print -quit)
if [[ -z "$workspace" ]]; then echo 'The iOS workspace was not generated.' >&2; exit 1; fi
scheme=${IOS_SCHEME:-Vega}
xcodebuild -workspace "$workspace" -scheme "$scheme" -configuration Release \
  -sdk iphoneos -destination 'generic/platform=iOS' \
  -archivePath "$PWD/artifacts/ios/Vega.xcarchive" \
  -resultBundlePath "$PWD/artifacts/ios/archive.xcresult" \
  archive CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO \
  | tee artifacts/ios/xcodebuild.log
app=$(find artifacts/ios/Vega.xcarchive/Products/Applications -maxdepth 1 -name '*.app' -print -quit)
if [[ -z "$app" ]]; then echo 'Archive contains no application.' >&2; exit 1; fi
python3 scripts/ios/verify-playback.py "$app"
resolved=$(find ios -path '*/swiftpm/Package.resolved' -print -quit)
if [[ -n "$resolved" ]]; then cp "$resolved" artifacts/ios/Package.resolved; fi
package_dir=$(mktemp -d)
trap 'rm -rf "$package_dir"' EXIT
mkdir -p "$package_dir/Payload"
cp -R "$app" "$package_dir/Payload/"
source_commit=$(git rev-parse HEAD)
expected_version=$(node -p "require('./package.json').version")
if [[ -n "${VEGA_NIGHTLY_DATE:-}" ]]; then expected_version="$expected_version-nightly.$VEGA_NIGHTLY_DATE"; fi
artifact_args=(--commit "$source_commit" --bundle-id "${IOS_BUNDLE_IDENTIFIER:-org.vega.ios}" --version "$expected_version")
python3 scripts/ios/verify-artifact.py stamp "$package_dir/Payload/$(basename "$app")" \
  "${artifact_args[@]}" --report artifacts/ios/artifact-preflight.json
ditto -c -k --sequesterRsrc --keepParent "$package_dir/Payload" artifacts/ios/Vega-iOS-unsigned.ipa
python3 scripts/ios/verify-artifact.py verify artifacts/ios/Vega-iOS-unsigned.ipa \
  "${artifact_args[@]}" --report artifacts/ios/artifact-verification.json
shasum -a 256 artifacts/ios/Vega-iOS-unsigned.ipa > artifacts/ios/SHA256SUMS.txt
echo 'Created artifacts/ios/Vega-iOS-unsigned.ipa. Sign it before installation.'
fi
