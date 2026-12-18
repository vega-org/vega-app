import React, {useEffect, useRef, useState} from 'react';
import {Animated, Platform, StyleSheet, useWindowDimensions, View} from 'react-native';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import {settingsStorage} from '../../lib/storage';
import {isTV} from '../../lib/tv';
import {accountKey} from '../../lib/tracking/storage';
import type {Target, Tracker} from '../../lib/tracking/types';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable} from '../tv';
import LoadingIndicator from '../ui/LoadingIndicator';
import AppText from '../ui/Text';
import {IconAction, Label, usePanelPreview} from './Controls';

const descriptions = [
  'Awful', 'Bad', 'Poor', 'Disappointing', 'Meh',
  'Decent', 'Good', 'Great', 'Excellent', 'Loved it',
];

const stars = Array.from({length: 10}, (_, i) => i + 1);
const wholeSteps = Array.from({length: 10}, (_, i) => i + 1);
const halfSteps = Array.from({length: 20}, (_, i) => (i + 1) / 2);
const describe = (score: number) => {
  const index = Math.max(0, Math.min(descriptions.length - 1, Math.ceil(score) - 1));
  return score.toFixed(1) + ' • ' + descriptions[index];
};

const StarSlot = React.memo(function AnimatedStar({active, name, color, size}: {
  active: boolean; name: 'star' | 'star-half-full' | 'star-outline'; color: string; size: number;
}) {
  const wasActive = useRef(false);
  const [lift] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!active && !wasActive.current) return;
    wasActive.current = active;
    const motion = Animated.timing(lift, {toValue: active ? 1 : 0, duration: active ? 95 : 150, useNativeDriver: true});
    motion.start();
    return () => motion.stop();
  }, [active, lift]);
  return <Animated.View style={[styles.slot, {transform: [
    {translateY: lift.interpolate({inputRange: [0, 1], outputRange: [0, -12]})},
    {scale: lift.interpolate({inputRange: [0, 1], outputRange: [1, 1.16]})},
  ]}]}>
    <MaterialCommunityIcons name={name} size={size} color={color}/>
  </Animated.View>;
});

function StarRow({score, preview = false}: {score: number; preview?: boolean}) {
  const colors = useM3Colors();
  const {width} = useWindowDimensions();
  const size = Math.min(36, Math.floor((width - 60) / 10));
  return (
    <View pointerEvents="none" style={styles.row}>
      {stars.map(star => {
        const full = score >= star;
        const half = score === star - 0.5;
        const active = preview && star === Math.ceil(score);
        return (
          <StarSlot key={star} active={active}
              name={full ? 'star' : half ? 'star-half-full' : 'star-outline'}
              size={preview ? size : size - 2}
              color={preview ? '#fff' : full || half ? colors.primary : colors.outline}
          />
        );
      })}
    </View>
  );
}

function RatingPreview({score}: {score: number}) {
  return (
    <View pointerEvents="none" accessible={false} style={styles.preview}>
      <AppText role="titleLargeEmphasized" style={styles.description}>
        {describe(score)}
      </AppText>
      <StarRow score={score} preview/>
    </View>
  );
}

function tick() {
  if (isTV || !settingsStorage.isHapticFeedbackEnabled()) return;
  ReactNativeHapticFeedback.trigger(Platform.OS === 'ios' ? 'selection' : 'effectTick', {
    enableVibrateFallback: true,
    ignoreAndroidSystemSettings: false,
  });
}

type SliderProps = {
  wholeRatings?: boolean;
  score: number;
  disabled: boolean;
  onRate: (score: number) => void;
};

export function StarSlider({score, disabled, onRate, wholeRatings}: SliderProps) {
  const steps = wholeRatings ? wholeSteps : halfSteps;
  const increment = wholeRatings ? 1 : 0.5;
  const showPreview = usePanelPreview();
  const width = useRef(0);
  const origin = useRef(0);
  const dragging = useRef<number | undefined>(undefined);
  const [focused, setFocused] = useState<number>();

  useEffect(() => () => {
    if (dragging.current !== undefined) showPreview(null);
  }, [showPreview]);

  // Divide the slider into the scores supported by this service.
  const previewAt = (pageX: number) => {
    const localX = pageX - origin.current;
    const index = Math.floor(localX / width.current * steps.length);
    const next = steps[Math.max(0, Math.min(steps.length - 1, index))];
    if (next !== dragging.current) {
      dragging.current = next;
      showPreview(<RatingPreview score={next}/>);
      tick();
    }
    return next;
  };
  const cancel = () => {
    dragging.current = undefined;
    showPreview(null);
  };

  if (isTV) {
    return (
      <View style={styles.slider}>
        <StarRow score={focused ?? score}/>
        <View style={styles.remoteSteps}>
          {steps.map(value => (
              <TVFocusable key={value} accessibilityRole="button"
                accessibilityLabel={describe(value)}
                accessibilityState={{selected: value === score}}
                disabled={disabled} borderRadius={8} style={styles.remoteStep}
                onFocus={() => setFocused(value)} onBlur={() => setFocused(undefined)}
                onPress={() => onRate(value)}>
                <View/>
              </TVFocusable>
          ))}
        </View>
      </View>
    );
  }

  return (
    <View
      testID="tracking-star-slider"
      style={styles.slider}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Your rating"
      accessibilityState={{disabled}}
      accessibilityValue={{min: 0, max: 10, now: score, text: score ? describe(score) : 'Unrated'}}
      accessibilityActions={[{name: 'increment'}, {name: 'decrement'}]}
      onAccessibilityAction={({nativeEvent}) => {
        if (disabled) return;
        const next = score + (nativeEvent.actionName === 'increment' ? increment : -increment);
        if (next < increment || next > 10) return;
        tick();
        onRate(next);
      }}
      onLayout={({nativeEvent}) => { width.current = nativeEvent.layout.width; }}
      onStartShouldSetResponder={() => !disabled && width.current > 0}
      onResponderGrant={({nativeEvent}) => {
        origin.current = nativeEvent.pageX - nativeEvent.locationX;
        previewAt(nativeEvent.pageX);
      }}
      onResponderMove={({nativeEvent}) => {
        if (dragging.current !== undefined) previewAt(nativeEvent.pageX);
      }}
      onResponderRelease={({nativeEvent}) => {
        if (dragging.current === undefined) return;
        const next = previewAt(nativeEvent.pageX);
        cancel();
        if (!disabled && next !== score) onRate(next);
      }}
      onResponderTerminationRequest={() => false}
      onResponderTerminate={cancel}>
      <StarRow score={score}/>
    </View>
  );
}

