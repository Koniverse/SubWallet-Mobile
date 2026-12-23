/**
 * Bittensor types the web runner (extension subwallet-dev, EXT-1 … EXT-29) already speaks but npm
 * `@subwallet/extension-base` 1.3.91-2 does not declare yet. They mirror the extension source; drop this file once a
 * published extension-base carries them.
 */

/** A Bittensor pool's APR as a fraction a year (0.34 is 34%): a subnet's from its last epoch, root's (netuid 0) from 30 days */
export interface SubnetAprResult {
  /** Each hotkey with a figure; a hotkey left out earned nothing there: 0% */
  byHotkey: Record<string, number>;
  /** The best APR among hotkeys holding ≥ 1% of the stake; 0 when none earned */
  upTo: number;
}

export interface RequestSubnetApr {
  slug: string;
  netuid: number;
}

export interface RequestBittensorSwapMax {
  address: string;
  fromTokenSlug: string;
}

/** What a Bittensor swap from a token can spend now, in the token's smallest unit */
export interface BittensorSwapMax {
  usable: string;
}

export interface RequestBittensorSwapEstimate {
  fromTokenSlug: string;
  toTokenSlug: string;
  /** In the from token's smallest unit */
  fromAmount: string;
}

/** What a Bittensor swap returns now by the chain's simulation, in the to token's smallest unit */
export interface BittensorSwapEstimate {
  toAmount: string;
}

/** An alpha transfer about to be sent, to ask how much conviction-locked alpha it carries */
export interface RequestAlphaLockedToMove {
  from: string;
  to: string;
  tokenSlug: string;
  /** In alpha rao */
  value: string;
  netuid: number;
  toValidator: string;
}

export interface ResponseAlphaLockedToMove {
  /** In alpha rao; 0 when nothing locked moves, or the transfer would be refused anyway */
  lockedToMove: string;
}

/** What is left to claim after the next claim, when a claim settles one validator at a time (Bittensor root) */
export interface EarningRewardPartialClaim {
  remainingValidators: number;
  remainingReward: string;
}

declare module '@subwallet/extension-base/background/KoniTypes' {
  interface KoniRequestSignatures {
    'pri(yield.getSubnetApr)': [RequestSubnetApr, SubnetAprResult | null];
    'pri(transfer.getAlphaLockedToMove)': [RequestAlphaLockedToMove, ResponseAlphaLockedToMove];
    'pri(swapService.getBittensorSwapMax)': [RequestBittensorSwapMax, BittensorSwapMax];
    'pri(swapService.getBittensorSwapEstimate)': [RequestBittensorSwapEstimate, BittensorSwapEstimate];
  }
}

declare module '@subwallet/extension-base/types/yield/info/chain/info' {
  interface BaseYieldPoolStatistic {
    /** Bittensor: the pool's headline APR, in percent */
    upToApr?: number;
  }
}

declare module '@subwallet/extension-base/types/yield/info/account/reward' {
  interface EarningRewardItem {
    /** Set when one claim cannot settle every validator: `unclaimedReward` is then what the next claim pays */
    partialClaim?: EarningRewardPartialClaim;
  }
}

declare module '@subwallet/extension-base/types/yield/actions/others' {
  interface SubnetYieldLeaveParams {
    /** TAO the unstake is expected to return, in rao: the confirmation warns when the network fee is not less */
    expectedTao?: string;
    /** All of the position (Max): what accrues before the block goes too */
    unstakeAll?: boolean;
  }
}

declare module '@subwallet/extension-base/services/earning-service/handlers/native-staking/dtao' {
  interface EarningImpactResult {
    /** What the trade returns after its fee and price impact, in the output's smallest unit */
    expectedOut?: string;
  }
}
