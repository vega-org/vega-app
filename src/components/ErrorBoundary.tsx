import React from 'react';
import {View, Text} from 'react-native';
import TVTouchable from './tv/TVTouchable';
import {useM3Colors} from '../theme/M3PaletteContext';

interface ErrorFallbackProps {
  error: Error;
  resetError: () => void;
}

export const ErrorFallback: React.FC<ErrorFallbackProps> = ({
  error,
  resetError,
}) => {
  const colors = useM3Colors();
  return (
    <View
      className="flex-1 justify-center items-center p-4"
      style={{backgroundColor: colors.background}}>
      <Text
        className="text-lg font-bold mb-4 text-center"
        style={{color: colors.error}}>
        Something went wrong
      </Text>
      <Text
        className="text-sm mb-6 text-center"
        style={{color: colors.onSurfaceVariant}}>
        {error.message || 'An unexpected error occurred'}
      </Text>
      <TVTouchable
        hasTVPreferredFocus
        onPress={resetError}
        className="px-6 py-3 rounded-lg"
        style={{backgroundColor: colors.primary}}>
        <Text className="font-semibold" style={{color: colors.onPrimary}}>
          Try Again
        </Text>
      </TVTouchable>
    </View>
  );
};

interface QueryErrorBoundaryProps {
  children: React.ReactNode;
  fallback?: React.ComponentType<ErrorFallbackProps>;
}

interface QueryErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class QueryErrorBoundary extends React.Component<
  QueryErrorBoundaryProps,
  QueryErrorBoundaryState
> {
  constructor(props: QueryErrorBoundaryProps) {
    super(props);
    this.state = {hasError: false, error: null};
  }

  static getDerivedStateFromError(error: Error): QueryErrorBoundaryState {
    return {hasError: true, error};
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('QueryErrorBoundary caught an error:', error, errorInfo);
  }

  resetError = () => {
    this.setState({hasError: false, error: null});
  };

  render() {
    if (this.state.hasError && this.state.error) {
      const FallbackComponent = this.props.fallback || ErrorFallback;
      return (
        <FallbackComponent
          error={this.state.error}
          resetError={this.resetError}
        />
      );
    }

    return this.props.children;
  }
}
