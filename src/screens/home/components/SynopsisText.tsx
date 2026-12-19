import React from 'react';
import {View} from 'react-native';
import AppText from '../../../components/ui/Text';
import {TVFocusable} from '../../../components/tv';
import {isTV} from '../../../lib/tv';
import {useM3Colors} from '../../../theme/M3PaletteContext';

export default function SynopsisText({
  synopsis,
  expanded,
  onToggle,
}: {
  synopsis: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  const colors = useM3Colors();
  const limit = isTV ? 240 : 75;
  const expandable = synopsis.length > limit;
  const text =
    expandable && !expanded
      ? `${synopsis.slice(0, limit).trimEnd()}...`
      : synopsis;
  const content = (
    <AppText
      role="bodyLarge"
      style={{
        color: isTV ? colors.onSurfaceVariant : '#D1D1D6',
        lineHeight: isTV ? 24 : 20,
      }}>
      {text}
      {expandable && (
        <AppText
          role="bodyLarge"
          accessibilityRole="button"
          accessibilityLabel={
            expanded ? 'Show less synopsis' : 'Read more synopsis'
          }
          accessibilityState={{expanded}}
          onPress={isTV ? undefined : onToggle}
          style={{
            color: isTV ? colors.primary : '#fff',
            fontWeight: '700',
            lineHeight: isTV ? 24 : 20,
          }}>
          {expanded ? ' Show less' : isTV ? ' Read more' : ' MORE'}
        </AppText>
      )}
    </AppText>
  );

  // Native text lays out the link with the final line, including wrapping and
  // font scaling. Never hide it while waiting for measurement callbacks.
  return isTV && expandable ? (
    <TVFocusable
      onPress={onToggle}
      accessibilityRole="button"
      accessibilityLabel={
        expanded ? 'Show less synopsis' : 'Read more synopsis'
      }
      accessibilityState={{expanded}}
      style={{marginTop: 10}}>
      {content}
    </TVFocusable>
  ) : (
    <View style={{marginTop: 10}}>{content}</View>
  );
}
