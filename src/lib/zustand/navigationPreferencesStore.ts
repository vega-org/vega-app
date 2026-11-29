import {create} from 'zustand';
import {settingsStorage} from '../storage';

interface NavigationPreferencesState {
  glassTabBar: boolean;
  setGlassTabBar: (enabled: boolean) => void;
  hideGlassTabBarInSubpages: boolean;
  setHideGlassTabBarInSubpages: (hide: boolean) => void;
  hideDownloadsTab: boolean;
  setHideDownloadsTab: (hide: boolean) => void;
  showContinueWatching: boolean;
  setShowContinueWatching: (show: boolean) => void;
  showHeroLibraryButton: boolean;
  hideAdultProviders: boolean;
  setHideAdultProviders: (hide: boolean) => void;
  setShowHeroLibraryButton: (show: boolean) => void;
  holdPreviewEnabled: boolean;
  setHoldPreviewEnabled: (enabled: boolean) => void;
  holdPreviewOnlyWhileHolding: boolean;
  setHoldPreviewOnlyWhileHolding: (enabled: boolean) => void;
  syncFromStorage: () => void;
}

const readNavigationPreferences = () => ({
  glassTabBar: settingsStorage.isGlassTabBarEnabled(),
  hideGlassTabBarInSubpages: settingsStorage.hideGlassTabBarInSubpages(),
  hideDownloadsTab: settingsStorage.hideDownloadsTab(),
  showContinueWatching: settingsStorage.showContinueWatching(),
  showHeroLibraryButton: settingsStorage.showHeroLibraryButton(),
  hideAdultProviders: settingsStorage.hideAdultProviders(),
  holdPreviewEnabled:
    typeof settingsStorage.isHoldPreviewEnabled === 'function'
      ? settingsStorage.isHoldPreviewEnabled()
      : true,
  holdPreviewOnlyWhileHolding:
    typeof settingsStorage.isHoldPreviewOnlyWhileHolding === 'function'
      ? settingsStorage.isHoldPreviewOnlyWhileHolding()
      : false,
});

const useNavigationPreferencesStore = create<NavigationPreferencesState>(
  set => ({
    ...readNavigationPreferences(),
    setGlassTabBar: enabled => {
      settingsStorage.setGlassTabBarEnabled(enabled);
      set({glassTabBar: enabled});
    },
    setHideGlassTabBarInSubpages: hide => {
      settingsStorage.setHideGlassTabBarInSubpages(hide);
      set({hideGlassTabBarInSubpages: hide});
    },
    setHideDownloadsTab: hide => {
      settingsStorage.setHideDownloadsTab(hide);
      set({hideDownloadsTab: hide});
    },
    setShowContinueWatching: show => {
      settingsStorage.setShowContinueWatching(show);
      set({showContinueWatching: show});
    },
    setHideAdultProviders: hide => {
      settingsStorage.setHideAdultProviders(hide);
      set({hideAdultProviders: hide});
    },
    setShowHeroLibraryButton: show => {
      settingsStorage.setShowHeroLibraryButton(show);
      set({showHeroLibraryButton: show});
    },
    setHoldPreviewEnabled: enabled => {
      if (typeof settingsStorage.setHoldPreviewEnabled === 'function') {
        settingsStorage.setHoldPreviewEnabled(enabled);
      }
      set({holdPreviewEnabled: enabled});
    },
    setHoldPreviewOnlyWhileHolding: enabled => {
      if (
        typeof settingsStorage.setHoldPreviewOnlyWhileHolding === 'function'
      ) {
        settingsStorage.setHoldPreviewOnlyWhileHolding(enabled);
      }
      set({holdPreviewOnlyWhileHolding: enabled});
    },
    syncFromStorage: () => set(readNavigationPreferences()),
  }),
);

export default useNavigationPreferencesStore;
