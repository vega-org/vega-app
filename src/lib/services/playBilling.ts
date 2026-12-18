import {DeviceEventEmitter, NativeModules, Platform} from 'react-native';
import {isPlayStoreBuild} from '../appBuildConfig';

export interface PlayProduct {
  id: string;
  name: string;
  description: string;
  offers: Array<{token: string; price: string}>;
}

export interface PlayPurchase {
  productIds: string[];
  purchaseToken: string;
  state: 0 | 1 | 2;
  acknowledged: boolean;
}

export const PLAY_PURCHASE_STATE = {UNSPECIFIED: 0, PURCHASED: 1, PENDING: 2} as const;

export interface PlayPurchaseUpdate {
  responseCode: number;
  message: string;
  purchases: PlayPurchase[];
}

interface NativePlayBilling {
  getProduct(productId: string): Promise<PlayProduct>;
  launchPurchase(productId: string, offerToken: string): Promise<void>;
  getPurchases(): Promise<PlayPurchase[]>;
  finishPurchase(purchaseToken: string, consumable: boolean): Promise<void>;
}

const getNativeBilling = (): NativePlayBilling | undefined =>
  Platform.OS === 'android' && isPlayStoreBuild()
    ? NativeModules.VegaPlayBilling
    : undefined;

function requireBilling(): NativePlayBilling {
  const billing = getNativeBilling();
  if (!billing) throw new Error('Google Play Billing is unavailable in this build');
  return billing;
}

export const playBilling = {
  isAvailable: () => Boolean(getNativeBilling()),
  getProduct: async (productId: string) => {
    if (!productId.trim()) throw new Error('A product ID is required');
    return requireBilling().getProduct(productId);
  },
  // Resolution only means the Play purchase screen opened. Observe updates or query purchases.
  launchPurchase: async (productId: string, offerToken: string) => {
    if (!productId.trim() || !offerToken.trim()) {
      throw new Error('A product ID and offer token are required');
    }
    return requireBilling().launchPurchase(productId, offerToken);
  },
  getPurchases: async () => requireBilling().getPurchases(),
  // Call only after verifying the completed purchase. Consume repeatable products.
  finishPurchase: async (purchase: PlayPurchase, consumable: boolean) => {
    if (purchase.state !== PLAY_PURCHASE_STATE.PURCHASED) {
      throw new Error('Only completed purchases can be finished');
    }
    if (!purchase.purchaseToken.trim()) throw new Error('A purchase token is required');
    if (consumable || !purchase.acknowledged) {
      await requireBilling().finishPurchase(purchase.purchaseToken, consumable);
    }
  },
  subscribe: (listener: (update: PlayPurchaseUpdate) => void) =>
    DeviceEventEmitter.addListener('VegaPlayBillingPurchaseUpdated', listener),
};
