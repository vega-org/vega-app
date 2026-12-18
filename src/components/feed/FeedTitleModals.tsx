import React from 'react';
import type {
  ExternalItemAttachment,
  ExternalListItem,
  ExternalListRouteContext,
} from '../../lib/library/externalListTypes';
import type {WatchListItem} from '../../lib/storage/WatchListStorage';
import ExternalTitleAttachModal from '../library/ExternalTitleAttachModal';
import ExternalTitleMenuModal from '../library/ExternalTitleMenuModal';
import LibraryCollectionDialog from '../library/LibraryCollectionDialog';

interface FeedTitleModalsProps {
  attachTarget?: ExternalListRouteContext;
  attachAttachment?: ExternalItemAttachment;
  menuTarget?: ExternalListItem;
  menuAttachment?: ExternalItemAttachment;
  menuProviderLabel?: string;
  saveDialogItem?: WatchListItem;
  onCloseAttach: () => void;
  onImportLocalFolder: (target: ExternalListRouteContext) => void;
  onAttach: (draft: Omit<ExternalItemAttachment, 'attachedAt'>) => void;
  onCloseMenu: () => void;
  onChangeSource: () => void;
  onOpenTitle: () => void;
  onSaveToLibrary: () => void;
  onRemoveAttachment: () => void;
  onCloseSaveDialog: () => void;
}

const FeedTitleModals = ({
  attachTarget,
  attachAttachment,
  menuTarget,
  menuAttachment,
  menuProviderLabel,
  saveDialogItem,
  onCloseAttach,
  onImportLocalFolder,
  onAttach,
  onCloseMenu,
  onChangeSource,
  onOpenTitle,
  onSaveToLibrary,
  onRemoveAttachment,
  onCloseSaveDialog,
}: FeedTitleModalsProps) => (
  <>
    <ExternalTitleAttachModal
      visible={Boolean(attachTarget)}
      item={attachTarget}
      currentAttachment={attachAttachment}
      onClose={onCloseAttach}
      onImportLocalFolder={onImportLocalFolder}
      onAttach={onAttach}
    />
    <ExternalTitleMenuModal
      visible={Boolean(menuTarget)}
      item={menuTarget}
      attachment={menuAttachment}
      providerLabel={menuProviderLabel}
      onClose={onCloseMenu}
      onChangeSource={onChangeSource}
      onOpenTitle={onOpenTitle}
      onSaveToLibrary={onSaveToLibrary}
      onRemoveAttachment={onRemoveAttachment}
    />
    <LibraryCollectionDialog
      visible={Boolean(saveDialogItem)}
      item={saveDialogItem}
      onClose={onCloseSaveDialog}
    />
  </>
);

export default FeedTitleModals;
