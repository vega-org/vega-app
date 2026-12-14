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

const useAmbientArtworkStore = create<AmbientArtworkState>(set => ({
  artworkUri: null,
  artworkPalette: null,
  setArtworkPalette: (artworkUri, artworkPalette) =>
    set({artworkUri, artworkPalette}),
}));

export default useAmbientArtworkStore;
