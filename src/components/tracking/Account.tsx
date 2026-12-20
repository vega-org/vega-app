import React, {useEffect, useMemo, useState} from 'react';
import {Clipboard, Linking, View} from 'react-native';
import Svg, {Path} from 'react-native-svg';
import qrcode from 'qrcode-generator';
import {useQueryClient} from '@tanstack/react-query';
import {TrackerLogo} from './TrackerLogo';
import {refreshMappings} from '../../lib/tracking/mappings';
import {animeOnly} from '../../lib/tracking/storage';
import {drain, pendingCount} from '../../lib/tracking/queue';
import {accountKey, alwaysConfirm, automaticEnabled, confirmGuesses, markEarlier, requireOptIn, subscribeTrackingStorage, write} from '../../lib/tracking/storage';
import type {Tracker, TrackerCredentials} from '../../lib/tracking/types';
import {useM3Colors} from '../../theme/M3PaletteContext';
import SettingsSection from '../ui/SettingsSection';
import SettingsRow from '../ui/SettingsRow';
import SettingsSwitchRow from '../ui/SettingsSwitchRow';
import LoadingIndicator from '../ui/LoadingIndicator';
import AppText from '../ui/Text';
import {TVFocusable} from '../tv';
import {Button, Field, Label, Loading, Panel} from './Controls';

function Code({url}: {url: string}) {
  const {size, path} = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    const n = qr.getModuleCount();
    let data = '';
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (qr.isDark(y, x)) data += 'M' + x + ' ' + y + 'h1v1h-1z';
      }
    }
    return {size: n + 8, path: data};
  }, [url]);
  return <Svg width={160} height={160} viewBox={`-4 -4 ${size} ${size}`} style={{backgroundColor: 'white'}}>
    <Path d={path} fill="black"/>
  </Svg>;
}

function CredentialsForm({
  trackerName,
  credentials,
  submitLabel,
  onSaved,
}: {
  trackerName: string;
  credentials: TrackerCredentials;
  submitLabel: string;
  onSaved: () => void;
}) {
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [error, setError] = useState('');
  const helpUrl = credentials.helpUrl;
  const requiresSecret = credentials.requiresSecret === true;
  return <>
    <Label>
      {credentials.redirect ? 'Enter your ' + trackerName + ' client ID. Register this redirect URI in your app settings — ' + credentials.redirect : requiresSecret
        ? `Enter your ${trackerName} app client ID and secret to connect.`
        : `Enter your ${trackerName} app client ID to connect (leave secret blank for public PKCE apps).`}
    </Label>
    <Field label="Client ID" value={clientId} onChange={setClientId}/>
    {!credentials.redirect && <Field
      label={requiresSecret ? 'Client secret' : 'Client secret (optional)'}
      value={clientSecret}
      onChange={setClientSecret}
    />}
    {!!error && <Label error>{error}</Label>}
    {helpUrl && <Button label={`Open ${trackerName} apps page`} onPress={() => {
      Linking.openURL(helpUrl).catch(() => setError('Open ' + helpUrl + ' in a browser.'));
    }}/>}
    <Button
      primary
      label={submitLabel}
      disabled={!clientId.trim() || (requiresSecret && !clientSecret.trim())}
      onPress={() => {
        try {
          credentials.save(clientId, clientSecret);
          setError('');
          onSaved();
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : String(reason));
        }
      }}
    />
    {credentials.hasCustom() && <Button label="Clear custom credentials" onPress={() => {
      credentials.clear();
      setClientId('');
      setClientSecret('');
      setError('');
      onSaved();
    }}/>}
  </>;
}

