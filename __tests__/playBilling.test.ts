import {DeviceEventEmitter, NativeModules} from 'react-native';
import {isPlayStoreBuild} from '../src/lib/appBuildConfig';
import {playBilling, PLAY_PURCHASE_STATE} from '../src/lib/services/playBilling';

jest.mock('../src/lib/appBuildConfig', () => ({isPlayStoreBuild: jest.fn()}));
jest.mock('react-native', () => ({
  Platform: {OS: 'android'},
  NativeModules: {},
  DeviceEventEmitter: {addListener: jest.fn()},
}));

const billing = {
  getProduct: jest.fn(),
  launchPurchase: jest.fn(),
  getPurchases: jest.fn(),
  finishPurchase: jest.fn(),
};
const purchased = {
  productIds: ['tip'],
  purchaseToken: 'purchase',
  state: PLAY_PURCHASE_STATE.PURCHASED,
  acknowledged: false,
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(isPlayStoreBuild).mockReturnValue(true);
  NativeModules.VegaPlayBilling = billing;
});

it('keeps billing unavailable on standalone and when the bridge is missing', async () => {
  jest.mocked(isPlayStoreBuild).mockReturnValue(false);
  expect(playBilling.isAvailable()).toBe(false);
  await expect(playBilling.getProduct('tip')).rejects.toThrow('unavailable');
  expect(billing.getProduct).not.toHaveBeenCalled();
  jest.mocked(isPlayStoreBuild).mockReturnValue(true);
  NativeModules.VegaPlayBilling = null;
  expect(playBilling.isAvailable()).toBe(false);
});

it('passes the selected offer to checkout and leaves completion to the caller', async () => {
  const listener = jest.fn();
  playBilling.subscribe(listener);
  expect(DeviceEventEmitter.addListener).toHaveBeenCalledWith(
    'VegaPlayBillingPurchaseUpdated', listener,
  );
  billing.getProduct.mockResolvedValue({offers: [{token: 'offer', price: '$1'}]});
  const product = await playBilling.getProduct('tip');
  await playBilling.launchPurchase('tip', product.offers[0].token);
  expect(billing.launchPurchase).toHaveBeenCalledWith('tip', 'offer');
  billing.getPurchases.mockResolvedValue([purchased]);
  expect(await playBilling.getPurchases()).toEqual([purchased]);
  expect(billing.finishPurchase).not.toHaveBeenCalled();
});

it('rejects empty identifiers before calling Android', async () => {
  await expect(playBilling.getProduct(' ')).rejects.toThrow('product ID');
  await expect(playBilling.launchPurchase('tip', '')).rejects.toThrow('offer token');
  await expect(playBilling.finishPurchase({...purchased, purchaseToken: ''}, true))
    .rejects.toThrow('purchase token');
  expect(billing.getProduct).not.toHaveBeenCalled();
  expect(billing.launchPurchase).not.toHaveBeenCalled();
  expect(billing.finishPurchase).not.toHaveBeenCalled();
});

it('never consumes pending purchases or acknowledges purchases twice', async () => {
  await expect(playBilling.finishPurchase({
    ...purchased, state: PLAY_PURCHASE_STATE.PENDING,
  }, true)).rejects.toThrow('completed');
  await playBilling.finishPurchase({...purchased, acknowledged: true}, false);
  expect(billing.finishPurchase).not.toHaveBeenCalled();
  await playBilling.finishPurchase(purchased, false);
  await playBilling.finishPurchase({...purchased, acknowledged: true}, true);
  expect(billing.finishPurchase.mock.calls).toEqual([
    ['purchase', false],
    ['purchase', true],
  ]);
});
