import React from 'react';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {HomeStackParamList} from '../App';
import {useBrowsingProvider} from '../lib/hooks/useVisibleProviders';
import SearchDialog from './SearchDialog';

export default function HomeProviderSearch({searchActive, setSearchActive}: {
  searchActive: boolean;
  setSearchActive: (open: boolean) => void;
}) {
  const navigation = useNavigation<NativeStackNavigationProp<HomeStackParamList>>();
  const provider = useBrowsingProvider();
  if (!searchActive) return null;
  return (
    <SearchDialog
      placeholder={`Search in ${provider.display_name}...`}
      onClose={() => setSearchActive(false)}
      onSearch={query => {
        if (/^https?:\/\//i.test(query)) {
          navigation.navigate('Info', {
            link: query,
            provider: provider.value,
          });
          return;
        }
        navigation.navigate('ScrollList', {
          providerValue: provider.value,
          filter: query,
          title: provider.display_name,
          isSearch: true,
        });
      }}
    />
  );
}