export function Login({tracker, onConnected, onClose, onTitlePress}: {
  tracker: Tracker; onConnected: () => void; onClose: () => void; onTitlePress?: () => void;
}) {
  const colors = useM3Colors();
  const [configured, setConfigured] = useState(() => !tracker.credentials || tracker.credentials.configured());
  const [device, setDevice] = useState<{code: string; url: string}>();
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  // Browser sign-ins wait for a tap instead of leaving the app straight away.
  const [started, setStarted] = useState(() => !tracker.credentials?.redirect);
  const callback = React.useRef(onConnected);
  callback.current = onConnected;
  useEffect(() => {
    if (!configured || !started) return;
    const controller = new AbortController();
    setDevice(undefined);
    setCopied(false);
    setError('');
    tracker.connect((code, url) => setDevice({code, url}), controller.signal)
      .then(() => {
        if (controller.signal.aborted) return;
        drain(tracker).catch(() => {});
        if (tracker.animeList) refreshMappings().catch(() => {});
        callback.current();
      })
      .catch(reason => {
        if (!controller.signal.aborted) setError(reason.message);
      });
    return () => controller.abort();
  }, [configured, started, tracker, attempt]);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  const copyCode = () => {
    if (!device) return;
    Clipboard.setString(device.code);
    setCopied(true);
  };
  const openActivationPage = () => {
    if (!device) return;
    copyCode();
    Linking.openURL(device.url).catch(() => setError('Open the activation page on another device.'));
  };
  return <Panel
    height={device && !error ? 520 : undefined}
    title={'Connect ' + (tracker.shortName ?? tracker.name)}
    leading={<TrackerLogo id={tracker.id} size={22} />}
    onTitlePress={onTitlePress}
    onClose={onClose}
    closeLabel="Cancel">
    {!configured && tracker.credentials ? (
      <CredentialsForm
        trackerName={tracker.name}
        credentials={tracker.credentials}
        submitLabel="Save & continue"
        onSaved={() => {
          setConfigured(!tracker.credentials || tracker.credentials.configured());
          setAttempt(value => value + 1);
        }}
      />
    ) : !started ? <>
      <Label>Vega will open {tracker.name} in your browser. Sign in and approve access, and you'll come back here.</Label>
      <Button primary label="Open sign-in page" onPress={() => setStarted(true)}/>
    </> : error ? <>
      <Label error>{error}</Label>
      <Button label="Try again" onPress={() => setAttempt(value => value + 1)}/>
    </> : device ? <View style={{alignItems: 'center', gap: 14}}>
      <Code url={device.url}/>
      <Label>Scan or open {device.url} and enter this code</Label>
      <TVFocusable
        accessibilityRole="button"
        accessibilityLabel={'Copy code ' + device.code}
        onPress={copyCode}
        borderRadius={16}
        style={{
          backgroundColor: colors.surfaceContainerHighest,
          borderRadius: 16,
          paddingHorizontal: 20,
          paddingVertical: 12,
          alignItems: 'center',
        }}>
        <AppText
          role="headlineSmallEmphasized"
          selectable
          style={{color: colors.onSurface, letterSpacing: 3}}>
          {device.code}
        </AppText>
        <AppText
          role="labelSmall"
          style={{
            color: copied ? colors.primary : colors.onSurfaceVariant,
            marginTop: 2,
          }}>
          {copied ? 'Copied to clipboard' : 'Tap to copy'}
        </AppText>
      </TVFocusable>
      <View style={{flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10}}>
        <Button label={copied ? 'Copied' : 'Copy code'} onPress={copyCode}/>
        <Button primary label="Copy & open page" onPress={openActivationPage}/>
      </View>
      <Loading compact label="Waiting for approval…"/>
    </View> : tracker.credentials?.redirect ? <>
      <Loading label="Waiting for browser approval…"/>
      <Button label="Reopen sign-in" onPress={() => setAttempt(value => value + 1)}/>
    </> : <Loading label="Requesting a code…"/>}
  </Panel>;
}

