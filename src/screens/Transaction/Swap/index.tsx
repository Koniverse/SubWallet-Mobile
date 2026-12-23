import React, { useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { mmkvStore } from 'utils/storage';
import { SwapTermOfServiceModal } from 'components/Modal/TermModal/parts/SwapTermOfServiceModal';
import { TransactionFormValues, useTransaction } from 'hooks/screen/Transaction/useTransaction';
import { SwapFromField } from 'components/Swap/SwapFromField';
import { useSelector } from 'react-redux';
import { RootState } from 'stores/index';
import { TokenSelectorItemType } from 'components/Modal/common/TokenSelector';
import { _ChainAsset, _ChainStatus } from '@subwallet/chain-list/types';
import { isEthereumAddress } from '@polkadot/util-crypto';
import { _BALANCE_CHAIN_GROUP } from '@subwallet/extension-base/services/chain-service/constants';
import {
  _getAssetDecimals,
  _getAssetOriginChain,
  _getAssetSymbol,
  _getChainName,
  _getMultiChainAsset,
  _getOriginChainOfAsset,
  _isAssetFungibleToken,
  _isChainEvmCompatible,
  _isChainInfoCompatibleWithAccountInfo,
  _isNativeTokenBySlug,
  _parseAssetRefKey,
} from '@subwallet/extension-base/services/chain-service/utils';
import { AppState, Keyboard, ScrollView, StyleSheet, View } from 'react-native';
import useAlertModal from 'hooks/modal/useAlertModal';
import { TransactionLayout } from 'screens/Transaction/parts/TransactionLayout';
import { SwapToField } from 'components/Swap/SwapToField';
import BigN from 'bignumber.js';
import { AccountSelectField } from 'components/Field/AccountSelect';
import { AccountSelector } from 'components/Modal/common/AccountSelector';
import { ModalRef } from 'types/modalRef';
import { isAccountAll } from 'utils/accountAll';
import { useSubWalletTheme } from 'hooks/useSubWalletTheme';
import { AddressInputRef, InputAddress } from 'components/Input/InputAddress';
import i18n from 'utils/i18n/i18n';
import { Button, Icon, PageIcon } from 'components/design-system-ui';
import { ArrowsDownUpIcon, BookIcon, WarningIcon } from 'phosphor-react-native';
import { SlippageModal } from 'components/Modal/Swap/SlippageModal';
import { BN_TEN, BN_ZERO } from 'utils/chainBalances';
import { ChooseFeeTokenModal } from 'components/Modal/Swap/ChooseFeeTokenModal';
import { SwapQuotesSelectorModal } from 'components/Modal/Swap/SwapQuotesSelectorModal';
import {
  SIMPLE_SWAP_SLIPPAGE,
  SlippageType,
  SwapFeeType,
  SwapProviderId,
  SwapQuote,
  SwapRequestResult,
  SwapRequestV2,
} from '@subwallet/extension-base/types/swap';
import { CommonOptimalSwapPath } from '@subwallet/extension-base/types/service-base';
import { isSameAddress } from '@subwallet/extension-base/utils';
import { useWatch } from 'react-hook-form';
import { ValidateResult } from 'react-hook-form/dist/types/validator';
import { findAccountByAddress } from 'utils/index';
import { handleSwapStep, validateSwapProcess } from 'messaging/swap';
import { CommonActionType, commonProcessReducer, DEFAULT_COMMON_PROCESS } from 'reducers/transaction-process';
import { FormItem } from 'components/common/FormItem';
import useGetAccountByAddress from 'hooks/screen/useGetAccountByAddress';
import { useToast } from 'react-native-toast-notifications';
import { SWTransactionResponse } from '@subwallet/extension-base/services/transaction-service/types';
import useChainChecker from 'hooks/chain/useChainChecker';
import { getSwapAlternativeAsset } from '@subwallet/extension-base/services/swap-service/utils';
import { FreeBalance } from 'screens/Transaction/parts/FreeBalance';
import { TransactionDone } from 'screens/Transaction/TransactionDone';
import AlertBox from 'components/design-system-ui/alert-box/simple';
import UserInactivity from 'react-native-user-inactivity';
import { SwapIdleWarningModal } from 'components/Modal/Swap/SwapIdleWarningModal';
import { SendFundProps } from 'routes/transaction/transactionAction';
import { SwapError } from '@subwallet/extension-base/background/errors/SwapError';
import useHandleSubmitMultiTransaction from 'hooks/transaction/useHandleSubmitMultiTransaction';
import usePreCheckAction from 'hooks/account/usePreCheckAction';
import { ExtrinsicType, NotificationType } from '@subwallet/extension-base/background/KoniTypes';
import { AccountAddressItemType } from 'types/account';
import { AccountChainType, AccountProxy, AccountProxyType, BalanceType, ProcessType } from '@subwallet/extension-base/types';
import { validateRecipientAddress } from 'utils/core/logic-validation/recipientAddress';
import { ActionType } from '@subwallet/extension-base/core/types';
import { CHAINFLIP_SLIPPAGE } from 'types/swap';
import { getBittensorSwapEstimate, getBittensorSwapMax, handleSwapRequestV2, submitProcess } from 'messaging/index';
import { BittensorSwapMax } from 'types/bittensor';
import { formatBalance } from 'utils/number';
import useOneSignProcess from 'hooks/account/useOneSignProcess';
import { getId } from '@subwallet/extension-base/utils/getId';
import { SortableTokenItem, sortTokensByBalanceInSelector } from 'utils/sort/token';
import { _ChainState } from '@subwallet/extension-base/services/chain-service/types';
import { TokenBalanceItemType } from 'types/balance';
import { useGetAccountTokenBalance, useGetBalance } from 'hooks/balance';
import { RootNavigationProps } from 'routes/index';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { FontSemiBold } from 'styles/sharedStyles';
import { QuoteInfoArea } from './QuoteInfoArea';
import { DetectedGenOptimalProcessErrMsg } from '@subwallet/extension-base/services/swap-service/utils';
import { ThemeTypes } from 'styles/themes';
import { AppModalContext } from 'providers/AppModalContext';
import { KyberSwapQuoteMetadata } from '@subwallet/extension-base/services/swap-service/handler/kyber-handler';
import { delayActionAfterDismissKeyboard } from 'utils/common/keyboard';
import useCoreCreateReformatAddress from 'hooks/common/useCoreCreateReformatAddress';
import useCreateGetChainAndExcludedTokenByAccountProxy, {
  ChainAndExcludedTokenInfo,
} from 'hooks/chain/useCreateGetChainAndExcludedTokenByAccountProxy';
import { LoadingScreen } from 'screens/LoadingScreen';
import { EmptySwapPairs } from 'screens/Transaction/Swap/EmptySwapPairs';
import subwalletApiSdk from '@subwallet-monorepos/subwallet-services-sdk';
import { getAssetDisplayName } from 'utils/chainAndAsset';
import { getAssetPriceId } from 'utils/bittensor';

interface SwapFormValues extends TransactionFormValues {
  fromAmount: string;
  fromTokenSlug: string;
  toTokenSlug: string;
  recipient?: string;
}

type ComponentProps = {
  pairMap: Record<string, string[]>;
  targetAccountProxy: AccountProxy;
  defaultSlug?: string;
  allowedChainAndExcludedTokenForTargetAccountProxy: ChainAndExcludedTokenInfo;
  swappableSlugsSet: Set<string>;
};

function getTokenSelectorItem(
  assetItem: _ChainAsset[],
  tokenBalanceMap: Record<string, TokenBalanceItemType | undefined>,
  chainState: Record<string, _ChainState>,
): SortableTokenSelectorItemType[] {
  const result: SortableTokenSelectorItemType[] = [];

  assetItem.forEach(asset => {
    const slug = asset.slug;
    const originChain = asset.originChain;

    const balanceInfo = (() => {
      if (!chainState[originChain]?.active) {
        return undefined;
      }

      const tokenBalanceInfo = tokenBalanceMap[slug];

      if (!tokenBalanceInfo) {
        return undefined;
      }

      return {
        isReady: tokenBalanceInfo.isReady,
        isNotSupport: tokenBalanceInfo.isNotSupport,
        free: tokenBalanceInfo.free,
        locked: tokenBalanceInfo.locked,
        total: tokenBalanceInfo.total,
        currency: tokenBalanceInfo.currency,
        isTestnet: tokenBalanceInfo.isTestnet,
      };
    })();

    result.push({
      originChain,
      slug,
      symbol: asset.symbol,
      displayName: getAssetDisplayName(asset, asset.symbol),
      name: asset.name,
      balanceInfo,
      showBalance: true,
      total: balanceInfo?.isReady && !balanceInfo?.isNotSupport ? balanceInfo?.free : undefined,
    });
  });

  return result;
}

export interface FeeItem {
  value: BigN;
  type: SwapFeeType;
  label: string;
  prefix?: string;
  suffix?: string;
}

type SortableTokenSelectorItemType = TokenSelectorItemType & SortableTokenItem;

const HIDDEN_SWAP_ACCOUNT_PROXY_TYPES = [AccountProxyType.MULTISIG];

const Component = ({
  allowedChainAndExcludedTokenForTargetAccountProxy,
  defaultSlug,
  pairMap,
  swappableSlugsSet,
  targetAccountProxy,
}: ComponentProps) => {
  const { show, hideAll } = useToast();
  const theme = useSubWalletTheme().swThemes;
  const { confirmModal } = useContext(AppModalContext);
  const styles = createStyles(theme);
  const { assetRegistry: assetRegistryMap } = useSelector((state: RootState) => state.assetRegistry);
  const priorityTokens = useSelector((state: RootState) => state.chainStore.priorityTokens);
  const { chainInfoMap, chainStateMap, ledgerGenericAllowNetworks } = useSelector(
    (state: RootState) => state.chainStore,
  );
  const { accountProxies, accounts, isAllAccount } = useSelector((state: RootState) => state.accountState);
  const hasInternalConfirmations = useSelector((state: RootState) => state.requestState.hasInternalConfirmations);
  const { priceMap } = useSelector((state: RootState) => state.price);
  const swapPairs = useSelector((state: RootState) => state.swap.swapPairs);
  const confirmTerm = mmkvStore.getBoolean('confirm-swap-term');
  const [termModalVisible, setTermModalVisible] = useState<boolean>(false);
  const [isTransactionDone, setTransactionDone] = useState(false);
  const [appState, setAppState] = useState(AppState.currentState);
  const [swapFromFieldRenderKey, setSwapFromFieldRenderKey] = useState<string>('SwapFromField');

  const {
    title,
    form: {
      control,
      setValue,
      trigger,
      handleSubmit,
      formState: { errors },
    },
    onChangeFromValue: setFrom,
    onChangeChainValue: setChain,
    onTransactionDone: onDone,
    transactionDoneInfo,
  } = useTransaction<SwapFormValues>('swap', {
    mode: 'onSubmit',
    reValidateMode: 'onBlur',
  });
  let addressInputRef = useRef<AddressInputRef>(null);
  const isAddressInputReady = !!addressInputRef.current?.ready;
  const fromValue = useWatch<SwapFormValues>({ name: 'from', control });
  const fromAmountValue = useWatch<SwapFormValues>({ name: 'fromAmount', control });
  const fromTokenSlugValue = useWatch<SwapFormValues>({ name: 'fromTokenSlug', control });
  const toTokenSlugValue = useWatch<SwapFormValues>({ name: 'toTokenSlug', control });
  const chainValue = useWatch<SwapFormValues>({ name: 'chain', control });
  const recipientValue = useWatch<SwapFormValues>({ name: 'recipient', control });
  const { checkChainConnected, turnOnChain } = useChainChecker(false);
  const { closeAlert, openAlert } = useAlertModal();
  const accountInfo = useGetAccountByAddress(fromValue);
  const [processState, dispatchProcessState] = useReducer(commonProcessReducer, DEFAULT_COMMON_PROCESS);
  const { onError, onSuccess } = useHandleSubmitMultiTransaction(
    onDone,
    setTransactionDone,
    dispatchProcessState,
    undefined,
    ProcessType.SWAP,
  );
  const preCheckMessage = useMemo(() => {
    if (!fromTokenSlugValue) {
      return undefined;
    }

    const chainAsset = assetRegistryMap[fromTokenSlugValue];
    const chainSlug = _getAssetOriginChain(chainAsset);
    const chainName = _getChainName(chainInfoMap[chainSlug]);

    return `${_getAssetSymbol(
      chainAsset,
    )} on ${chainName} is not supported for swapping. Select another token and try again`;
  }, [assetRegistryMap, chainInfoMap, fromTokenSlugValue]);
  const onPreCheck = usePreCheckAction(fromValue, undefined, preCheckMessage, chainValue);
  const oneSign = useOneSignProcess(fromValue);
  const getReformatAddress = useCoreCreateReformatAddress();
  const accountSelectorRef = useRef<ModalRef | null>(null);
  const [showQuoteArea, setShowQuoteArea] = useState<boolean>(false);
  const [quoteOptions, setQuoteOptions] = useState<SwapQuote[]>([]);
  const [currentQuote, setCurrentQuote] = useState<SwapQuote | undefined>(undefined);
  const [quoteAliveUntil, setQuoteAliveUntil] = useState<number | undefined>(undefined);
  const [currentQuoteRequest, setCurrentQuoteRequest] = useState<SwapRequestV2 | undefined>(undefined);
  const [isFormInvalid, setIsFormInvalid] = useState<boolean>(false);
  const [currentOptimalSwapPath, setOptimalSwapPath] = useState<CommonOptimalSwapPath | undefined>(undefined);
  const [slippageModalVisible, setSlippageModalVisible] = useState<boolean>(false);
  const [chooseFeeModalVisible, setChooseFeeModalVisible] = useState<boolean>(false);
  const [warningIdleModalVisible, setWarningIdleModalVisible] = useState<boolean>(false);
  const [isUserActive, setIsUserActive] = useState(true);
  const [swapQuoteSelectorModalVisible, setSwapQuoteSelectorModalVisible] = useState<boolean>(false);
  const [currentSlippage, setCurrentSlippage] = useState<any>({
    slippage: new BigN(0.01),
    isCustomType: true,
  });
  const [preferredProvider, setPreferredProvider] = useState<SwapProviderId | undefined>(undefined);
  const [handleRequestLoading, setHandleRequestLoading] = useState(true);
  const [swapError, setSwapError] = useState<SwapError | undefined>(undefined);
  const [feeOptions, setFeeOptions] = useState<string[] | undefined>([]);
  const [currentFeeOption, setCurrentFeeOption] = useState<string | undefined>(undefined);
  const isFocused = useIsFocused();
  const [requestUserInteractToContinue, setRequestUserInteractToContinue] = useState<boolean>(false);
  const continueRefreshQuoteRef = useRef<boolean>(false);
  const scrollRef = useRef<ScrollView>(null);
  const [submitLoading, setSubmitLoading] = useState(false);
  const [isScrollEnd, setIsScrollEnd] = useState<boolean>(false);
  const [isRecipientFieldManuallyVisible, setIsRecipientFieldManuallyVisible] = useState<boolean>(false);

  const fromAssetInfo = useMemo(() => assetRegistryMap[fromTokenSlugValue], [assetRegistryMap, fromTokenSlugValue]);
  const toAssetInfo = useMemo(() => assetRegistryMap[toTokenSlugValue], [assetRegistryMap, toTokenSlugValue]);
  const isBittensorStakedSwap = useMemo(
    () =>
      _BALANCE_CHAIN_GROUP.bittensor.includes(fromAssetInfo?.originChain) &&
      _BALANCE_CHAIN_GROUP.bittensor.includes(toAssetInfo?.originChain),
    [fromAssetInfo?.originChain, toAssetInfo?.originChain],
  );
  const balanceType = useMemo(
    () => (isBittensorStakedSwap && _isNativeTokenBySlug(fromAssetInfo?.slug) ? BalanceType.STAKING : undefined),
    [fromAssetInfo?.slug, isBittensorStakedSwap],
  );
  const availableBalanceHookResult = useGetBalance(
    chainValue,
    fromValue,
    fromTokenSlugValue,
    true,
    ExtrinsicType.SWAP,
    balanceType,
  );

  const currentFromTokenAvailableBalance = useMemo(() => {
    if (!fromTokenSlugValue || availableBalanceHookResult.isLoading || !availableBalanceHookResult.nativeTokenSlug) {
      return undefined;
    }

    if (availableBalanceHookResult.nativeTokenSlug !== fromTokenSlugValue) {
      return availableBalanceHookResult.tokenBalance;
    }

    return availableBalanceHookResult.nativeTokenBalance;
  }, [
    availableBalanceHookResult.isLoading,
    availableBalanceHookResult.nativeTokenBalance,
    availableBalanceHookResult.nativeTokenSlug,
    availableBalanceHookResult.tokenBalance,
    fromTokenSlugValue,
  ]);

  // A Bittensor swap spends stake, and only the part on validators that can carry a leg:
  // Max and 50% use what the background will accept, not the whole stake
  const [bittensorSwapMax, setBittensorSwapMax] = useState<BittensorSwapMax | undefined>(undefined);

  useEffect(() => {
    if (!isBittensorStakedSwap || !fromValue || !fromTokenSlugValue) {
      setBittensorSwapMax(undefined);

      return;
    }

    let cancel = false;

    getBittensorSwapMax({ address: fromValue, fromTokenSlug: fromTokenSlugValue })
      .then(result => {
        !cancel && setBittensorSwapMax(result);
      })
      .catch(() => {
        !cancel && setBittensorSwapMax(undefined);
      });

    return () => {
      cancel = true;
    };
    // Re-read when the stake behind the balance changes
  }, [currentFromTokenAvailableBalance?.value, fromTokenSlugValue, fromValue, isBittensorStakedSwap]);

  const swapMaxValue = useMemo(() => {
    if (isBittensorStakedSwap && bittensorSwapMax) {
      return bittensorSwapMax.usable;
    }

    return currentFromTokenAvailableBalance?.value;
  }, [bittensorSwapMax, currentFromTokenAvailableBalance?.value, isBittensorStakedSwap]);

  const accountAddressItems = useMemo(() => {
    const chainInfo = chainValue ? chainInfoMap[chainValue] : undefined;

    if (!chainInfo) {
      return [];
    }

    const result: AccountAddressItemType[] = [];

    accountProxies.forEach(ap => {
      if (!(isAccountAll(targetAccountProxy.id) || ap.id === targetAccountProxy.id)) {
        return;
      }

      if ([AccountProxyType.READ_ONLY, AccountProxyType.LEDGER].includes(ap.accountType)) {
        return;
      }

      ap.accounts.forEach(a => {
        const address = getReformatAddress(a, chainInfo);

        if (address) {
          result.push({
            accountName: ap.name,
            accountProxyId: ap.id,
            accountProxyType: ap.accountType,
            accountType: a.type,
            address,
          });
        }
      });
    });

    return result;
  }, [accountProxies, chainInfoMap, chainValue, targetAccountProxy, getReformatAddress]);

  const assetItems = useMemo<_ChainAsset[]>(() => {
    const result: _ChainAsset[] = [];

    Object.values(assetRegistryMap).forEach(chainAsset => {
      if (!_isAssetFungibleToken(chainAsset)) {
        return;
      }

      const chainSlug = chainAsset.originChain;

      if (chainInfoMap[chainSlug]?.chainStatus === _ChainStatus.ACTIVE) {
        result.push(chainAsset);
      }
    });

    return result;
  }, [assetRegistryMap, chainInfoMap]);

  const getAccountTokenBalance = useGetAccountTokenBalance();

  const targetAccountProxyIdForGetBalance = useMemo(() => {
    if (!isAccountAll(targetAccountProxy.id) || !fromValue) {
      return targetAccountProxy.id;
    }

    const accountProxyByFromValue = accountAddressItems.find(a => a.address === fromValue);

    return accountProxyByFromValue?.accountProxyId || targetAccountProxy.id;
  }, [accountAddressItems, fromValue, targetAccountProxy]);

  const tokenSelectorItems = useMemo<TokenSelectorItemType[]>(() => {
    const result = getTokenSelectorItem(
      assetItems,
      getAccountTokenBalance(assetItems, targetAccountProxyIdForGetBalance),
      chainStateMap,
    );

    sortTokensByBalanceInSelector(result, priorityTokens);

    return result;
  }, [assetItems, chainStateMap, getAccountTokenBalance, priorityTokens, targetAccountProxyIdForGetBalance]);

  const isTokenCompatibleWithTargetAccountProxy = useCallback(
    (tokenSlug: string): boolean => {
      if (!tokenSlug) {
        return false;
      }

      const chainSlug = _getOriginChainOfAsset(tokenSlug);

      const { allowedChains, excludedTokens } = allowedChainAndExcludedTokenForTargetAccountProxy;

      return allowedChains.includes(chainSlug) && !excludedTokens.includes(tokenSlug);
    },
    [allowedChainAndExcludedTokenForTargetAccountProxy],
  );

  const fromTokenItems = useMemo<TokenSelectorItemType[]>(() => {
    return tokenSelectorItems.filter(item => {
      const slug = item.slug;
      const assetInfo = assetRegistryMap[slug];

      if (!swappableSlugsSet.has(slug) || !assetInfo || !isTokenCompatibleWithTargetAccountProxy(slug)) {
        return false;
      }
      // todo: improve by checking once and returning the list
      if (!defaultSlug) {
        return true;
      }

      return defaultSlug === slug || _getMultiChainAsset(assetInfo) === defaultSlug;
    });
  }, [assetRegistryMap, defaultSlug, isTokenCompatibleWithTargetAccountProxy, swappableSlugsSet, tokenSelectorItems]);

  const toTokenItems = useMemo(() => {
    const destinationSlugs = pairMap[fromTokenSlugValue] || [];

    if (destinationSlugs.length === 0) {
      return [];
    }

    const destinationSlugSet = new Set(destinationSlugs);

    return tokenSelectorItems.filter(item => destinationSlugSet.has(item.slug));
  }, [fromTokenSlugValue, tokenSelectorItems, pairMap]);

  const destChainValue = _getAssetOriginChain(toAssetInfo);

  const isSwitchable = useMemo(() => {
    if (!toTokenSlugValue) {
      return false;
    }

    return isTokenCompatibleWithTargetAccountProxy(toTokenSlugValue);
  }, [isTokenCompatibleWithTargetAccountProxy, toTokenSlugValue]);

  // Unable to use useEffect due to infinity loop caused by conflict setCurrentSlippage and currentQuote
  const slippage = useMemo(() => {
    const providerId = currentQuote?.provider?.id;
    const slippageMap = {
      [SwapProviderId.CHAIN_FLIP_MAINNET]: CHAINFLIP_SLIPPAGE,
      [SwapProviderId.CHAIN_FLIP_TESTNET]: CHAINFLIP_SLIPPAGE,
      [SwapProviderId.SIMPLE_SWAP]: SIMPLE_SWAP_SLIPPAGE,
    };

    return providerId && providerId in slippageMap
      ? slippageMap[providerId as keyof typeof slippageMap]
      : currentSlippage.slippage.toNumber();
  }, [currentQuote?.provider?.id, currentSlippage.slippage]);

  const isNotShowAccountSelector = !isAllAccount && accountAddressItems.length < 2;

  const isRecipientFieldAllowed = useMemo(() => {
    if (!fromValue || !destChainValue || !chainInfoMap[destChainValue]) {
      return false;
    }

    // todo: convert this find logic to util
    const fromAccountJson = accounts.find(account => isSameAddress(account.address, fromValue));

    if (!fromAccountJson) {
      return false;
    }

    return !_isChainInfoCompatibleWithAccountInfo(chainInfoMap[destChainValue], fromAccountJson);
  }, [accounts, chainInfoMap, destChainValue, fromValue]);

  const toChainValue = useMemo(() => _getAssetOriginChain(toAssetInfo), [toAssetInfo]);

  const recipientAddressRules = useMemo(
    () => ({
      validate: (_recipientAddress: string, { from, chain, toTokenSlug }: SwapFormValues): Promise<ValidateResult> => {
        if (!isRecipientFieldAllowed) {
          return Promise.resolve(undefined);
        }

        const destChain = assetRegistryMap[toTokenSlug].originChain;
        const destChainInfo = chainInfoMap[destChain];
        const account = findAccountByAddress(accounts, _recipientAddress);

        return validateRecipientAddress({
          srcChain: chain,
          destChainInfo,
          assetInfo: toAssetInfo,
          fromAddress: from,
          toAddress: _recipientAddress,
          account,
          actionType: ActionType.SWAP,
          autoFormatValue: false,
          allowLedgerGenerics: ledgerGenericAllowNetworks,
        });
      },
    }),
    [accounts, assetRegistryMap, chainInfoMap, isRecipientFieldAllowed, ledgerGenericAllowNetworks, toAssetInfo],
  );

  const estimatedFeeValue = useMemo(() => {
    let totalBalance = BN_ZERO;

    currentQuote?.feeInfo.feeComponent.forEach(feeItem => {
      const asset = assetRegistryMap[feeItem.tokenSlug];

      if (asset) {
        const { decimals } = asset;
        const price = priceMap[getAssetPriceId(asset)] || 0;

        totalBalance = totalBalance.plus(new BigN(feeItem.amount).div(BN_TEN.pow(decimals || 0)).multipliedBy(price));
      }
    });

    return totalBalance;
  }, [assetRegistryMap, currentQuote?.feeInfo.feeComponent, priceMap]);

  const canShowAvailableBalance = useMemo(() => {
    if (fromValue && chainValue && chainInfoMap[chainValue]) {
      return isEthereumAddress(fromValue) === _isChainEvmCompatible(chainInfoMap[chainValue]);
    }

    return false;
  }, [fromValue, chainValue, chainInfoMap]);

  const currentPair = useMemo(() => {
    if (fromTokenSlugValue && toTokenSlugValue) {
      const pairSlug = _parseAssetRefKey(fromTokenSlugValue, toTokenSlugValue);

      return swapPairs.find(item => item.slug === pairSlug);
    }

    return undefined;
  }, [fromTokenSlugValue, swapPairs, toTokenSlugValue]);

  const altChain = useMemo(() => {
    if (currentPair) {
      const alternativeAssetSlug = getSwapAlternativeAsset(currentPair);

      if (alternativeAssetSlug) {
        return _getOriginChainOfAsset(alternativeAssetSlug);
      }
    }

    return undefined;
  }, [currentPair]);

  const isNotConnectedAltChain = useMemo(() => {
    if (altChain && !checkChainConnected(altChain)) {
      return true;
    }

    return false;
  }, [altChain, checkChainConnected]);

  const onSelectFromToken = useCallback(
    (tokenSlug: string) => {
      setValue('fromTokenSlug', tokenSlug);
    },
    [setValue],
  );

  const onIdle = useCallback(() => {
    // This screen stays mounted under whatever gets pushed on top of it and the warning
    // renders in a portal, so an unguarded idle timer pops it over unrelated screens.
    if (!isFocused) {
      return;
    }

    !hasInternalConfirmations && !!confirmTerm && showQuoteArea && setRequestUserInteractToContinue(true);
  }, [confirmTerm, hasInternalConfirmations, isFocused, showQuoteArea]);

  const onSelectToToken = useCallback(
    (tokenSlug: string) => {
      setValue('toTokenSlug', tokenSlug);
    },
    [setValue],
  );

  const onConfirmStillThere = useCallback(() => {
    setWarningIdleModalVisible(false);
    setHandleRequestLoading(true);
    setRequestUserInteractToContinue(false);
    setIsUserActive(true);
    continueRefreshQuoteRef.current = true;
  }, []);

  const onSelectSlippage = useCallback((_slippage: SlippageType) => {
    setCurrentSlippage(_slippage);
  }, []);

  const onSelectFeeOption = useCallback((slug: string) => {
    setCurrentFeeOption(slug);
    setChooseFeeModalVisible(false);
  }, []);

  const notifyTooLowAmount = useCallback(() => {
    show('Amount too low. Increase your amount and try again', { type: 'danger' });
  }, [show]);

  const notifyTooHighAmount = useCallback(() => {
    show('Amount too high. Lower your amount and try again', { type: 'danger' });
  }, [show]);

  const notifyNotEnoughBitcoin = useCallback(() => {
    show('Insufficient available balance to perform the swap. Increase available balance and try again', {
      type: 'danger',
    });
  }, [show]);

  const onConfirmSelectedQuote = useCallback(async (quote: SwapQuote) => {
    setPreferredProvider(quote.provider.id);

    return Promise.resolve();
  }, []);

  const notifyNoQuote = useCallback(() => {
    hideAll();
    show('Swap pair not supported. Select another pair and try again', { type: 'danger' });
  }, [hideAll, show]);

  const updateSwapStates = useCallback((rs: SwapRequestResult) => {
    setOptimalSwapPath(rs.process);
    setQuoteOptions(rs.quote.quotes);
    setCurrentQuote(rs.quote.optimalQuote);
    setQuoteAliveUntil(rs.quote.aliveUntil);
    setFeeOptions(rs.quote.optimalQuote?.feeInfo?.feeOptions || []);
    setCurrentFeeOption(rs.quote.optimalQuote?.feeInfo?.feeOptions?.[0]);
    setSwapError(rs.quote.error);
  }, []);

  const onChangeAmount = useCallback(
    (value: string) => {
      setIsUserActive(true);
      setValue('fromAmount', value);
    },
    [setValue],
  );

  const onPressMaxAmountButton = useCallback(() => {
    if (!currentFromTokenAvailableBalance || !swapMaxValue) {
      return;
    }

    // A Bittensor swap spends stake, not the fee balance, so no headroom for the fee is needed
    const result = isBittensorStakedSwap
      ? swapMaxValue
      : new BigN(swapMaxValue).multipliedBy(92).dividedToIntegerBy(100).toFixed();
    onChangeAmount(result);
    setSwapFromFieldRenderKey(`SwapFromField-${Date.now()}`);
  }, [currentFromTokenAvailableBalance, isBittensorStakedSwap, onChangeAmount, swapMaxValue]);

  const onPressHaftAmountButton = useCallback(() => {
    if (!currentFromTokenAvailableBalance || !swapMaxValue) {
      return;
    }

    const result = new BigN(swapMaxValue).dividedToIntegerBy(2).toFixed();

    onChangeAmount(result);
    setSwapFromFieldRenderKey(`SwapFromField-${Date.now()}`);
  }, [currentFromTokenAvailableBalance, onChangeAmount, swapMaxValue]);

  const reValidateField = useCallback((name: string) => trigger(name), [trigger]);

  const onSwitchSide = useCallback(() => {
    if (fromTokenSlugValue && toTokenSlugValue) {
      setValue('fromTokenSlug', toTokenSlugValue);
      setValue('toTokenSlug', fromTokenSlugValue);
      setValue('from', '');
      setValue('recipient', undefined, { shouldDirty: false, shouldTouch: false });

      setIsFormInvalid(true);
    }
  }, [fromTokenSlugValue, setValue, toTokenSlugValue]);

  const toggleAddressInputManually = useCallback(() => {
    setIsRecipientFieldManuallyVisible(true);
  }, []);

  const isChainConnected = useMemo(() => {
    return checkChainConnected(chainValue);
  }, [chainValue, checkChainConnected]);

  const alternativeAddress = useMemo(() => {
    const selectedAccountProxy = isAccountAll(targetAccountProxy.id)
      ? accountProxies.find(accountProxy => accountProxy.id === targetAccountProxyIdForGetBalance)
      : targetAccountProxy;

    return selectedAccountProxy?.accounts.find(account => account.chainType === AccountChainType.SUBSTRATE)?.address;
  }, [accountProxies, targetAccountProxy, targetAccountProxyIdForGetBalance]);

  const onSubmit = useCallback(
    (values: SwapFormValues) => {
      const hasXcmStep = currentOptimalSwapPath?.steps.some(step => step.type === 'XCM');

      if (targetAccountProxy.accountType === AccountProxyType.MULTISIG && hasXcmStep) {
        show(i18n.multisig.swapNotSupported, { type: 'danger' });

        return;
      }

      if (chainValue && !checkChainConnected(chainValue)) {
        // Same alert the extension shows here - a native Alert.alert is the OS dialog, with no
        // page icon and none of the wallet's styling.
        openAlert({
          title: i18n.warningTitle.payAttention,
          type: NotificationType.ERROR,
          content:
            'Your selected network might have lost connection. Try updating it by either re-enabling it or changing network provider',
          okButton: {
            text: i18n.buttonTitles.iUnderStand,
            onPress: closeAlert,
          },
        });

        return;
      }

      if (isChainConnected && swapError) {
        hideAll();
        show(swapError?.message, { type: 'danger', duration: 3000 });
      }

      if (!currentQuote || !currentOptimalSwapPath) {
        notifyNoQuote();

        return;
      }

      const account = findAccountByAddress(accounts, values.from);

      if (account?.isHardware) {
        hideAll();
        show('The account you are using is Ledger account, you cannot use this feature with it', { type: 'danger' });

        return;
      }

      const transactionBlockProcess = () => {
        setSubmitLoading(true);

        const { from, recipient } = values;
        let processId = processState.processId;

        const submitData = async (step: number): Promise<boolean> => {
          const isFirstStep = step === 0;
          const isLastStep = step === processState.steps.length - 1;
          const needRollback = step === 1;

          if (isFirstStep) {
            processId = getId();
          }

          dispatchProcessState({
            type: CommonActionType.STEP_SUBMIT,
            payload: isFirstStep ? { processId } : null,
          });

          try {
            if (isFirstStep) {
              const validatePromise = validateSwapProcess({
                address: from,
                process: currentOptimalSwapPath,
                selectedQuote: currentQuote,
                recipient,
                currentStep: 0,
              });

              const _errors = await validatePromise;

              if (_errors.length) {
                onError(_errors[0]);

                return false;
              } else {
                dispatchProcessState({
                  type: CommonActionType.STEP_COMPLETE,
                  payload: true,
                });
                dispatchProcessState({
                  type: CommonActionType.STEP_SUBMIT,
                  payload: null,
                });

                return await submitData(step + 1);
              }
            } else {
              if (oneSign && currentOptimalSwapPath.steps.length > 2) {
                const submitPromise: Promise<SWTransactionResponse> = submitProcess({
                  address: from,
                  id: processId,
                  type: ProcessType.SWAP,
                  request: {
                    cacheProcessId: processId,
                    process: currentOptimalSwapPath,
                    currentStep: step,
                    quote: currentQuote,
                    address: from,
                    slippage: slippage,
                    recipient,
                  },
                });

                const rs = await submitPromise;

                onSuccess(true, needRollback)(rs);

                return true;
              } else {
                const submitPromise: Promise<SWTransactionResponse> = handleSwapStep({
                  cacheProcessId: processId,
                  process: currentOptimalSwapPath,
                  currentStep: step,
                  quote: currentQuote,
                  address: from,
                  slippage: slippage,
                  recipient,
                });

                const rs = await submitPromise;
                const success = onSuccess(isLastStep, needRollback)(rs);

                if (success) {
                  return await submitData(step + 1);
                } else {
                  return false;
                }
              }
            }
          } catch (e) {
            onError(e as Error);

            return false;
          }
        };

        setTimeout(() => {
          submitData(processState.currentStep)
            .catch(onError)
            .finally(() => {
              setSubmitLoading(false);
            });
        }, 300);
      };

      const confirmLowLiquidity = () => {
        if (currentQuote.isLowLiquidity) {
          const metadata = currentQuote.metadata as KyberSwapQuoteMetadata;
          const isHighPriceImpact = metadata?.priceImpact;

          confirmModal.setConfirmModal({
            visible: true,
            title: isHighPriceImpact ? 'High price impact!' : 'Pay attention!',
            message:
              isHighPriceImpact && metadata.priceImpact
                ? `Swapping this amount will result in a -${metadata.priceImpact}% price impact, and you will receive less than expected. Lower amount and try again, or continue at your own risk`
                : 'Low liquidity. Swap is available but not recommended as swap rate is unfavorable',
            completeBtnTitle: 'Continue',
            cancelBtnTitle: 'Cancel',
            onCompleteModal: () => {
              confirmModal.hideConfirmModal();
              transactionBlockProcess();
            },
            onCancelModal: () => {
              confirmModal.hideConfirmModal();
            },
            customIcon: <PageIcon icon={WarningIcon} color={theme.colorWarning} />,
          });
        } else {
          transactionBlockProcess();
        }
      };

      // Bittensor: the on-chain limit follows the chain, so a quote that overstates the return would go through at
      // the real price; ask first when the chain returns less than the quote allows with the slippage
      if (!isBittensorStakedSwap) {
        confirmLowLiquidity();

        return;
      }

      setSubmitLoading(true);

      getBittensorSwapEstimate({
        fromTokenSlug: currentQuote.pair.from,
        toTokenSlug: currentQuote.pair.to,
        fromAmount: currentQuote.fromAmount,
      })
        .then(({ toAmount }) => {
          // Before the alert or the submit, which sets it again
          setSubmitLoading(false);

          const minimum = new BigN(currentQuote.toAmount).multipliedBy(1 - slippage).integerValue(BigN.ROUND_DOWN);

          if (new BigN(toAmount).gte(minimum)) {
            confirmLowLiquidity();

            return;
          }

          const toDecimals = toAssetInfo?.decimals || 0;
          const toSymbol = toAssetInfo?.symbol || '';

          confirmModal.setConfirmModal({
            visible: true,
            title: i18n.warningTitle.payAttention,
            message: i18n.formatString(
              i18n.bittensor.bittensorQuoteMovedWarning,
              formatBalance(toAmount, toDecimals),
              toSymbol,
              formatBalance(minimum, toDecimals),
            ) as string,
            completeBtnTitle: i18n.buttonTitles.continue,
            cancelBtnTitle: i18n.buttonTitles.cancel,
            onCompleteModal: () => {
              // hideConfirmModal keeps a modal reopened right after it, so the low-liquidity one can follow
              confirmModal.hideConfirmModal();
              confirmLowLiquidity();
            },
            onCancelModal: () => {
              confirmModal.hideConfirmModal();
            },
            customIcon: <PageIcon icon={WarningIcon} color={theme.colorWarning} />,
          });
        })
        // Without the chain's simulation, as before
        .catch(() => {
          setSubmitLoading(false);
          confirmLowLiquidity();
        });
    },
    [
      accounts,
      chainValue,
      checkChainConnected,
      closeAlert,
      openAlert,
      confirmModal,
      currentOptimalSwapPath,
      currentQuote,
      hideAll,
      isBittensorStakedSwap,
      isChainConnected,
      notifyNoQuote,
      onError,
      onSuccess,
      oneSign,
      processState.currentStep,
      processState.processId,
      processState.steps.length,
      show,
      slippage,
      swapError,
      theme.colorWarning,
      targetAccountProxy.accountType,
      toAssetInfo?.decimals,
      toAssetInfo?.symbol,
    ],
  );

  const recipientAutoFilledInfo: string | undefined = useMemo(() => {
    if (!isRecipientFieldAllowed || targetAccountProxy.accountType !== AccountProxyType.UNIFIED) {
      return undefined;
    }

    const destChainInfo = chainInfoMap[destChainValue];

    if (!destChainInfo) {
      return undefined;
    }

    const accountJsonForRecipientAutoFilled = targetAccountProxy.accounts.find(_accountInfo => {
      if (_accountInfo.chainType === AccountChainType.BITCOIN) {
        const isSegWit = _accountInfo.type === 'bitcoin-84' || _accountInfo.type === 'bittest-84';

        return isSegWit && _isChainInfoCompatibleWithAccountInfo(destChainInfo, _accountInfo);
      }

      return _isChainInfoCompatibleWithAccountInfo(destChainInfo, _accountInfo);
    });

    if (!accountJsonForRecipientAutoFilled) {
      return undefined;
    }

    const formatedAddress = getReformatAddress(accountJsonForRecipientAutoFilled, destChainInfo);

    if (!formatedAddress) {
      return undefined;
    }

    return JSON.stringify({
      address: formatedAddress,
      name: accountJsonForRecipientAutoFilled.name,
    });
  }, [
    chainInfoMap,
    destChainValue,
    getReformatAddress,
    isRecipientFieldAllowed,
    targetAccountProxy.accountType,
    targetAccountProxy.accounts,
  ]);

  const hideRecipientField = useMemo(() => {
    return !isRecipientFieldAllowed || (!!recipientAutoFilledInfo && !isRecipientFieldManuallyVisible);
  }, [isRecipientFieldAllowed, isRecipientFieldManuallyVisible, recipientAutoFilledInfo]);

  const openSwapQuotesModal = useCallback(() => {
    Keyboard.dismiss();
    delayActionAfterDismissKeyboard(() => {
      setSwapQuoteSelectorModalVisible(true);
    });
  }, []);

  const closeSwapQuotesModal = useCallback(() => {
    setSwapQuoteSelectorModalVisible(false);
  }, []);

  const openSlippageModal = useCallback(() => {
    setSlippageModalVisible(true);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (!!currentQuote && !isScrollEnd) {
        setIsScrollEnd(true);
        scrollRef.current?.scrollToEnd();
      }
    }, 1000);

    return () => clearTimeout(timer);
  }, [currentQuote, isScrollEnd]);

  useEffect(() => {
    if (!confirmTerm) {
      setTermModalVisible(true);
    }
  }, [confirmTerm]);

  useEffect(() => {
    const chain = _getAssetOriginChain(fromAssetInfo);
    setChain(chain);
  }, [fromAssetInfo, setChain, setValue]);

  useEffect(() => {
    const unsubscribe = AppState.addEventListener('change', state => {
      setAppState(state);
    });

    return () => {
      unsubscribe.remove();
    };
  }, []);

  useEffect(() => {
    if (fromTokenSlugValue && toTokenSlugValue) {
      const addressInputCurrent = addressInputRef.current;
      if (recipientAutoFilledInfo) {
        try {
          setIsRecipientFieldManuallyVisible(false);
          const { address } = JSON.parse(recipientAutoFilledInfo) as {
            address: string;
            name: string;
          };

          // addressInputCurrent?.setInputValue?.(address);
          // addressInputCurrent?.setSelectedOption?.({
          //   address,
          //   formatedAddress: address,
          //   analyzedGroup: AnalyzedGroup.RECENT,
          //   displayName: name,
          // });

          setValue('recipient', address);
        } catch (e) {
          console.log('Parse recipientAutoFilledInfo error', e);
        }
      } else {
        addressInputCurrent?.setInputValue?.('');
        addressInputCurrent?.setSelectedOption?.(undefined);
        setValue('recipient', undefined);
      }
    }
  }, [fromTokenSlugValue, isAddressInputReady, recipientAutoFilledInfo, setValue, toTokenSlugValue]);

  useEffect(() => {
    let sync = true;
    let timeout: NodeJS.Timeout;

    if (fromValue && fromTokenSlugValue && toTokenSlugValue && fromAmountValue && appState === 'active') {
      timeout = setTimeout(() => {
        const fromFieldPromise = reValidateField('from');
        const recipientFieldPromise = reValidateField('recipient');
        const fieldsToBeValidated: Promise<boolean>[] = [fromFieldPromise];
        if (isRecipientFieldAllowed) {
          fieldsToBeValidated.push(recipientFieldPromise);
        }
        Promise.all(fieldsToBeValidated)
          .then(() => {
            if (!sync) {
              return;
            }

            setHandleRequestLoading(true);
            setCurrentQuoteRequest(undefined);
            setQuoteAliveUntil(undefined);
            setCurrentQuote(undefined);
            setSwapError(undefined);
            setIsFormInvalid(false);
            setShowQuoteArea(true);

            const currentRequest: SwapRequestV2 = {
              address: fromValue,
              alternativeAddress,
              pair: {
                slug: _parseAssetRefKey(fromTokenSlugValue, toTokenSlugValue),
                from: fromTokenSlugValue,
                to: toTokenSlugValue,
              },
              fromAmount: fromAmountValue,
              slippage: currentSlippage.slippage.toNumber(),
              recipient: recipientValue || undefined,
              preferredProvider: preferredProvider,
            };

            handleSwapRequestV2(currentRequest)
              .then(result => {
                if (sync) {
                  setCurrentQuoteRequest(currentRequest);
                  dispatchProcessState({
                    payload: {
                      steps: result.process.steps,
                      feeStructure: result.process.totalFee,
                    },
                    type: CommonActionType.STEP_CREATE,
                  });

                  updateSwapStates(result);
                  setHandleRequestLoading(false);
                }
              })
              .catch(e => {
                console.log('handleSwapRequest error', e);

                if (sync) {
                  if (
                    e.message.toLowerCase().startsWith('failed to fetch swap quote') ||
                    e.message.toLowerCase().startsWith('swap pair is not found')
                  ) {
                    notifyNoQuote();
                  }

                  if (e.message.toLowerCase().startsWith(DetectedGenOptimalProcessErrMsg.AMOUNT_TOO_LOW)) {
                    notifyTooLowAmount();
                  }

                  if (e.message.toLowerCase().startsWith(DetectedGenOptimalProcessErrMsg.AMOUNT_TOO_HIGH)) {
                    notifyTooHighAmount();
                  }

                  if (e.message.toLowerCase().includes(DetectedGenOptimalProcessErrMsg.NOT_ENOUGHT_BITCOIN)) {
                    notifyNotEnoughBitcoin();
                  }

                  setHandleRequestLoading(false);
                }
              });
          })
          .catch(() => {
            if (sync) {
              setIsFormInvalid(true);
            }
          });
      }, 300);
    } else {
      setIsFormInvalid(true);
    }

    return () => {
      sync = false;
      clearTimeout(timeout);
    };
  }, [
    appState,
    alternativeAddress,
    currentSlippage.slippage,
    fromAmountValue,
    fromTokenSlugValue,
    fromValue,
    isRecipientFieldAllowed,
    notifyNoQuote,
    notifyNotEnoughBitcoin,
    notifyTooHighAmount,
    notifyTooLowAmount,
    preferredProvider,
    reValidateField,
    recipientValue,
    toTokenSlugValue,
    updateSwapStates,
  ]);

  useEffect(() => {
    if (fromTokenItems.length) {
      if (!fromTokenSlugValue) {
        setValue('fromTokenSlug', fromTokenItems[0].slug);
      } else {
        if (!fromTokenItems.some(item => item.slug === fromTokenSlugValue)) {
          setValue('fromTokenSlug', fromTokenItems[0].slug);
        }
      }
    } else {
      if (fromTokenSlugValue) {
        setValue('fromTokenSlug', '');
        setValue('toTokenSlug', '');
        onChangeAmount('');
        setCurrentQuote(undefined);
      }
    }
  }, [fromTokenItems, fromTokenSlugValue, onChangeAmount, setValue]);

  useEffect(() => {
    if (!fromTokenSlugValue) {
      return;
    }

    if (toTokenItems.length) {
      if (!toTokenSlugValue || !toTokenItems.some(t => t.slug === toTokenSlugValue)) {
        setValue('toTokenSlug', toTokenItems[0].slug);
      }
    } else if (toTokenSlugValue) {
      setValue('toTokenSlug', '');
    }
  }, [fromTokenSlugValue, setValue, toTokenItems, toTokenSlugValue]);

  useEffect(() => {
    const updateFromValue = () => {
      if (!accountAddressItems.length) {
        return;
      }

      if (accountAddressItems.length === 1) {
        if (!fromValue || accountAddressItems[0].address !== fromValue) {
          setValue('from', accountAddressItems[0].address);
        }
      } else {
        if (fromValue && !accountAddressItems.some(i => i.address === fromValue)) {
          setValue('from', '');
        }
      }
    };

    updateFromValue();
  }, [accountAddressItems, fromValue, setValue]);

  useEffect(() => {
    let timer: string | number | NodeJS.Timeout | undefined;
    let sync = true;

    const refreshSwapRequestResult = () => {
      if (currentQuoteRequest) {
        if (sync) {
          setHandleRequestLoading(true);
        }

        handleSwapRequestV2(currentQuoteRequest)
          .then(rs => {
            if (sync) {
              updateSwapStates(rs);
              updateSwapStates(rs);
              setHandleRequestLoading(false);
            }
          })
          .catch(e => {
            // The refresh failed while the quote on screen has already expired: drop it so the
            // outdated rate is not left on screen with the Swap button enabled.
            if (sync && quoteAliveUntil && quoteAliveUntil <= Date.now()) {
              setQuoteAliveUntil(undefined);
              setQuoteOptions([]);
              setCurrentQuote(undefined);
              setHandleRequestLoading(false);
            }

            if (
              e.message.toLowerCase().startsWith('failed to fetch swap quote') ||
              e.message.toLowerCase().startsWith('swap pair is not found')
            ) {
              notifyNoQuote();
            }

            if (e.message.toLowerCase().startsWith(DetectedGenOptimalProcessErrMsg.AMOUNT_TOO_LOW)) {
              notifyTooLowAmount();
            }

            if (e.message.toLowerCase().startsWith(DetectedGenOptimalProcessErrMsg.AMOUNT_TOO_HIGH)) {
              notifyTooHighAmount();
            }

            if (e.message.toLowerCase().includes(DetectedGenOptimalProcessErrMsg.NOT_ENOUGHT_BITCOIN)) {
              notifyNotEnoughBitcoin();
            }
          })
          .finally(() => {
            if (sync) {
              setHandleRequestLoading(false);
            }
          });
      }
    };

    const updateQuoteHandler = () => {
      if (!quoteAliveUntil) {
        clearInterval(timer);

        if (continueRefreshQuoteRef.current && sync) {
          setHandleRequestLoading(false);
        }

        return;
      }

      if (quoteAliveUntil + 2000 < Date.now() && !continueRefreshQuoteRef.current) {
        clearInterval(timer);

        if (!requestUserInteractToContinue && !hasInternalConfirmations) {
          refreshSwapRequestResult();
        }
      } else {
        if (continueRefreshQuoteRef.current) {
          continueRefreshQuoteRef.current = false;

          refreshSwapRequestResult();
        }
      }
    };

    timer = setInterval(updateQuoteHandler, 1000);

    updateQuoteHandler();

    return () => {
      sync = false;
      clearInterval(timer);
    };
  }, [
    currentQuoteRequest,
    hasInternalConfirmations,
    notifyNoQuote,
    notifyNotEnoughBitcoin,
    notifyTooHighAmount,
    notifyTooLowAmount,
    quoteAliveUntil,
    requestUserInteractToContinue,
    updateSwapStates,
  ]);

  useEffect(() => {
    if (isFormInvalid) {
      setQuoteAliveUntil(undefined);
      setShowQuoteArea(false);
      setQuoteOptions([]);
      setCurrentQuote(undefined);
      setCurrentQuoteRequest(undefined);
    }
  }, [isFormInvalid]);

  useEffect(() => {
    if (requestUserInteractToContinue) {
      setChooseFeeModalVisible(false);
      setSwapQuoteSelectorModalVisible(false);
      setSlippageModalVisible(false);
      setWarningIdleModalVisible(true);
    }
  }, [requestUserInteractToContinue]);

  useEffect(() => {
    if (altChain && !checkChainConnected(altChain)) {
      turnOnChain(altChain);
    }
  }, [checkChainConnected, altChain, turnOnChain]);
  // useEffect(() => {
  //   if (hideRecipientField) {
  //     setValue('recipient', '');
  //   }
  // }, [setValue, hideRecipientField]);

  useEffect(() => {
    if (isChainConnected && swapError) {
      show(swapError?.message, {
        type: 'danger',
      });
    }
  }, [isChainConnected, show, swapError, swapError?.message]);

  return (
    <>
      {!isTransactionDone || (oneSign && currentOptimalSwapPath?.steps && currentOptimalSwapPath?.steps.length > 2) ? (
        <UserInactivity
          isActive={isUserActive}
          skipKeyboard={false}
          timeForInactivity={300000}
          onAction={active => {
            setIsUserActive(active);
            if (!active) {
              Keyboard.dismiss();
              showQuoteArea && onIdle();
            }
          }}>
          <TransactionLayout title={title} disableLeftButton={submitLoading}>
            <ScrollView
              style={styles.scrollViewContainer}
              showsVerticalScrollIndicator={false}
              ref={scrollRef}
              keyboardShouldPersistTaps={'handled'}>
              {!!currentFromTokenAvailableBalance && (
                <View style={styles.swapFromFieldBtnWrapper}>
                  <Button
                    style={{ paddingHorizontal: 0 }}
                    onPress={onPressMaxAmountButton}
                    size={'xs'}
                    type={'ghost'}
                    externalTextStyle={styles.swapFromFieldBtnText}>
                    Max
                  </Button>
                  <Button
                    style={{ paddingHorizontal: 0 }}
                    onPress={onPressHaftAmountButton}
                    size={'xs'}
                    type={'ghost'}
                    externalTextStyle={styles.swapFromFieldBtnText}>
                    50%
                  </Button>
                </View>
              )}
              <SwapFromField
                key={swapFromFieldRenderKey}
                fromAsset={fromAssetInfo}
                onChangeInput={onChangeAmount}
                assetValue={fromTokenSlugValue}
                chainValue={chainValue}
                tokenSelectorItems={fromTokenItems}
                amountValue={fromAmountValue}
                chainInfo={chainInfoMap[chainValue]}
                onSelectToken={onSelectFromToken}
              />

              <View style={styles.switchableButtonWrapper}>
                <Button
                  disabled={!isSwitchable}
                  onPress={onSwitchSide}
                  activeStyle={styles.switchableActiveBtn}
                  style={styles.switchableBtn}
                  size={'xs'}
                  icon={<Icon phosphorIcon={ArrowsDownUpIcon} size={'sm'} iconColor={theme['gray-5']} />}
                  shape={'circle'}
                />
              </View>

              <View style={{ position: 'relative' }}>
                {!!recipientAutoFilledInfo && !isRecipientFieldManuallyVisible && (
                  <View style={{ position: 'absolute', top: -2, zIndex: 10, right: 4 }}>
                    <Button
                      type={'ghost'}
                      icon={<Icon phosphorIcon={BookIcon} size={'xs'} iconColor={theme['gray-5']} />}
                      size={'xs'}
                      onPress={toggleAddressInputManually}
                    />
                  </View>
                )}

                <SwapToField
                  decimals={_getAssetDecimals(toAssetInfo)}
                  toAsset={toAssetInfo}
                  assetValue={toTokenSlugValue}
                  chainValue={toChainValue}
                  tokenSelectorItems={toTokenItems}
                  swapValue={currentQuote?.toAmount || 0}
                  chainInfo={chainInfoMap[toChainValue]}
                  onSelectToken={onSelectToToken}
                  loading={handleRequestLoading && showQuoteArea}
                />
              </View>

              {!isNotShowAccountSelector && (
                <AccountSelector
                  items={accountAddressItems}
                  // A multisig account has no SWAP action, so the extension keeps it out
                  // of this picker entirely (Swap/index.tsx:1331). Filtering happens in
                  // the selector, not in accountAddressItems, so isNotShowAccountSelector
                  // and the auto-select effect still see the full list.
                  hiddenAccountProxyTypes={HIDDEN_SWAP_ACCOUNT_PROXY_TYPES}
                  selectedValueMap={{ [fromValue]: true }}
                  accountSelectorRef={accountSelectorRef}
                  disabled={false}
                  onSelectItem={item => {
                    setFrom(item.address);
                    accountSelectorRef && accountSelectorRef.current?.onCloseModal();
                  }}
                  renderSelected={() => (
                    <AccountSelectField
                      label={'From:'}
                      horizontal
                      accountName={accountInfo?.name || ''}
                      value={fromValue}
                      showIcon
                      labelStyle={{ width: 48 }}
                      outerStyle={{ marginTop: theme.sizeSM }}
                    />
                  )}
                />
              )}

              {!hideRecipientField && (
                <FormItem
                  name={'recipient'}
                  control={control}
                  rules={recipientAddressRules}
                  render={({ field: { value, ref, onChange, onBlur } }) => (
                    <InputAddress
                      containerStyle={{ marginTop: theme.marginXS }}
                      ref={el => {
                        if (el) {
                          (addressInputRef as React.MutableRefObject<AddressInputRef>).current = el;
                          ref?.(el);
                        }
                      }}
                      label={'To:'}
                      value={value}
                      horizontal
                      showAvatar={false}
                      onChangeText={onChange}
                      onSideEffectChange={onBlur}
                      onBlur={onBlur}
                      // reValidate={() => reValidateField('recipient')}
                      placeholder={'Input your recipient account'}
                      chain={destChainValue}
                      showAddressBook
                      fitNetwork
                      saveAddress
                    />
                  )}
                />
              )}

              <View style={{ marginTop: theme.marginXS }}>
                <FreeBalance
                  address={fromValue}
                  chain={chainValue}
                  extrinsicType={ExtrinsicType.SWAP}
                  balanceType={balanceType}
                  hidden={!canShowAvailableBalance}
                  isSubscribe={true}
                  label={balanceType === BalanceType.STAKING ? 'Staked balance' : `${i18n.inputLabel.availableBalance}`}
                  tokenSlug={fromTokenSlugValue}
                  labelTooltip={
                    balanceType === BalanceType.STAKING
                      ? `Staked ${fromAssetInfo?.symbol || ''} available for swap`
                      : 'Available balance for swap'
                  }
                  showNetwork={false}
                />
              </View>

              {showQuoteArea && (
                <QuoteInfoArea
                  currentOptimalSwapPath={currentOptimalSwapPath}
                  currentQuote={currentQuote}
                  estimatedFeeValue={estimatedFeeValue}
                  fromAssetInfo={fromAssetInfo}
                  handleRequestLoading={handleRequestLoading}
                  isFormInvalid={isFormInvalid}
                  openSlippageModal={openSlippageModal}
                  openSwapQuotesModal={openSwapQuotesModal}
                  quoteAliveUntil={quoteAliveUntil}
                  quoteOptions={quoteOptions}
                  slippage={slippage}
                  swapError={swapError}
                  toAssetInfo={toAssetInfo}
                />
              )}
              {defaultSlug && !fromAssetInfo && (
                <AlertBox
                  type={'warning'}
                  title={'Pay attention!'}
                  description={`No swap pair for this token found. Switch to ${
                    isEthereumAddress(fromValue) ? 'Polkadot' : 'Ethereum'
                  } account to see available swap pairs `}
                />
              )}
            </ScrollView>
            <View style={{ margin: theme.margin }}>
              <Button
                onPress={onPreCheck(handleSubmit(onSubmit), ExtrinsicType.SWAP)}
                disabled={
                  submitLoading ||
                  handleRequestLoading ||
                  isNotConnectedAltChain ||
                  !fromTokenItems.length ||
                  !!swapError ||
                  !!errors.recipient ||
                  !currentQuote
                }
                loading={submitLoading}>
                {'Swap'}
              </Button>
            </View>

            <SwapTermOfServiceModal
              modalVisible={termModalVisible}
              setModalVisible={setTermModalVisible}
              onPressAcceptBtn={() => {
                mmkvStore.set('confirm-swap-term', true);
                setTermModalVisible(false);
              }}
            />

            <SlippageModal
              modalVisible={slippageModalVisible}
              setModalVisible={setSlippageModalVisible}
              slippageValue={currentSlippage}
              onApplySlippage={onSelectSlippage}
            />

            {swapQuoteSelectorModalVisible && (
              <SwapQuotesSelectorModal
                applyQuote={onConfirmSelectedQuote}
                disableConfirmButton={handleRequestLoading}
                modalVisible={swapQuoteSelectorModalVisible}
                setModalVisible={setSwapQuoteSelectorModalVisible}
                items={quoteOptions}
                onCancel={closeSwapQuotesModal}
                quoteAliveUntil={quoteAliveUntil}
                selectedItem={currentQuote}
              />
            )}

            <ChooseFeeTokenModal
              modalVisible={chooseFeeModalVisible}
              setModalVisible={setChooseFeeModalVisible}
              estimatedFee={estimatedFeeValue}
              items={feeOptions}
              selectedItem={currentFeeOption}
              onSelectItem={onSelectFeeOption}
            />

            <SwapIdleWarningModal
              modalVisible={warningIdleModalVisible}
              setModalVisible={setWarningIdleModalVisible}
              onPressOk={onConfirmStillThere}
            />
          </TransactionLayout>
        </UserInactivity>
      ) : (
        <TransactionDone transactionDoneInfo={transactionDoneInfo} extrinsicType={ExtrinsicType.SWAP} />
      )}
    </>
  );
};

