import React from 'react';
import {
  Host as ComposeHost,
  type HostProps as ComposeHostProps,
  Slider,
  Switch,
  LoadingIndicator,
} from '@expo/ui/jetpack-compose';

type HostProps = ComposeHostProps & {accessibilityLabel?: string};

export function Host({
  accessibilityLabel: _accessibilityLabel,
  ...props
}: HostProps) {
  return <ComposeHost {...props} />;
}

export {Slider, Switch, LoadingIndicator};
