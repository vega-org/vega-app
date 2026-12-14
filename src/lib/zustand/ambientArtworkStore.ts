import {create} from 'zustand';
import type {AmbientArtworkColors} from '../../theme/ambientPalette';

export interface AmbientArtworkState {
  artworkUri: string | null;
  artworkPalette: AmbientArtworkColors | null;
  setArtworkPalette: (
    uri: string | null,
    palette: AmbientArtworkColors | null,
  ) => void;
}

const isSamePalette = (
  a: AmbientArtworkColors | null,
  b: AmbientArtworkColors | null,
): boolean =>
  a === b ||
  (Boolean(a) &&
    Boolean(b) &&
    a!.primary === b!.primary &&
    a!.secondary === b!.secondary &&
    a!.muted === b!.muted);

const useAmbientArtworkStore = create<AmbientArtworkState>(set => ({
  artworkUri: null,
  artworkPalette: null,
  setArtworkPalette: (artworkUri, artworkPalette) =>
    set(state =>
      state.artworkUri === artworkUri &&
      isSamePalette(state.artworkPalette, artworkPalette)
        ? state
        : {artworkUri, artworkPalette},
    ),
}));

export default useAmbientArtworkStore;
