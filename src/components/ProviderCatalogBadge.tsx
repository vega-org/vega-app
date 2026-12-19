import React from 'react';
import {Text} from 'react-native';
import {useM3Colors} from '../theme/M3PaletteContext';

export default function ProviderCatalogBadge() {
  const colors = useM3Colors();
  return (
    <Text
      accessibilityLabel="Catalog only provider"
      style={{
        alignSelf: 'center',
        backgroundColor: colors.secondaryContainer,
        color: colors.onSecondaryContainer,
        borderRadius: 4,
        paddingHorizontal: 5,
        paddingVertical: 2,
        marginLeft: 4,
        fontSize: 10,
        fontWeight: '700',
      }}>
      Catalog
    </Text>
  );
}
