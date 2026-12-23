import { _ChainAsset } from '@subwallet/chain-list/types';
import { _getAssetNetuid } from '@subwallet/extension-base/services/chain-service/utils';
import BigN from 'bignumber.js';
import { SubnetAprResult } from 'types/bittensor';

/*
 * Helpers the web runner's Bittensor work (extension subwallet-dev) relies on, which npm
 * `@subwallet/extension-base` 1.3.91-2 does not ship yet. They mirror the extension source; switch to the
 * extension-base exports once a published version has them.
 */

/** Alphas on testnet have no on-chain price feed */
const UNPRICED_ALPHA_CHAINS = ['bittensor_testnet'];

/** `InitialMinTransfer` on runtime v478, in rao: what a move within a subnet or a transfer must be worth at spot */
export const DEFAULT_MIN_TRANSFER = '100000';

/**
 * The price key of a subnet's alpha, `bittensor-alpha-<netuid>`: the runner prices every subnet (and the alpha copies
 * on Subtensor-EVM and Base) from the chain under it. Empty for TAO itself (netuid 0) and anything else.
 */
export function getAlphaPriceId(assetInfo?: _ChainAsset): string {
  if (!assetInfo || UNPRICED_ALPHA_CHAINS.includes(assetInfo.originChain)) {
    return '';
  }

  const netuid = _getAssetNetuid(assetInfo);

  return netuid > 0 ? `bittensor-alpha-${netuid}` : '';
}

/** The key to read an asset's price under: an alpha's subnet price first, else the asset's own price id */
export function getAssetPriceId(assetInfo?: _ChainAsset): string {
  return getAlphaPriceId(assetInfo) || assetInfo?.priceId || '';
}

/** A position's APR: its validators' APR weighted by the stake on each; undefined without stake */
export function getPositionApr(
  stakes: Array<{ hotkey: string; stake: BigN }>,
  apr: Pick<SubnetAprResult, 'byHotkey'>,
): number | undefined {
  const total = stakes.reduce((sum, { stake }) => sum.plus(stake), new BigN(0));

  if (total.lte(0)) {
    return undefined;
  }

  return stakes
    .reduce((sum, { hotkey, stake }) => sum.plus(stake.multipliedBy(apr.byHotkey[hotkey] ?? 0)), new BigN(0))
    .dividedBy(total)
    .toNumber();
}

/**
 * A minimum, in the smallest unit, rounded up to `digits` significant digits of the whole-token amount, so the amount
 * shown is always enough.
 */
export const roundUpMinimum = (value: BigN.Value, decimals: number, digits = 3): BigN => {
  return new BigN(value)
    .shiftedBy(-decimals)
    .precision(digits, BigN.ROUND_UP)
    .shiftedBy(decimals)
    .integerValue(BigN.ROUND_CEIL);
};