export function TrackingAccount({tracker, hideAnimeOnly = false}: {tracker: Tracker; hideAnimeOnly?: boolean}) {
  const colors = useM3Colors();
  const client = useQueryClient();
  const [login, setLogin] = useState(false);
  const [editingCredentials, setEditingCredentials] = useState(false);
  const [enabled, setEnabled] = useState(() => automaticEnabled(tracker));
  const [onlyAnime, setOnlyAnime] = useState(() => animeOnly(tracker));
  const [optIn, setOptIn] = useState(() => requireOptIn(tracker));
  const [confirm, setConfirm] = useState(() => confirmGuesses(tracker));
  const [earlier, setEarlier] = useState(() => markEarlier(tracker));
  const [always, setAlways] = useState(() => alwaysConfirm(tracker));
  const [pending, setPending] = useState(() => pendingCount(tracker));
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState('');
  const [account, setAccount] = useState(() => tracker.account());
  const [hasCustom, setHasCustom] = useState(() => Boolean(tracker.credentials?.hasCustom()));
  const [configured, setConfigured] = useState(() => !tracker.credentials || tracker.credentials.configured());

  useEffect(() => {
    const sync = () => {
      setAccount(tracker.account());
      setOnlyAnime(animeOnly(tracker));
      setOptIn(requireOptIn(tracker));
      setConfirm(confirmGuesses(tracker));
      setEarlier(markEarlier(tracker));
      setAlways(alwaysConfirm(tracker));
      setEnabled(automaticEnabled(tracker));
      setPending(pendingCount(tracker));
      setHasCustom(Boolean(tracker.credentials?.hasCustom()));
      setConfigured(!tracker.credentials || tracker.credentials.configured());
    };
    sync();
    return subscribeTrackingStorage(sync);
  }, [tracker]);

  const showCredentialsRow = Boolean(tracker.credentials && (!account || (hasCustom && !tracker.credentials.redirect)));

  return <>
    <SettingsSection title={tracker.name} headerAction={<TrackerLogo id={tracker.id}/>}>
      {tracker.animeList && !hideAnimeOnly && <SettingsSwitchRow title="Only show tracking for anime"
        description="Show this service for anime identified by providers or episode mappings."
        value={onlyAnime} onValueChange={value => write('anime-only:' + tracker.id, value)}/>}
      {account ? <>
        {hideAnimeOnly ? <SettingsRow title="Connected" description={'@' + account}/> : <>
        <SettingsSwitchRow title="Automatic tracking" description={'Connected as @' + account}
          value={enabled} divider onValueChange={value => {
            write('auto:' + accountKey(tracker), value);
            setEnabled(value);
          }}/>
        <SettingsSwitchRow title="Require per-title opt-in"
          description="Only track movies and shows you enable on their Info page."
          value={optIn} onValueChange={value => write('opt-in:' + accountKey(tracker), value)}/>
        <SettingsSwitchRow title="Confirm guessed episodes"
          description="Ask before updating inferred episodes. When off, send complete guesses and skip missing numbers."
          value={confirm} onValueChange={value => write('confirm:' + accountKey(tracker), value)}/>
        <SettingsSwitchRow title="Always confirm episodes"
          description="Ask before every automatic update, even when the provider supplies the episode number."
          value={always} onValueChange={value => write('always-confirm:' + accountKey(tracker), value)}/>
        {!tracker.cumulative && <SettingsSwitchRow title="Mark earlier episodes"
          description="When an episode is marked watched, also mark earlier unwatched episodes, like Mark through here."
          value={earlier} onValueChange={value => write('mark-earlier:' + accountKey(tracker), value)}/>}
        </>}
        {pending > 0 && <SettingsRow
          title="Retry pending updates"
          description={retrying ? 'Syncing pending updates…' : String(pending)}
          trailing={retrying ? <LoadingIndicator size={18}/> : undefined}
          onPress={() => {
            if (retrying) return;
            setRetrying(true);
            drain(tracker)
              .catch(() => {})
              .finally(() => {
                setPending(pendingCount(tracker));
                setRetrying(false);
              });
          }}/>}
        <SettingsRow title={'Disconnect ' + tracker.name} divider={showCredentialsRow} onPress={() => {
          client.removeQueries({queryKey: ['tracking', accountKey(tracker)]});
          tracker.disconnect().catch(() => setError('Disconnected locally. Revoke access on ' + tracker.name + ' if needed.'));
          setAccount(undefined);
          setEnabled(false);
          setPending(0);
        }}/>
      </> : <SettingsRow title={'Connect ' + tracker.name} icon="account-circle-outline"
        description="Track playback, manage watch history and rate titles" divider={showCredentialsRow}
        onPress={() => {setError(''); setLogin(true);}}/>}
      {showCredentialsRow && <SettingsRow
        title={hasCustom ? 'Custom app credentials' : 'App credentials'}
        description={
          hasCustom
            ? 'Using custom app credentials'
            : configured
              ? 'Using build credentials (tap to override)'
              : 'Required to connect ' + tracker.name
        }
        divider={false}
        onPress={() => setEditingCredentials(true)}
      />}
    </SettingsSection>
    {!!tracker.notice && (
      <View style={{marginTop: -16, marginBottom: 20, paddingHorizontal: 4}}>
        <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
          {tracker.notice}
        </AppText>
      </View>
    )}
    {!!error && <Label error>{error}</Label>}
    {editingCredentials && tracker.credentials && <Panel
      title={tracker.name + ' credentials'}
      onClose={() => setEditingCredentials(false)}>
      <CredentialsForm
        trackerName={tracker.name}
        credentials={tracker.credentials}
        submitLabel="Save credentials"
        onSaved={() => setEditingCredentials(false)}
      />
    </Panel>}
    {login && <Login tracker={tracker} onClose={() => setLogin(false)} onConnected={() => {
      setAccount(tracker.account());
      setEnabled(automaticEnabled(tracker));
      setPending(pendingCount(tracker));
      setLogin(false);
    }}/>}
  </>;
}
