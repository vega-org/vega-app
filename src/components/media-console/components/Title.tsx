import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {controlForegroundColor} from '../../../lib/player/controlStyle';
import {styles} from './styles';

interface TitleProps {
  primary: string;
  secondary?: string;
  status?: string;
  scale?: number;
  opacity?: number;
}

export const Title = (title: TitleProps) => {
  if (title) {
    const scale = title.scale ?? 1;
    const opacity = title.opacity ?? 1;
    return (
      <View
        style={[
          styles.control,
          _styles.title,
          {
            paddingTop: 0,
            paddingBottom: 0,
          },
        ]}>
        <Text
          style={[
            styles.text,
            _styles.titleText,
            {
              color: controlForegroundColor(opacity),
              fontSize: 17 * scale,
              lineHeight: 22 * scale,
              fontWeight: '700',
              letterSpacing: -0.2,
              includeFontPadding: false,
            },
          ]}
          numberOfLines={1}>
          {title.primary}
        </Text>
        {title.secondary && (
          <Text
            style={[
              _styles.secondaryText,
              {
                color: controlForegroundColor(opacity, 0.78),
                fontSize: 12.5 * scale,
                lineHeight: 16 * scale,
                fontWeight: '500',
                includeFontPadding: false,
              },
            ]}
            numberOfLines={1}>
            {title.secondary}
          </Text>
        )}
        {title.status ? (
          <Text
            style={[
              _styles.statusText,
              {
                color: controlForegroundColor(opacity, 0.78),
                fontSize: 10.5 * scale,
                fontWeight: '600',
                includeFontPadding: false,
              },
            ]}
            numberOfLines={1}>
            {title.status}
          </Text>
        ) : null}
      </View>
    );
  }

  return null;
};

const _styles = StyleSheet.create({
  title: {
    alignItems: 'flex-start',
    justifyContent: 'center',
    flexShrink: 1,
    flexDirection: 'column',
    padding: 0,
    marginRight: 0,
    marginTop: 0,
    minHeight: 38,
  },
  titleText: {
    textAlign: 'left',
  },
  statusText: {
    marginTop: 2,
  },
  secondaryText: {
    marginTop: 1,
  },
});
