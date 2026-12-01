#!/usr/bin/env python3
"""Static IPA integrity checks; deliberately NOT a device/playback certification."""
import argparse
import hashlib
import json
import plistlib
import re
import sys
import zipfile
from pathlib import Path

MANIFEST = 'VegaBuild.json'
NATIVE_MARKERS = ('RCTVideo', 'VegaIOS', 'ProviderHttpModule', 'VegaHLS')
MACHO = (b'\xcf\xfa\xed\xfe', b'\xce\xfa\xed\xfe', b'\xfe\xed\xfa\xcf',
         b'\xfe\xed\xfa\xce', b'\xca\xfe\xba\xbe', b'\xbe\xba\xfe\xca',
         b'\xca\xfe\xba\xbf', b'\xbf\xba\xfe\xca')


def sha(data):
    return hashlib.sha256(data).hexdigest()


def version(value):
    parts = tuple(int(p) for p in str(value).split('.'))
    return parts + (0,) * max(0, 3 - len(parts))


def inspect(files, expected_commit, expected_bundle, expected_version, require_manifest=True):
    errors = []
    info = plistlib.loads(files['Info.plist'])
    executable = files[info['CFBundleExecutable']]
    bundle = files['main.jsbundle']
    binaries = [data for data in files.values() if data[:4] in MACHO]
    for marker in NATIVE_MARKERS:
        if not any(marker.encode() in data for data in binaries):
            errors.append('Missing native implementation marker: ' + marker)
    # This marker identifies the compatibility-shim IPA audited on 2026-11-29.
    # Not a general proof that all JS callbacks have working implementations.
    if b'[iOS Shim]' in bundle:
        errors.append('Known compatibility-shim marker in shipped JavaScript')
    if not bundle or not executable:
        errors.append('Empty executable or JavaScript bundle')
    if info.get('CFBundleIdentifier') != expected_bundle:
        errors.append('Bundle identifier differs from requested build')
    if info.get('CFBundleShortVersionString') != expected_version:
        errors.append('App version differs from requested source version')
    schemes = set(info.get('LSApplicationQueriesSchemes', []))
    if not {'vlc-x-callback', 'infuse'} <= schemes:
        errors.append('Missing VLC/Infuse application-query schemes')
    if 'audio' not in info.get('UIBackgroundModes', []):
        errors.append('Missing background audio mode')
    minimum = version(info.get('MinimumOSVersion', '0'))
    for path, data in files.items():
        if path.startswith('Frameworks/') and path.endswith('/Info.plist'):
            dependency = plistlib.loads(data)
            if version(dependency.get('MinimumOSVersion', '0')) > minimum:
                errors.append('App minimum iOS is lower than bundled framework: ' + path)
    identity = {
        'schema': 1,
        'source_commit': expected_commit,
        'bundle_identifier': info.get('CFBundleIdentifier'),
        'app_version': info.get('CFBundleShortVersionString'),
        'build_number': info.get('CFBundleVersion'),
        'js_sha256': sha(bundle),
        'executable_sha256': sha(executable),
    }
    if require_manifest:
        try:
            manifest = json.loads(files[MANIFEST])
            if manifest != identity:
                errors.append('Build identity or payload hashes do not match manifest')
        except (KeyError, ValueError):
            errors.append('Missing or invalid ' + MANIFEST)
    return identity, errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=['stamp', 'verify'])
    parser.add_argument('path', type=Path)
    parser.add_argument('--commit', required=True)
    parser.add_argument('--bundle-id', required=True)
    parser.add_argument('--version', required=True)
    parser.add_argument('--report', type=Path, required=True)
    args = parser.parse_args()
    if not re.fullmatch(r'[a-fA-F0-9]{40}', args.commit):
        parser.error('--commit must be the full source commit SHA')
    try:
        if args.mode == 'stamp':
            files = {str(p.relative_to(args.path)): p.read_bytes()
                     for p in args.path.rglob('*') if p.is_file()}
        else:
            with zipfile.ZipFile(args.path) as archive:
                names = archive.namelist()
                roots = [n[:-len('Info.plist')] for n in names
                         if re.fullmatch(r'Payload/[^/]+\.app/Info\.plist', n)]
                if len(roots) != 1 or len(names) != len(set(names)):
                    raise ValueError('Expected one app and no duplicate ZIP entries')
                root = roots[0]
                files = {n[len(root):]: archive.read(n) for n in names
                         if n.startswith(root) and not n.endswith('/')}
        identity, errors = inspect(files, args.commit, args.bundle_id, args.version,
                                   require_manifest=args.mode == 'verify')
        if args.mode == 'stamp' and not errors:
            (args.path / MANIFEST).write_text(json.dumps(identity, indent=2) + '\n')
        report = {'expected_build_identity': identity, 'errors': errors,
                  'static_checks_passed': not errors,
                  'device_playback_and_button_validation': 'not performed by this check'}
        if args.mode == 'verify':
            report['ipa_sha256'] = sha(args.path.read_bytes())
    except (KeyError, ValueError, OSError, zipfile.BadZipFile, plistlib.InvalidFileException) as error:
        report = {'static_checks_passed': False, 'errors': [str(error)]}
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps(report, indent=2))
    return 0 if report['static_checks_passed'] else 1


if __name__ == '__main__':
    sys.exit(main())
