"""Regression fixtures for the shipped-IPA gate (Python standard library only)."""
import importlib.util
import json
import plistlib
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

SCRIPT = Path(__file__).with_name('verify-artifact.py')
spec = importlib.util.spec_from_file_location('artifact', SCRIPT)
artifact = importlib.util.module_from_spec(spec)
spec.loader.exec_module(artifact)
COMMIT = 'a' * 40


class ArtifactTest(unittest.TestCase):
    def fixture(self):
        return {
            'Info.plist': plistlib.dumps({
                'CFBundleExecutable': 'Vega', 'CFBundleIdentifier': 'org.vega.ios',
                'CFBundleShortVersionString': '5.5.2', 'CFBundleVersion': '1',
                'MinimumOSVersion': '16.4', 'UIBackgroundModes': ['audio'],
                'LSApplicationQueriesSchemes': ['vlc-x-callback', 'infuse']}),
            'Vega': artifact.MACHO[0] + b' RCTVideo VegaIOS ProviderHttpModule VegaHLS ',
            'main.jsbundle': b'fixture-bytecode',
            'Frameworks/Test.framework/Info.plist': plistlib.dumps({'MinimumOSVersion': '16.4'})}

    def inspect(self, files, manifest=False):
        return artifact.inspect(files, COMMIT, 'org.vega.ios', '5.5.2', manifest)

    def test_required_native_marker_must_be_in_binary(self):
        files = self.fixture()
        files['Vega'] = artifact.MACHO[0] + b'RCTVideo'
        files['decoy.txt'] = b'VegaIOS ProviderHttpModule VegaHLS'
        self.assertEqual(3, len(self.inspect(files)[1]))

    def test_known_shim_rejected(self):
        files = self.fixture()
        files['main.jsbundle'] += b'[iOS Shim]'
        self.assertTrue(any('shim' in e for e in self.inspect(files)[1]))

    def test_framework_minimum_rejected(self):
        files = self.fixture()
        files['Frameworks/Test.framework/Info.plist'] = plistlib.dumps({'MinimumOSVersion': '17.0'})
        self.assertTrue(any('minimum iOS' in e for e in self.inspect(files)[1]))

    def test_manifest_hash_and_commit_checked(self):
        files = self.fixture()
        identity, errors = self.inspect(files)
        self.assertFalse(errors)
        files[artifact.MANIFEST] = json.dumps(identity).encode()
        self.assertFalse(self.inspect(files, True)[1])
        files['main.jsbundle'] += b'changed'
        self.assertTrue(any('hashes' in e for e in self.inspect(files, True)[1]))
        files['main.jsbundle'] = b'fixture-bytecode'
        identity['source_commit'] = 'b' * 40
        files[artifact.MANIFEST] = json.dumps(identity).encode()
        self.assertTrue(self.inspect(files, True)[1])

    def test_identity_and_scheme_mismatch(self):
        files = self.fixture()
        info = plistlib.loads(files['Info.plist'])
        info.update(CFBundleIdentifier='wrong', CFBundleShortVersionString='5.2.0',
                    LSApplicationQueriesSchemes=[])
        files['Info.plist'] = plistlib.dumps(info)
        self.assertEqual(3, len(self.inspect(files)[1]))

    def test_stamp_zip_verify_round_trip(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            app = root / 'Payload/Vega.app'
            for name, data in self.fixture().items():
                path = app / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(data)
            common = ['--commit', COMMIT, '--bundle-id', 'org.vega.ios', '--version', '5.5.2',
                      '--report', str(root / 'report.json')]
            subprocess.run([sys.executable, str(SCRIPT), 'stamp', str(app), *common],
                           check=True, stdout=subprocess.DEVNULL)
            ipa = root / 'test.ipa'
            with zipfile.ZipFile(ipa, 'w') as archive:
                for path in app.rglob('*'):
                    if path.is_file():
                        archive.write(path, str(path.relative_to(root)))
            subprocess.run([sys.executable, str(SCRIPT), 'verify', str(ipa), *common],
                           check=True, stdout=subprocess.DEVNULL)
            self.assertTrue(json.loads((root / 'report.json').read_text())['static_checks_passed'])


if __name__ == '__main__':
    unittest.main()