const Swap = ({ route: { params } }: SendFundProps) => {
  const { accountProxies, currentAccountProxy } = useSelector((state: RootState) => state.accountState);
  const navigation = useNavigation<RootNavigationProps>();

  const assetRegistryMap = useSelector((state: RootState) => state.assetRegistry.assetRegistry);
  const [pairMap, setPairMap] = useState<Record<string, string[]>>({});
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<boolean>(false);
  const [isSkipDefaultSlug, setIsSkipDefaultSlug] = useState<boolean>(false);
  const getChainAndExcludedTokenByAccountProxy = useCreateGetChainAndExcludedTokenByAccountProxy();

  const targetAccountProxy = useMemo(() => {
    return accountProxies.find(ap => {
      if (!currentAccountProxy) {
        return isAccountAll(ap.id);
      }

      return ap.id === currentAccountProxy.id;
    });
  }, [accountProxies, currentAccountProxy]);

  const swappableSlugsSet: Set<string> = useMemo(
    () => new Set(Object.keys(pairMap).filter(key => pairMap[key].length !== 0)),
    [pairMap],
  );
  const finalDefaultSlug = isSkipDefaultSlug ? '' : params.slug;
  const allowedChainAndExcludedTokenForTargetAccountProxy = useMemo(() => {
    if (!targetAccountProxy) {
      return { allowedChains: [], excludedTokens: [] };
    }

    return getChainAndExcludedTokenByAccountProxy(targetAccountProxy);
  }, [getChainAndExcludedTokenByAccountProxy, targetAccountProxy]);

  const multiAssetOfAccountSwappable = useMemo(() => {
    const { allowedChains, excludedTokens } = allowedChainAndExcludedTokenForTargetAccountProxy;

    return Array.from(swappableSlugsSet).some(slug => {
      const assetInfo = assetRegistryMap[slug];
      const multiChainAsset = _getMultiChainAsset(assetInfo);
      const originChain = _getAssetOriginChain(assetInfo);

      return (
        multiChainAsset === finalDefaultSlug && allowedChains.includes(originChain) && !excludedTokens.includes(slug)
      );
    });
  }, [allowedChainAndExcludedTokenForTargetAccountProxy, assetRegistryMap, finalDefaultSlug, swappableSlugsSet]);

  const isUnsupportedDefaultSlug = useMemo(() => {
    return !!finalDefaultSlug && !swappableSlugsSet.has(finalDefaultSlug) && !multiAssetOfAccountSwappable;
  }, [finalDefaultSlug, multiAssetOfAccountSwappable, swappableSlugsSet]);

  const fetchDestinationsMap = useCallback(() => {
    setLoading(true);

    // todo: handle timeout
    subwalletApiSdk.swapApi
      .fetchDestinationsMap()
      .then(response => {
        // simple validate
        if (!response || typeof response !== 'object') {
          throw new Error('Invalid response format');
        }

        setPairMap(response);
        setFetchError(false);
        setLoading(false);
      })
      .catch((error: Error) => {
        console.error(`Error while fetching swap destinations: ${error.message}`);

        setFetchError(true);
        setLoading(false);
      });
  }, []);

  const handleReloadNotSupportDefault = useCallback(() => {
    setIsSkipDefaultSlug(true);
  }, []);

  useEffect(() => {
    if (!targetAccountProxy) {
      navigation.goBack();
    }
  }, [navigation, targetAccountProxy]);

  useEffect(() => {
    fetchDestinationsMap();
  }, [fetchDestinationsMap]);

  if (!targetAccountProxy) {
    return <></>;
  }

  if (loading) {
    return <LoadingScreen />;
  }

  if (fetchError) {
    return (
      <TransactionLayout title={'Swap'}>
        <EmptySwapPairs onPressReload={fetchDestinationsMap} />
      </TransactionLayout>
    );
  }

  if (isUnsupportedDefaultSlug) {
    return (
      <TransactionLayout title={'Swap'}>
        <EmptySwapPairs onPressReload={handleReloadNotSupportDefault} />
      </TransactionLayout>
    );
  }

  return (
    <Component
      pairMap={pairMap}
      allowedChainAndExcludedTokenForTargetAccountProxy={allowedChainAndExcludedTokenForTargetAccountProxy}
      swappableSlugsSet={swappableSlugsSet}
      targetAccountProxy={targetAccountProxy}
      defaultSlug={finalDefaultSlug}
    />
  );
};

function createStyles(theme: ThemeTypes) {
  return StyleSheet.create({
    scrollViewContainer: { flex: 1, paddingHorizontal: theme.padding, marginTop: theme.paddingXS },
    swapFromFieldBtnWrapper: {
      position: 'relative',
      flexDirection: 'row',
      zIndex: 10,
      justifyContent: 'flex-end',
      height: 0,
    },
    swapFromFieldBtnText: { fontSize: theme.fontSizeSM, lineHeight: 40, height: 40, ...FontSemiBold },
    switchableButtonWrapper: {
      justifyContent: 'center',
      alignItems: 'center',
      height: theme.sizeXS,
      position: 'relative',
      zIndex: 10000,
    },
    switchableActiveBtn: { backgroundColor: theme['gray-2'] },
    switchableBtn: { position: 'absolute', backgroundColor: theme['gray-2'] },
  });
}

export default Swap;
