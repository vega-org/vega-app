import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// Execute the real adapter code with only platform boundaries replaced.
async function load(file, mocks = {}) {
  const requireMock = specifier => {
    if (Object.hasOwn(mocks, specifier)) return mocks[specifier];
    throw new Error(`Unmocked require boundary: ${specifier}`);
  };
  const context = vm.createContext({console, URL, AbortController, setTimeout, clearTimeout, Date, Map, Set, Error, Uint8Array, Buffer, require: requireMock});
  const modules = new Map();
  async function compile(name, supplied) {
    if (modules.has(name)) return modules.get(name);
    const module = supplied ? new vm.SyntheticModule(Object.keys(supplied), function() {
      for (const [key,value] of Object.entries(supplied)) this.setExport(key,value);
    }, {context, identifier:name}) : new vm.SourceTextModule(stripTypeScriptTypes(await readFile(name,'utf8'), {mode:'transform'}), {context, identifier:name});
    modules.set(name,module);
    await module.link(async (specifier, parent) => {
      if (Object.hasOwn(mocks,specifier)) return compile(`mock:${specifier}`,mocks[specifier]);
      if (specifier.startsWith('.')) return compile(path.resolve(path.dirname(parent.identifier),specifier)+'.ts');
      throw new Error(`Unmocked boundary: ${specifier}`);
    });
    return module;
  }
  const module=await compile(path.join(root,file)); await module.evaluate(); return module.namespace;
}
const disk = new Map();
const plain=p=>p.replace(/^file:\/\//,'');
const fs = {
  CachesDirectoryPath:'/cache', LibraryDirectoryPath:'/library', DocumentDirectoryPath:'/documents',
  exists:async p=>disk.has(plain(p)),
  mkdir:async p=>{disk.set(plain(p),null);},
  readFile:async p=>{if (!disk.has(plain(p))) throw Error('missing');return disk.get(plain(p));},
  writeFile:async(p,data)=>{disk.set(plain(p),data);},
  unlink:async p=>{p=plain(p);for(const key of disk.keys()) if(key===p||key.startsWith(p+'/'))disk.delete(key);},
  moveFile:async(a,b)=>{if(!disk.has(plain(a)))throw Error('missing');disk.set(plain(b),disk.get(plain(a)));disk.delete(plain(a));},
  stat:async p=>({size:Buffer.byteLength(disk.get(plain(p))||'')}),
  readDir:async p=>{p=plain(p);return [...disk.keys()].filter(k=>k.startsWith(p+'/')&&!k.slice(p.length+1).includes('/')).map(k=>({path:k,name:k.slice(p.length+1),isDirectory:()=>disk.get(k)===null}));},
};
const progress=[], updates=[];
const store={getState:()=>({updateDownload:(...v)=>updates.push(v),updateProgress:(...v)=>progress.push(v)})};
const ids={hashDownloadId:id=>id, createDownloadStagingDirectoryName:id=>id, sanitizeDownloadFileName:s=>s.replace(/[\\/]/g,'_')};
const tests=[];
const test=(name,fn)=>tests.push([name,fn]);
const base={'@dr.pogodin/react-native-fs':fs,'../zustand/downloadsStore':{default:store},'../downloadId':ids,'../downloadDestination':{cleanupDownloadStaging:async id=>fs.unlink(`/cache/downloads/${id}`)}};
const pending=[];let httpMode='complete',lastResume;
const expo={FileSystemSessionType:{BACKGROUND:0},createDownloadResumable:(url,fileUri,options,callback,resumeData)=>{
  lastResume=resumeData;
  const promise=new Promise((resolve,reject)=>pending.push({resolve,reject}));
  const gate=pending.at(-1);
  return {
    downloadAsync:async()=>{if(httpMode==='error')return {status:403};if(httpMode==='pending')return promise;callback({totalBytesWritten:32,totalBytesExpectedToWrite:32});return {status:200};},
    resumeAsync:async()=>({status:200}),
    pauseAsync:async()=>{gate.resolve(undefined);return {url,fileUri,options,resumeData:'native-resume-token'};},
    cancelAsync:async()=>{gate.resolve(undefined);},
  };
}};
let probeCalls = 0;
const httpBoundaries = {
  '../zustand/downloadConnectionsStore': {default: {getState: () => ({setDetails() {}, clearDetails() {}})}},
  ...base,
  'expo-file-system/legacy': expo,
  'expo/fetch': {fetch: async () => {
    probeCalls++;
    return new Response(null, {status: 200, headers: {'content-length': '32'}});
  }},
  'base64-js': {fromByteArray: bytes => Buffer.from(bytes).toString('base64')},
  'expo-crypto': {
    CryptoDigestAlgorithm: {SHA256: 'sha256'},
    digestStringAsync: async (algorithm, value) => createHash(algorithm).update(value).digest('hex'),
  },
};
const httpModule = await load('src/lib/downloadBackends/httpBackend.ios.ts', httpBoundaries);
const http = httpModule.httpDownloadBackend;
const record={id:'job',url:'https://media.example/movie.mp4',headers:{Referer:'https://provider.example'},title:'Movie'};
const destination={stagingDirectory:'/cache/downloads/job',stagingPath:'/cache/downloads/job/movie.part'};
const snapshotPath='/library/Application Support/VegaTransfers/job.json';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('HTTP success reports completion and removes obsolete resume state',async()=>{disk.clear();await http.start({record,destination});assert.equal(progress.at(-1)[2],32);assert.equal(disk.has(snapshotPath),false);});
test('Parallel download falls back to the native transfer when the origin ignores Range', async () => {
  const callsBefore = probeCalls;
  await http.start({record: {...record, downloadConnections: 4}, destination});
  assert.equal(probeCalls, callsBefore + 1);
  assert.equal(progress.at(-1)[2], 32);
});
test('Range probe accepts weak ETags and Last-Modified validators', async () => {
  const probe = await load('src/lib/downloadRangeProbe.ts', {
    'expo/fetch': {fetch: async () => new Response(null, {status: 206, headers: {
      'content-range': 'bytes 0-0/33554432',
      etag: 'W/"weak-v1"',
      'last-modified': 'Wed, 03 Dec 2026 00:00:00 GMT',
    }})},
  });
  const info = await probe.probeDownload('https://media.example/movie.mp4');
  assert.equal(info.ranges, true);
  assert.equal(info.size, 33554432);
  assert.equal(info.etag, 'W/"weak-v1"');
  assert.equal(info.lastModified, 'Wed, 03 Dec 2026 00:00:00 GMT');
});
test('Multipart progress counts restored blocks, retries transient errors, and reports writes for each file part', async () => {
  const block = 4 * 1024 * 1024;
  const total = 4 * block + 17;
  let writes = 0;
  let failedOnce = false;
  const snapshots = [];
  const module = await load('src/lib/downloadBackends/rangeTransfer.ios.ts', {
    ...httpBoundaries,
    '../downloadRangeProbe': {multipartMinimum: 16 * 1024 * 1024, probeDownload: async () => ({size: total, etag: '"v1"'})},
    '@dr.pogodin/react-native-fs': {...fs, exists: async () => true, readdir: async () => ['0'],
      write: async () => { writes++; }, stat: async () => ({size: total})},
    'expo/fetch': {fetch: async (_url, {headers}) => {
      const [start, end] = headers.Range.slice(6).split('-').map(Number);
      assert(start >= block);
      if (start === block && !failedOnce) {
        failedOnce = true;
        return new Response(null, {status: 503});
      }
      return new Response(new Uint8Array(end - start + 1), {status: 206,
        headers: {etag: '"v1"', 'content-range': 'bytes ' + start + '-' + end + '/' + total}});
    }},
  });
  const success = await module.downloadRanges({record: {...record, downloadConnections: 4}, destination},
    new AbortController(), () => {}, details => snapshots.push(details.parts));
  assert(success);
  assert(failedOnce);
  assert(writes > 0);
  assert.deepEqual(Array.from(snapshots[0], part => part.bytes), [block, 0, 0, 0]);
  assert.equal(snapshots.at(-1).reduce((sum, part) => sum + part.total, 0), total);
  assert(snapshots.at(-1).every(part => part.bytes === part.total));
});
test('Progress reporter seeds initial restored bytes without a speed spike', () => {
  let nowMs = 1000;
  const events = [];
  const report = httpModule.createDownloadProgressReporter(
    (done, total, speed) => events.push({done, total, speed}),
    () => nowMs,
  );
  report({bytesWritten: 800, totalBytes: 2000});
  nowMs = 1600;
  report({bytesWritten: 1100, totalBytes: 2000});
  assert.equal(events[0].speed, 0);
  assert.equal(events[1].speed, 500);
});
test('HTTP errors are rejected, not marked as successful downloads',async()=>{httpMode='error';await assert.rejects(http.start({record,destination}),/HTTP 403/);httpMode='complete';});
test('HTTP pause persists identity and resume data, then resume consumes it',async()=>{httpMode='pending';const running=http.start({record,destination});const rejection=assert.rejects(running,/Download paused/);await tick();await http.pause('job');await rejection;assert.equal(JSON.parse(disk.get(snapshotPath)).resumeData,'native-resume-token');await http.start({record,destination});assert.equal(lastResume,'native-resume-token');assert.equal(disk.has(snapshotPath),false);httpMode='complete';});
test('HTTP changed source or headers never reuse a previous native resume token',async()=>{disk.set(snapshotPath,JSON.stringify({url:record.url,fileUri:'file://'+destination.stagingPath,options:{headers:{Authorization:'old'}},resumeData:'stale'}));await http.start({record,destination});assert.equal(lastResume,undefined);});
test('HTTP cancel settles the running transfer and removes resume state',async()=>{httpMode='pending';const running=http.start({record,destination});const rejected=assert.rejects(running,/cancelled/);await tick();await http.cancel('job');await rejected;assert.equal(disk.has(snapshotPath),false);httpMode='complete';});
let removed=0,listener;
const nativeHls={start:async()=>({uri:'file:///library/offline.movpkg',size:1024}),pause:async()=>true,resume:async()=>true,cancel:async()=>true};
const hls=(await load('src/lib/downloadBackends/hlsBackend.ios.ts',{...base,'react-native':{NativeModules:{VegaHLS:nativeHls},NativeEventEmitter:class{addListener(_name,fn){listener=fn;return {remove(){removed++;}};}}}})).hlsDownloadBackend;
test('HLS output retains the AVFoundation package path and real final size',async()=>{const target={...destination};await hls.start({record,destination:target});assert.equal(target.directFinalDocumentUri,'file:///library/offline.movpkg');assert.equal(target.nativeOutputSize,1024);assert.equal(removed,1);});
const locationMock={copyFileToSaf:async()=>{throw Error('SAF forbidden');},findSafEntryByName:async()=>null,getDownloadFileName:(name,type)=>`${name}.${type}`,getDownloadMimeType:()=>'',getOrCreateSafDirectory:async()=>'',getTVDefaultDownloadLocation:()=>({path:'/android'}),isSafDownloadLocation:loc=>loc.type==='saf',validateDownloadLocationAccess:async()=>true};
const output=await load('src/lib/downloadDestination.ts',{'@dr.pogodin/react-native-fs':fs,'expo-file-system/legacy':{getInfoAsync:async()=>{throw Error('unexpected legacy access');}},'react-native':{Platform:{OS:'ios',isTV:false},NativeModules:{}},'./downloadLocation':locationMock,'./downloadId':ids});
const finish={downloadId:'job',location:{type:'path',path:'/documents/Downloads'},stagingPath:destination.stagingPath,fileName:'Movie',fileType:'mp4'};
test('Finalizing an iOS download preserves an existing same-named file',async()=>{disk.clear();disk.set(destination.stagingPath,'new-content');disk.set('/documents/Downloads/Movie.mp4','old-content');const result=await output.finalizeDownloadOutput(finish);assert.equal(result.filePath,'/documents/Downloads/Movie (1).mp4');assert.equal(result.size,11);assert.equal(disk.get('/documents/Downloads/Movie.mp4'),'old-content');});
test('Empty downloads cannot be finalized',async()=>{disk.set(destination.stagingPath,'');await assert.rejects(output.finalizeDownloadOutput(finish),/empty/);});
test('HLS finalization uses native package size without Android SAF',async()=>{const result=await output.finalizeDownloadOutput({...finish,directFinalDocumentUri:'file:///library/offline.movpkg',nativeOutputSize:1024});assert.equal(result.size,1024);});
test('Discarding a local offline package uses local deletion',async()=>{disk.set('/library/offline.movpkg',null);await output.discardDownloadDestination('job',{...destination,directFinalDocumentUri:'file:///library/offline.movpkg'});assert.equal(disk.has('/library/offline.movpkg'),false);});
const installedPlayers = new Set(['vlc-x-callback://', 'infuse://', 'movento://']);
let choice='vlc-x-callback', opened,shareCount=0;
const external=await load('src/lib/externalApps.ios.ts',{'react-native':{Linking:{canOpenURL:async url=>installedPlayers.has(url),openURL:async url=>{opened=url;}},Share:{share:async()=>{shareCount++;return {action:'shared'};},dismissedAction:'dismissed'},ActionSheetIOS:{showActionSheetWithOptions:(options,callback)=>callback(options.cancelButtonIndex)}},'./storage':{mainStorage:{getString:()=>choice},settingsStorage:{getBool:()=>true}},'../platform/iosFiles':{iosFiles:()=>({shareFile:async()=>{shareCount++;return true;}})}});
for (const [scheme, action] of [['vlc-x-callback', 'stream'], ['infuse', 'play'], ['movento', 'play']]) {
  test(`${scheme} receives the fully encoded video URL`, async () => {
    choice = scheme;
    const url = 'https://example.test/a%20b?q=a+b&token=b#x';
    await external.openExternalApp('player', url, null);
    assert.equal(opened, `${scheme}://x-callback-url/${action}?url=${encodeURIComponent(url)}`);
  });
}
test('Removing Movento hides it and prompts for a replacement', async () => {
  choice = 'movento';
  opened = undefined;
  installedPlayers.delete('movento://');
  try {
    const apps = await external.listExternalApps('player');
    assert.equal(apps.some(app => app.packageName === 'movento'), false);
    assert.equal(await external.openExternalApp('player', 'https://example.test/video', null), false);
    assert.equal(opened, undefined);
  } finally {
    installedPlayers.add('movento://');
  }
});
test('Header-dependent streams fail explicitly instead of launching a broken external link',async()=>{await assert.rejects(external.openExternalApp('player','https://example.test/movie',null,{Cookie:'session=secret'}),/request headers/);});
test('External-app cancellation returns false and does not open anything',async()=>{choice='ask';opened=undefined;assert.equal(await external.openExternalApp('player','https://example.test/movie',null),false);assert.equal(opened,undefined);});
test('Local video export opens the native share sheet',async()=>{await external.openExternalApp('player','file:///documents/a.mp4',null);assert.equal(shareCount,1);});
const manifest=revision=>({schemaVersion:1,deviceId:'phone',revision,generatedAt:revision,downloads:{},history:{},watchlist:{},tombstones:{}});
const sync=await load('src/lib/sync/mobileManifestStorage.ios.ts',{'@dr.pogodin/react-native-fs':fs,'../../platform/iosFiles':{iosFiles:()=>({writeText:fs.writeFile,restoreAccess:async path=>path.replace('/old','/documents')}),ensureIOSDownloadPath:async path=>path.replace('/old','/documents')},'../storage':{settingsStorage:{isSyncEnabled:()=>true}}});
const syncLocation={type:'path',path:'/old/Downloads'};
test('Folder sync restores its bookmark and rewrites one device manifest',async()=>{disk.clear();disk.set('/documents/Downloads',null);for(let i=1;i<=3;i++)assert.equal(await sync.writeMobileSyncManifest(syncLocation,manifest(i)),true);const data=await sync.readMobileSyncManifests(syncLocation);assert.equal(data.length,1);assert.equal(data[0].revision,3);assert.equal([...disk.keys()].filter(k=>k.endsWith('.pending')).length,0);});
test('Sync ownership conflicts preserve the previous device manifest',async()=>{assert.equal(await sync.writeMobileSyncManifest(syncLocation,manifest(9),()=>false),false);assert.equal((await sync.readMobileSyncManifests(syncLocation))[0].revision,3);});
test('Synced videos are found under restored folder paths',async()=>{disk.set('/documents/Downloads/Movie.mp4','movie');assert.equal(await sync.resolveMobileSyncFile(syncLocation,'Movie.mp4'),'/documents/Downloads/Movie.mp4');});
let incoming='';
const linkMock={Linking:{getInitialURL:async()=>incoming,addEventListener:()=>({remove(){}})}};
const source=await load('src/lib/services/sourceIntent.ios.ts',{'react-native':linkMock});
test('Source deep links accept HTTP repositories and reject executable schemes',async()=>{incoming='vega://source?url='+encodeURIComponent('https://example.test/source.json');assert.equal((await source.getInitialSourceIntent()).url,'https://example.test/source.json');incoming='vega://source?url=javascript:alert(1)';assert.equal(await source.getInitialSourceIntent(),null);});

const errors = await load('src/lib/player/playbackErrorRetry.ts');
test('iOS format errors retain native code, domain and reason in copied diagnostics', async () => {
  const event={error:{code:-11828,domain:'AVFoundationErrorDomain',localizedDescription:'Cannot Open',localizedFailureReason:'This media format is not supported.'}};
  const result=errors.formatPlaybackErrorDetails(event,{streamTitle:'CF Storage',decoderMode:'Automatic (iOS)'});
  assert.equal(errors.getPlaybackErrorCode(event),-11828);
  assert.equal(result.title,'Unsupported Stream Format');
  assert.equal(result.isNetwork,false);
  for(const text of ['-11828','AVFoundationErrorDomain','Cannot Open','This media format is not supported.']) assert.ok(result.rawMessage.includes(text));
});
test('Native network errors and Android Media3 errors keep distinct retry policies', async () => {
  assert.equal(errors.isNetworkPlaybackError({error:{domain:'NSURLErrorDomain',code:-1001}}),true);
  assert.equal(errors.isNetworkPlaybackError({error:{domain:'NSURLErrorDomain',code:-1200}}),false);
  assert.equal(errors.getPlaybackErrorCode({error:{errorCode:'22001'}}),2001);
  assert.equal(errors.isNetworkPlaybackError({error:{errorCode:'22001'}}),true);
});
const iosPaths = await load('src/platform/iosFiles.ts', {'@dr.pogodin/react-native-fs':fs,
  'react-native':{NativeModules:{VegaIOS:{restoreAccess:async p=>p.replace('/old','/documents')}}}});
test('Fresh installs create default Downloads before a read, including re-rooted paths', async () => {
  disk.clear();
  assert.equal(await iosPaths.ensureIOSDownloadPath('/old/Downloads'),'/documents/Downloads');
  assert.equal(await fs.exists('/documents/Downloads'),true);
  await fs.writeFile('/documents/Downloads/keep.mkv','keep');
  await iosPaths.ensureIOSDownloadPath('/documents/Downloads');
  assert.equal(await fs.readFile('/documents/Downloads/keep.mkv'),'keep');
});
test('Missing user-selected folders are never silently recreated', async () => {
  await iosPaths.ensureIOSDownloadPath('/external/Downloads');
  assert.equal(await fs.exists('/external/Downloads'),false);
});
const syncFileIo = await load('src/lib/sync/v2/fileIo.ts', {
  './lanCrypto': {base64ToBytes: b => Uint8Array.from(Buffer.from(b, 'base64')), bytesToBase64: u => Buffer.from(u).toString('base64'), Sha256Hasher: class { update() { return this; } digestHex() { return '0'.repeat(64); } }},
  'react-native': {
    Platform: {OS: 'ios', isTV: false},
    NativeModules: {
      VegaIOS: {
        getNetworkTransportState: async () => ({connected: true, interfaceKind: 'wifi', isMetered: false, isRoaming: false}),
        getBatteryState: async () => ({isCharging: true, batteryLevel: 0.85, isPowerSaveMode: false}),
        sha256File: async () => ({sha256: 'a'.repeat(64), size: 123}),
      },
    },
  },
  '../../../platform/iosFiles': {ensureIOSDownloadPath: async p => p.replace('/old', '/documents')},
  '@dr.pogodin/react-native-fs': fs,
});
test('iOS sync fileIo delegates network, battery, and SHA-256 to VegaIOS without Android SAF', async () => {
  assert.deepEqual(await syncFileIo.readMobileNetworkTransportState(), {connected: true, interfaceKind: 'wifi', isMetered: false, isRoaming: false});
  assert.deepEqual(await syncFileIo.readMobileDevicePowerState(), {isCharging: true, batteryLevel: 0.85, isPowerSaveMode: false});
  const io = syncFileIo.createMobileSyncFileIO({getDestination: () => ({kind: 'path', root: '/old/Downloads'})});
  assert.equal(io.isSafDestination(), false);
  assert.deepEqual(await io.sha256File('/old/Downloads/a.mp4'), {sha256: 'a'.repeat(64), size: 123});
  assert.equal(await syncFileIo.mobileBackgroundScheduler.scheduleBackgroundSync(30, true, false), false);
});
let count=0;
for(const [name,fn] of tests){try{await fn();count++;console.log(`PASS ${name}`);}catch(error){console.error(`FAIL ${name}`,error);process.exitCode=1;}}
console.log(`${count}/${tests.length} adapter tests passed. Native modules are mocked; this is not an iPhone test.`);
