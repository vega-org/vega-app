import {create} from 'zustand';
import {settingsStorage} from '../storage';

interface NavigationPreferencesState {
  glassTabBar: boolean;
  setGlassTabBar: (enabled: boolean) => void;
  hideGlassTabBarInSubpages: boolean;
  setHideGlassTabBarInSubpages: (hide: boolean) => void;
  showTabBarLabels: boolean;
  setShowTabBarLabels: (show: boolean) => void;
  hideDownloadsTab: boolean;
  setHideDownloadsTab: (hide: boolean) => void;
  showContinueWatching: boolean;
  setShowContinueWatching: (show: boolean) => void;
  showHeroLibraryButton: boolean;
  hideAdultProviders: boolean;
  setHideAdultProviders: (hide: boolean) => void;
  hideAdultFromContinueWatching: boolean;
  setHideAdultFromContinueWatching: (hide: boolean) => void;
  setShowHeroLibraryButton: (show: boolean) => void;
  holdPreviewEnabled: boolean;
  setHoldPreviewEnabled: (enabled: boolean) => void;
  holdPreviewOnlyWhileHolding: boolean;
  setHoldPreviewOnlyWhileHolding: (enabled: boolean) => void;
  showHamburgerMenu: boolean;
  setShowHamburgerMenu: (show: boolean) => void;
  disableDrawer: boolean;
  setDisableDrawer: (disable: boolean) => void;
  syncFromStorage: () => void;
}

const readNavigationPreferences = () => ({
  glassTabBar: settingsStorage.isGlassTabBarEnabled(),
  hideGlassTabBarInSubpages: settingsStorage.hideGlassTabBarInSubpages(),
  showTabBarLabels:
    typeof settingsStorage.showTabBarLabels === 'function'
      ? settingsStorage.showTabBarLabels()
      : true,
  hideDownloadsTab: settingsStorage.hideDownloadsTab(),
  showContinueWatching: settingsStorage.showContinueWatching(),
  showHeroLibraryButton: settingsStorage.showHeroLibraryButton(),
  hideAdultProviders: settingsStorage.hideAdultProviders(),
  hideAdultFromContinueWatching:
    typeof settingsStorage.hideAdultFromContinueWatching === 'function'
      ? settingsStorage.hideAdultFromContinueWatching()
      : true,
  holdPreviewEnabled:
    typeof settingsStorage.isHoldPreviewEnabled === 'function'
      ? settingsStorage.isHoldPreviewEnabled()
      : true,
  holdPreviewOnlyWhileHolding:
    typeof settingsStorage.isHoldPreviewOnlyWhileHolding === 'function'
      ? settingsStorage.isHoldPreviewOnlyWhileHolding()
      : false,
  showHamburgerMenu:
    typeof settingsStorage.showHamburgerMenu === 'function'
      ? settingsStorage.showHamburgerMenu()
      : true,
  disableDrawer:
    typeof settingsStorage.getBool === 'function'
      ? settingsStorage.getBool('disableDrawer')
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
    setShowTabBarLabels: show => {
      if (typeof settingsStorage.setShowTabBarLabels === 'function') {
        settingsStorage.setShowTabBarLabels(show);
      }
      set({showTabBarLabels: show});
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
    setHideAdultFromContinueWatching: hide => {
      if (typeof settingsStorage.setHideAdultFromContinueWatching === 'function') {
        settingsStorage.setHideAdultFromContinueWatching(hide);
      }
      set({hideAdultFromContinueWatching: hide});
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
    setShowHamburgerMenu: show => {
      if (typeof settingsStorage.setShowHamburgerMenu === 'function') {
        settingsStorage.setShowHamburgerMenu(show);
      }
      set({showHamburgerMenu: show});
    },
    setDisableDrawer: disable => {
      if (typeof settingsStorage.setBool === 'function') {
        settingsStorage.setBool('disableDrawer', disable);
      }
      set({disableDrawer: disable});
    },
    syncFromStorage: () => set(readNavigationPreferences()),
  }),
);

export default useNavigationPreferencesStore;
