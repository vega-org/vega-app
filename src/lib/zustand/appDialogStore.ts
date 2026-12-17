import {create} from 'zustand';
import type {
  AppDialogAction,
  AppDialogDismissOption,
  AppDialogVariant,
} from '../../components/AppDialog';

export interface GlobalAppDialog {
  title: string;
  message: string;
  progress?: number | null;
  onDismiss?: () => void;
  messageFormat?: 'plain' | 'markdown';
  variant?: AppDialogVariant;
  actions?: AppDialogAction[];
  dismissOption?: AppDialogDismissOption;
  dismissible?: boolean;
}

interface AppDialogState {
  dialog?: GlobalAppDialog;
  showDialog: (dialog: GlobalAppDialog) => void;
  dismissDialog: (force?: boolean) => void;
}

const useAppDialogStore = create<AppDialogState>(set => ({
  dialog: undefined,
  showDialog: dialog =>
    set(state =>
      state.dialog?.dismissible === false && dialog.dismissible !== false
        ? state
        : {dialog},
    ),
  dismissDialog: (force = false) =>
    set(state =>
      !force && state.dialog?.dismissible === false
        ? state
        : {dialog: undefined},
    ),
}));

export const showAppDialog = (dialog: GlobalAppDialog) => {
  useAppDialogStore.getState().showDialog(dialog);
};

export default useAppDialogStore;
