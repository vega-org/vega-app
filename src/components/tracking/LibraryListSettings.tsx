import React, {useSyncExternalStore} from 'react';
import {View} from 'react-native';
import {useQuery} from '@tanstack/react-query';
import {customListsQuery} from '../../lib/tracking/customLists';
import {defaultListName, isShown, listKey, onlineListsKey, serviceKey} from '../../lib/tracking/listVisibility';
import {subscribeTrackingStorage, write} from '../../lib/tracking/storage';
import type {Tracker} from '../../lib/tracking/types';
import SettingsSection from '../ui/SettingsSection';
import SettingsSwitchRow from '../ui/SettingsSwitchRow';
import SettingsRow from '../ui/SettingsRow';

function useShown(key: string) {
  return useSyncExternalStore(subscribeTrackingStorage, () => isShown(key));
}

function ListSwitch({title, storageKey}: {title: string; storageKey: string}) {
  const shown = useShown(storageKey);
  return <SettingsSwitchRow title={title} value={shown}
    onValueChange={value => write(storageKey, value)}/>;
}

function ServiceLists({tracker, account}: {tracker: Tracker; account: string}) {
  const key = serviceKey(tracker, account);
  const enabled = useShown(key);
  const lists = useQuery({...customListsQuery(tracker, account), enabled: enabled && !!tracker.customLists});
  return <>
    <SettingsSwitchRow title={tracker.name} description={'@' + account} value={enabled}
      onValueChange={value => write(key, value)}/>
    {enabled && <View style={{paddingLeft: 20}}>
      <ListSwitch title={defaultListName(tracker)} storageKey={listKey(tracker, account)}/>
      {lists.data?.map(list => <ListSwitch key={list.id} title={list.name}
        storageKey={listKey(tracker, account, list.id)}/>)}
      {lists.isError && <SettingsRow title="Retry loading custom lists" onPress={() => void lists.refetch()}/>}
    </View>}
  </>;
}

function ConnectedService({tracker}: {tracker: Tracker}) {
  const account = useSyncExternalStore(subscribeTrackingStorage, () => tracker.account());
  return account ? <ServiceLists tracker={tracker} account={account}/> : null;
}

export function LibraryListSettings({trackers}: {trackers: readonly Tracker[]}) {
  const enabled = useShown(onlineListsKey);
  const services = trackers.filter(tracker => tracker.addToList);
  const connected = useSyncExternalStore(subscribeTrackingStorage,
    () => services.some(tracker => tracker.account()));
  if (!connected) return null;
  return <SettingsSection title="Add to Library">
    <SettingsSwitchRow title="Show online lists" divider={enabled}
      description="Turn off to save only to Vega. Tracking stays unchanged."
      value={enabled} onValueChange={value => write(onlineListsKey, value)}/>
    {enabled && services.map(tracker => <ConnectedService key={tracker.id} tracker={tracker}/>)}
  </SettingsSection>;
}