const styles = StyleSheet.create({
  slider: {width: '100%', maxWidth: 380, height: 50, alignSelf: 'center'},
  row: {width: '100%', maxWidth: 380, height: 50, flexDirection: 'row', direction: 'ltr'},
  slot: {flex: 1, alignItems: 'center', justifyContent: 'center'},
  remoteSteps: {...StyleSheet.absoluteFill, flexDirection: 'row', direction: 'ltr'},
  remoteStep: {flex: 1, borderRadius: 8},
  preview: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: '12%',
    backgroundColor: 'rgba(10, 10, 15, 0.88)',
  },
  description: {color: '#fff', marginBottom: 24},
});

export function RatingBar({
  score, wholeRatings, disabled, pending, right, caption, error, onRate, onRemove, canRemove = !!score,
}: {
  score?: number; wholeRatings?: boolean; disabled: boolean; pending?: boolean;
  right?: React.ReactNode; caption?: string; error?: string;
  onRate: (score: number) => void; onRemove: () => void; canRemove?: boolean;
}) {
  const colors = useM3Colors();
  return <>
    <View style={{flexDirection: 'row', alignItems: 'center', height: 40}}>
      <AppText role="labelLarge" style={{color: colors.onSurface, flex: 1}}>
        {score ? describe(score) : isTV ? 'Your rating' : 'Slide to rate'}
      </AppText>
      {pending ? <LoadingIndicator size={20}/> : right}
      <IconAction icon="trash-can-outline" label="Remove rating" disabled={!canRemove || pending || disabled}
        onPress={onRemove}/>
    </View>
    <StarSlider wholeRatings={wholeRatings} score={score ?? 0} disabled={disabled || !!pending} onRate={onRate}/>
    {!!caption && <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>{caption}</AppText>}
    {!!error && <Label error>{error}</Label>}
  </>;
}

function Stars({tracker, target}: {tracker: Tracker; target: Target}) {
  const colors = useM3Colors();
  const client = useQueryClient();
  const queryKey = ['tracking', accountKey(tracker), 'ratings', target];
  const ratings = useQuery({queryKey, queryFn: () => tracker.ratings(target), retry: false});
  const save = useMutation({
    mutationFn: (value?: number) => tracker.rate(target, value),
    onSuccess: (_, personal) => client.setQueryData(queryKey, {...ratings.data, personal}),
  });
  const score = save.isPending ? save.variables : ratings.data?.personal;
  const pending = save.isPending || ratings.isFetching;
  return <RatingBar
    score={score}
    wholeRatings={tracker.wholeRatings}
    disabled={!ratings.data}
    pending={pending}
    canRemove={!!score}
    right={ratings.error ?
      <IconAction icon="refresh" label="Retry ratings" onPress={() => ratings.refetch()}/> :
      <AppText role="labelMedium" style={{color: colors.onSurfaceVariant}}>
        {ratings.data?.community ? 'Community  ' + ratings.data.community.toFixed(1) + '/10' : ''}
      </AppText>}
    error={save.error?.message}
    onRate={value => save.mutate(value)}
    onRemove={() => save.mutate(undefined)}/>;
}

export function Ratings({tracker, target}: {tracker: Tracker; target: Target}) {
  const [episodeRating, setEpisodeRating] = useState(false);
  const colors = useM3Colors();
  const movie = target.kind === 'movie';
  const selected = episodeRating && target.episode ? target : {id: target.id, kind: target.kind};
  return <View style={{borderTopWidth: 1, borderColor: colors.outlineVariant, paddingTop: 12}}>
    {!movie && !tracker.cumulative && <View style={{flexDirection: 'row', backgroundColor: colors.surfaceContainerHighest,
      padding: 3, borderRadius: 20}}>
      {['Show rating', 'Episode rating'].map((text, i) => {
        const active = Number(!!selected.episode) === i;
        return <TVFocusable key={text} accessibilityLabel={text} accessibilityRole="tab"
          accessibilityState={{selected: active}} disabled={i === 1 && !target.episode}
          onPress={() => setEpisodeRating(i === 1)} borderRadius={18}
          style={{flex: 1, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 18,
            backgroundColor: active ? colors.primaryContainer : 'transparent'}}>
          <AppText role="labelLarge" style={{color: active ? colors.onPrimaryContainer : colors.onSurfaceVariant}}>{text}</AppText>
        </TVFocusable>;
      })}
    </View>}
    <Stars key={selected.episode ? selected.episode.season + ':' + selected.episode.episode : 'title'}
      tracker={tracker} target={selected}/>
  </View>;
}
