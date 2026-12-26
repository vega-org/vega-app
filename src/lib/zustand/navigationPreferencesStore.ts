import {create} from 'zustand';
import {
  DEFAULT_NAVIGATION_TAB_ORDER,
  normalizeHiddenNavigationTabs,
  normalizeNavigationTabOrder,
  type HideableNavigationTabId,
  type NavigationTabId,
} from '../navigation/navigationTabs';
import {settingsStorage} from '../storage';

interface NavigationPreferencesState {
  glassTabBar: boolean;
  setGlassTabBar: (enabled: boolean) => void;
  hideGlassTabBarInSubpages: boolean;
  setHideGlassTabBarInSubpages: (hide: boolean) => void;
  showTabBarLabels: boolean;
  setShowTabBarLabels: (show: boolean) => void;
  showProfileInSettingsTab: boolean;
  setShowProfileInSettingsTab: (show: boolean) => void;
  navigationTabOrder: NavigationTabId[];
  setNavigationTabOrder: (order: readonly NavigationTabId[]) => void;
  hiddenNavigationTabs: HideableNavigationTabId[];
  setHiddenNavigationTabs: (tabs: readonly HideableNavigationTabId[]) => void;
  toggleNavigationTabHidden: (tab: NavigationTabId) => void;
  resetNavigationTabs: () => void;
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

const readNavigationPreferences = () => {
  const hiddenNavigationTabs =
    typeof settingsStorage.getHiddenNavigationTabs === 'function'
      ? settingsStorage.getHiddenNavigationTabs()
      : settingsStorage.hideDownloadsTab()
        ? (['DownloadsStack'] as HideableNavigationTabId[])
        : [];
  const navigationTabOrder =
    typeof settingsStorage.getNavigationTabOrder === 'function'
      ? settingsStorage.getNavigationTabOrder()
      : [...DEFAULT_NAVIGATION_TAB_ORDER];

  return {
    glassTabBar: settingsStorage.isGlassTabBarEnabled(),
    hideGlassTabBarInSubpages: settingsStorage.hideGlassTabBarInSubpages(),
    showTabBarLabels:
      typeof settingsStorage.showTabBarLabels === 'function'
        ? settingsStorage.showTabBarLabels()
        : false,
    showProfileInSettingsTab:
      typeof settingsStorage.showProfileInSettingsTab === 'function'
        ? settingsStorage.showProfileInSettingsTab()
        : false,
    navigationTabOrder,
    hiddenNavigationTabs,
    hideDownloadsTab: hiddenNavigationTabs.includes('DownloadsStack'),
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
  };
};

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
    setShowProfileInSettingsTab: show => {
      if (typeof settingsStorage.setShowProfileInSettingsTab === 'function') {
        settingsStorage.setShowProfileInSettingsTab(show);
      }
      set({showProfileInSettingsTab: show});
    },
    setNavigationTabOrder: order => {
      const normalized = normalizeNavigationTabOrder(order);
      if (typeof settingsStorage.setNavigationTabOrder === 'function') {
        settingsStorage.setNavigationTabOrder(normalized);
      }
      set({navigationTabOrder: normalized});
    },
    setHiddenNavigationTabs: tabs => {
      const normalized = normalizeHiddenNavigationTabs(tabs);
      if (typeof settingsStorage.setHiddenNavigationTabs === 'function') {
        settingsStorage.setHiddenNavigationTabs(normalized);
      } else {
        settingsStorage.setHideDownloadsTab(normalized.includes('DownloadsStack'));
      }
      set({
        hiddenNavigationTabs: normalized,
        hideDownloadsTab: normalized.includes('DownloadsStack'),
      });
    },
    toggleNavigationTabHidden: tab => {
      if (tab === 'SettingsStack') {
        return;
      }
      set(state => {
        const isHidden = state.hiddenNavigationTabs.includes(tab);
        const next = normalizeHiddenNavigationTabs(
          isHidden
            ? state.hiddenNavigationTabs.filter(item => item !== tab)
            : [...state.hiddenNavigationTabs, tab],
        );
        if (typeof settingsStorage.setHiddenNavigationTabs === 'function') {
          settingsStorage.setHiddenNavigationTabs(next);
        } else {
          settingsStorage.setHideDownloadsTab(next.includes('DownloadsStack'));
        }
        return {
          hiddenNavigationTabs: next,
          hideDownloadsTab: next.includes('DownloadsStack'),
        };
      });
    },
    resetNavigationTabs: () => {
      const defaultOrder = [...DEFAULT_NAVIGATION_TAB_ORDER];
      const defaultHidden: HideableNavigationTabId[] = [];
      if (typeof settingsStorage.setNavigationTabOrder === 'function') {
        settingsStorage.setNavigationTabOrder(defaultOrder);
      }
      if (typeof settingsStorage.setHiddenNavigationTabs === 'function') {
        settingsStorage.setHiddenNavigationTabs(defaultHidden);
      } else {
        settingsStorage.setHideDownloadsTab(false);
      }
      set({
        navigationTabOrder: defaultOrder,
        hiddenNavigationTabs: defaultHidden,
        hideDownloadsTab: false,
      });
    },
    setHideDownloadsTab: hide => {
      settingsStorage.setHideDownloadsTab(hide);
      set(state => {
        const next = normalizeHiddenNavigationTabs(
          hide
            ? [...state.hiddenNavigationTabs, 'DownloadsStack']
            : state.hiddenNavigationTabs.filter(tab => tab !== 'DownloadsStack'),
        );
        return {
          hiddenNavigationTabs: next,
          hideDownloadsTab: hide,
        };
      });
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
