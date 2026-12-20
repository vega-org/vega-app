const {readFileSync, statSync} = require('node:fs');
const path = require('node:path');

const PUBLISHED_RELEASE_ERROR =
  'action-build is published. Refusing to upload private build assets to a public release.';

const getPlatformAssets = (artifactDirectory, platform) => {
  if (platform === 'android') {
    const apkName = readFileSync(path.join(artifactDirectory, 'apk-name.txt'), 'utf8').trim();
    if (!/^vega-v[0-9][a-zA-Z0-9.+_-]*\.apk$/.test(apkName)) throw new Error('Invalid generated APK name');
    return [
      {
        name: apkName,
        file: 'vega-tv.apk',
        type: 'application/vnd.android.package-archive',
        isPrevious: item =>
          item.name === apkName || item.name === 'vega-tv.apk' || /^vega-v.*\.apk$/.test(item.name),
      },
      {
        name: 'vega-tv-playstore.aab',
        type: 'application/octet-stream',
        isPrevious: item => item.name === 'vega-tv-playstore.aab',
      },
    ];
  }
  if (platform === 'ios') {
    const ipaName = readFileSync(path.join(artifactDirectory, 'ipa-name.txt'), 'utf8').trim();
    if (!/^vega-v[0-9][a-zA-Z0-9.+_-]*-ios-unsigned\.ipa$/.test(ipaName)) {
      throw new Error('Invalid generated IPA name');
    }
    return [
      {
        name: ipaName,
        file: 'vega-ios-unsigned.ipa',
        type: 'application/octet-stream',
        isPrevious: item =>
          item.name === ipaName ||
          item.name === 'Vega-iOS-unsigned.ipa' ||
          item.name === 'vega-ios-unsigned.ipa' ||
          /^vega-v.*-ios.*\.ipa$/i.test(item.name),
      },
    ];
  }
  throw new Error(`Unsupported platform: ${platform}`);
};

const listMatchingReleases = async (github, repo, tag) => {
  const releases = await github.paginate(github.rest.repos.listReleases, {...repo, per_page: 100});
  return releases.filter(item => item.tag_name === tag).sort((a, b) => a.id - b.id);
};

const findOrCreateDraftRelease = async (github, repo, tag, metadata) => {
  const matching = await listMatchingReleases(github, repo, tag);
  if (matching.some(item => !item.draft)) throw new Error(PUBLISHED_RELEASE_ERROR);
  if (matching.length > 0) return matching[0];

  const created = (await github.rest.repos.createRelease(metadata)).data;
  const afterCreate = await listMatchingReleases(github, repo, tag);
  if (afterCreate.some(item => !item.draft)) throw new Error(PUBLISHED_RELEASE_ERROR);
  const canonical = afterCreate[0] || created;
  if (canonical.id !== created.id) {
    try {
      await github.rest.repos.deleteRelease({...repo, release_id: created.id});
    } catch (error) {
      if (error.status !== 404) throw error;
    }
  }
  return canonical;
};

const syncActionBuildTag = async (github, repo, tag, sha) => {
  try {
    const {data} = await github.rest.git.getRef({...repo, ref: `tags/${tag}`});
    if (data.object.sha === sha) return;
    try {
      await github.rest.git.updateRef({...repo, ref: `tags/${tag}`, sha, force: true});
    } catch (error) {
      if (error.status !== 422) throw error;
      const {data: latest} = await github.rest.git.getRef({...repo, ref: `tags/${tag}`});
      if (latest.object.sha !== sha) throw error;
    }
  } catch (error) {
    if (error.status !== 404) throw error;
  }
};

module.exports = async ({github, context, core, artifactDirectory, platform = 'android'}) => {
  const repo = context.repo;
  const tag = 'action-build';
  const assets = getPlatformAssets(artifactDirectory, platform);
  // All platform outputs must exist before touching the previous successful draft.
  for (const asset of assets) {
    if (!statSync(path.join(artifactDirectory, asset.file || asset.name)).size) throw new Error(`Empty build: ${asset.name}`);
  }
  const assertLatest = async () => {
    const {data} = await github.rest.git.getRef({...repo, ref: 'heads/main'});
    if (data.object.sha === context.sha) return;
    // Mapping refresh commits skip this build (paths-ignore), so they must not block it.
    const {data: diff} = await github.rest.repos.compareCommits({...repo, base: context.sha, head: data.object.sha});
    const ignored = file => file.startsWith('mappings/') || file === '.github/workflows/update-mappings.yml';
    if (diff.status !== 'ahead' || !diff.files?.length || !diff.files.every(f => ignored(f.filename))) throw new Error('A newer main commit exists; refusing to replace its draft build.');
  };
  await assertLatest();
  const metadata = {
    ...repo, tag_name: tag, name: 'Action build', draft: true, prerelease: true,
    target_commitish: context.sha,
    body: `Latest successful main build.\n\nCommit: ${context.sha}\nRun: ${context.serverUrl}/${repo.owner}/${repo.repo}/actions/runs/${context.runId}\n`,
  };
  const release = await findOrCreateDraftRelease(github, repo, tag, metadata);
  const currentAssets = await github.paginate(github.rest.repos.listReleaseAssets, {...repo, release_id: release.id, per_page: 100});
  for (const asset of assets) {
    await assertLatest();
    for (const previous of currentAssets.filter(item => asset.isPrevious(item))) {
      try {
        await github.rest.repos.deleteReleaseAsset({...repo, asset_id: previous.id});
      } catch (error) {
        if (error.status !== 404) throw error;
      }
    }
    await github.rest.repos.uploadReleaseAsset({
      ...repo, release_id: release.id, name: asset.name,
      data: readFileSync(path.join(artifactDirectory, asset.file || asset.name)),
      headers: {'content-type': asset.type},
    });
  }
  await assertLatest();
  await syncActionBuildTag(github, repo, tag, context.sha);
  await github.rest.repos.updateRelease({...metadata, release_id: release.id});
  core.info(
    platform === 'ios'
      ? 'Updated the Action build draft with the unsigned iOS IPA.'
      : 'Updated the Action build draft with the TV APK and Play Store TV AAB.',
  );
};
