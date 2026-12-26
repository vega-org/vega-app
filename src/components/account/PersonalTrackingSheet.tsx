import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {useEffect, useState} from 'react';
import {Pressable, Switch, TextInput, useWindowDimensions, View} from 'react-native';
import {accountBackendEnabled} from '../../lib/account/config';
import usePersonalTrackingStore, {
  type PersonalWatchStatus,
} from '../../lib/account/personalTrackingStore';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {Button as TrackingButton, Panel, Title} from '../tracking/Controls';
import {RatingBar} from '../tracking/Ratings';
import {TrackerLogo} from '../tracking/TrackerLogo';
import {TVFocusable} from '../tv';
import {getSwitchColors} from '../ui/switchColors';
import AppText from '../ui/Text';

interface Props {
  visible: boolean;
  titleId: string;
  titleName: string;
  kind: 'movie' | 'series';
  poster?: string;
  backdrop?: string;
  year?: number | string;
  episodeId?: string | null;
  episodeLabel?: string;
  onTitlePress?: () => void;
  onClose: () => void;
}

export default function PersonalTrackingSheet({
  visible,
  titleId,
  titleName,
  kind,
  poster,
  backdrop,
  year,
  episodeId,
  episodeLabel,
  onTitlePress,
  onClose,
}: Props) {
  const colors = useM3Colors();
  const compact = useWindowDimensions().height < 440;
  const statusRecord = usePersonalTrackingStore(s => s.statuses[titleId]);
  const ratingRecord = usePersonalTrackingStore(s => s.ratings[titleId]);
  const excluded = usePersonalTrackingStore(s => s.excludedTitleIds.includes(titleId));
  const noteRecord = usePersonalTrackingStore(s => {
    const key = episodeId ? `note_${titleId}_${episodeId}` : `note_${titleId}`;
    return s.notes[key];
  });

  const [status, setStatus] = useState<PersonalWatchStatus>(statusRecord?.state ?? null);
  const [rating, setRating] = useState<number | undefined>(ratingRecord?.score ?? undefined);
  const [note, setNote] = useState(noteRecord?.body ?? '');
  const [episodeOnlyNote, setEpisodeOnlyNote] = useState(Boolean(episodeId));

  useEffect(() => {
    if (!visible) return;
    setStatus(statusRecord?.state ?? null);
    setRating(ratingRecord?.score ?? undefined);
    setNote(noteRecord?.body ?? '');
    setEpisodeOnlyNote(Boolean(episodeId));
  }, [visible, titleId, episodeId, statusRecord?.state, ratingRecord?.score, noteRecord?.body]);

  if (!visible) return null;

  const numericYear = typeof year === 'number' ? year : year ? Number(year) || undefined : undefined;

  const handleSave = () => {
    const store = usePersonalTrackingStore.getState();
    if (!episodeOnlyNote) {
      store.setWatchStatus(titleId, status);
      store.setPersonalRating(
        titleId,
        rating !== undefined && rating >= 1 && rating <= 10 ? Math.round(rating) : null,
      );
    }
    store.saveNote({
      titleId,
      episodeId: episodeOnlyNote ? episodeId : null,
      body: note,
    });
    onClose();
  };

  return (
    <Panel
      title="Vega"
      leading={<TrackerLogo id="vega" size={22} />}
      onTitlePress={onTitlePress}
      onClose={onClose}
      footer={
        <View style={{flexDirection: 'row', gap: 10}}>
          <View style={{flex: 1}}>
            <TrackingButton label="Cancel" onPress={onClose} />
          </View>
          <View style={{flex: 1}}>
            <TrackingButton primary label="Save" onPress={handleSave} />
          </View>
        </View>
      }>
      <Title
        compact={compact}
        backdrop={backdrop}
        content={{kind, title: titleName, poster, provider: 'vega', link: titleId}}
        match={{
          id: titleId,
          title: episodeOnlyNote && episodeLabel ? episodeLabel : titleName,
          poster,
          year: numericYear,
          status: status === 'watched' ? 'Watched' : status === 'watching' ? 'Watching' : undefined,
          rating: rating,
        }}
      />

      {episodeOnlyNote ? (
        <TrackingButton
          label={`Rate ${titleName}`}
          onPress={() => setEpisodeOnlyNote(false)}
        />
      ) : (
        <>
          <View
            style={{
              flexDirection: 'row',
              backgroundColor: colors.surfaceContainerHighest,
              padding: 4,
              borderRadius: 18,
              gap: 4,
            }}>
            {(
              [
                {id: 'watching', label: 'Watching', icon: 'play-circle-outline'},
                {id: 'watched', label: 'Watched', icon: 'check-circle-outline'},
              ] as const
            ).map(item => {
              const selected = status === item.id;
              return (
                <TVFocusable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityState={{selected}}
                  accessibilityLabel={item.label}
                  borderRadius={14}
                  onPress={() => setStatus(prev => (prev === item.id ? null : item.id))}
                  style={{
                    flex: 1,
                    height: 40,
                    borderRadius: 14,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    backgroundColor: selected ? colors.primaryContainer : 'transparent',
                  }}>
                  <MaterialCommunityIcons
                    name={item.icon}
                    size={18}
                    color={selected ? colors.onPrimaryContainer : colors.onSurfaceVariant}
                  />
                  <AppText
                    role="labelLargeEmphasized"
                    style={{
                      color: selected ? colors.onPrimaryContainer : colors.onSurfaceVariant,
                    }}>
                    {item.label}
                  </AppText>
                </TVFocusable>
              );
            })}
          </View>

          <View style={{borderTopWidth: 1, borderColor: colors.outlineVariant, paddingTop: 10}}>
            <RatingBar
              score={rating}
              wholeRatings
              disabled={false}
              canRemove={rating !== undefined}
              onRate={val => setRating(Math.round(val))}
              onRemove={() => setRating(undefined)}
            />
          </View>
        </>
      )}

      <View style={{gap: 6}}>
        <AppText role="labelMediumEmphasized" style={{color: colors.onSurfaceVariant, paddingLeft: 4}}>
          {episodeOnlyNote ? 'Episode note' : 'Private note'}
        </AppText>
        <TextInput
          value={note}
          onChangeText={setNote}
          multiline
          placeholder="Add a personal note…"
          placeholderTextColor={colors.onSurfaceVariant}
          style={{
            borderRadius: 14,
            backgroundColor: colors.surfaceContainerHighest,
            color: colors.onSurface,
            paddingHorizontal: 14,
            paddingVertical: 11,
            minHeight: compact ? 52 : 68,
            fontSize: 14,
            textAlignVertical: 'top',
          }}
        />
      </View>

      <Pressable
        accessibilityRole="switch"
        accessibilityState={{checked: excluded}}
        onPress={() =>
          usePersonalTrackingStore.getState().setTitleExcluded(titleId, !excluded)
        }
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: 14,
          paddingVertical: 11,
          borderRadius: 16,
          backgroundColor: colors.surfaceContainerHighest,
        }}>
        <View style={{flex: 1, paddingRight: 12}}>
          <AppText role="titleSmallEmphasized" style={{color: colors.onSurface}}>
            {accountBackendEnabled ? 'Exclude from sync & stats' : 'Exclude from stats'}
          </AppText>
          <AppText role="bodySmall" style={{color: colors.onSurfaceVariant, marginTop: 2}}>
            {accountBackendEnabled
              ? 'Skip syncing history, progress, and rating for this title.'
              : 'Stop recording viewing activity for this title.'}
          </AppText>
        </View>
        <Switch
          value={excluded}
          onValueChange={val =>
            usePersonalTrackingStore.getState().setTitleExcluded(titleId, val)
          }
          {...getSwitchColors(colors, excluded)}
        />
      </Pressable>
    </Panel>
  );
}
