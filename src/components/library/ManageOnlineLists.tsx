import React, {useState} from 'react';
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import {customListsQuery, updateCachedLists} from '../../lib/tracking/customLists';
import type {ListChange, OnlineList, Tracker} from '../../lib/tracking/types';
import {Button, Field, Label, Panel} from '../tracking/Controls';
import {TrackerLogo} from '../tracking/TrackerLogo';

type Props = {
  tracker: Tracker;
  account: string;
  onClose: () => void;
  onCreated?: (list: OnlineList) => void;
};

export function ManageOnlineLists({tracker, account, onClose, onCreated}: Props) {
  const client = useQueryClient();
  const lists = useQuery(customListsQuery(tracker, account));
  const [editing, setEditing] = useState<OnlineList | 'new'>();
  const [name, setName] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const change = useMutation({
    scope: {id: JSON.stringify(['manage-lists', tracker.id, account])},
    retry: false,
    mutationFn: async (action: ListChange) => {
      if (tracker.account() !== account || !tracker.changeList) {
        throw new Error('Your account changed. Reopen the list manager.');
      }
      const result = await tracker.changeList(action);
      await updateCachedLists(client, tracker, account, action, result);
      return result;
    },
    onSuccess: (result, action) => {
      setEditing(undefined);
      setConfirmDelete(false);
      if (action.kind === 'create' && result) onCreated?.(result);
    },
  });
  const close = () => {
    if (change.isPending) return;
    change.reset();
    if (confirmDelete) setConfirmDelete(false);
    else if (editing) setEditing(undefined);
    else onClose();
  };
  const trimmed = name.trim();
  const creating = editing === 'new';
  const title = creating ? 'New list' : editing ? editing.name : 'Manage lists';
  return (
    <Panel title={tracker.name + ' · ' + title} leading={<TrackerLogo id={tracker.id} size={20}/>}
      onClose={close} closeLabel={editing ? 'Back' : 'Close'}>
      {!editing ? <>
        <Button primary label="New list" onPress={() => {
          setName('');
          setEditing('new');
        }}/>
        {lists.data?.map(list => (
          <Button key={list.id} label={list.name} onPress={() => {
            setName(list.name);
            setEditing(list);
          }}/>
        ))}
        {lists.isLoading && <Label>Loading lists…</Label>}
        {lists.isError && <Button label="Retry loading lists" onPress={() => void lists.refetch()}/>}
      </> : !creating && confirmDelete ? <>
        <Label>Delete “{editing.name}” from your {tracker.name} account? This removes the list and its memberships.</Label>
        <Button primary label="Confirm delete" loading={change.isPending}
          onPress={() => change.mutate({kind: 'delete', list: editing})}/>
        <Button label="Cancel" disabled={change.isPending} onPress={close}/>
      </> : <>
        {(creating || tracker.id === 'trakt') && <>
          <Field label="List name" value={name} onChange={setName} clearable/>
          {creating && tracker.id === 'trakt' && <Label>New Trakt lists are private.</Label>}
          <Button primary label={creating ? 'Create' : 'Rename'} loading={change.isPending}
            disabled={!trimmed || (!creating && trimmed === editing.name)}
            onPress={() => change.mutate(creating
              ? {kind: 'create', name: trimmed}
              : {kind: 'rename', list: editing, name: trimmed})}/>
        </>}
        {!creating && <Button label="Delete list" disabled={change.isPending}
          onPress={() => { change.reset(); setConfirmDelete(true); }}/>}
      </>}
      {change.error && <Label error>{change.error.message}</Label>}
    </Panel>
  );
}
