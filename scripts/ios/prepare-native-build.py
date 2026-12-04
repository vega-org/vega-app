"""Keep Expo's nested Xcode invocation verbose on Xcode 27.

The -quiet flag can emit a false failure even when its command returns 0:
https://github.com/expo/expo/issues/50311
Do not filter diagnostics or ignore exit codes; remove only that logging flag.
"""
from pathlib import Path
import re

root = Path(__file__).resolve().parents[2]
script = root / 'node_modules/expo-modules-jsi/apple/scripts/build-xcframework.sh'
text = script.read_text()
patched, count = re.subn(r'(?m)^\s*-quiet\s*\\\n', '', text)
if count > 1:
    raise SystemExit('Unexpected Expo build script: multiple quiet flags; review before patching')
if count:
    script.write_text(patched)
    print('Enabled full diagnostics for ExpoModulesJSI nested Xcode build')
else:
    print('ExpoModulesJSI build script already has no standalone quiet flag')
