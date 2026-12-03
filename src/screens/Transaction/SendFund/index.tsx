// Copyright 2019-2022 @polkadot/extension-koni-ui authors & contributors
// SPDX-License-Identifier: Apache-2.0

import { _AssetRef, _AssetType, _ChainInfo, _ChainStatus } from '@subwallet/chain-list/types';
import { ExtrinsicType } from '@subwallet/extension-base/background/KoniTypes';
import {
  _getAssetDecimals,
  _getAssetName,
  _getAssetOriginChain,
  _getAssetSymbol,
  _getContractAddressOfToken,
  _getEvmChainId,
  _getMultiChainAsset,
  _getOriginChainOfAsset,
  _getTokenMinAmount,
  _isChainCompatibleLedgerEvm,
  _isNativeToken,
  _isTokenTransferredByEvm,
} from '@subwallet/extension-base/services/chain-service/utils';
import { _BALANCE_CHAIN_GROUP } from '@subwallet/extension-base/services/chain-service/constants';
import { SWTransactionResponse } from '@subwallet/extension-base/services/transaction-service/types';
import {
  _reformatAddressWithChain,
  addLazy,
  isSubstrateEcdsaLedgerAssetSupported,
  removeLazy,
} from '@subwallet/extension-base/utils';
import BigN from 'bignumber.js';
import React, { useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { BN, BN_ZERO } from '@polkadot/util';
import { isAddress } from '@polkadot/util-crypto';
import { SendFundProps } from 'routes/transaction/transactionAction';
import { useSelector } from 'react-redux';
import { RootState } from 'stores/index';
import {
  approveSpending,
  cancelSubscription,
  getAlphaLockedToMove,
  getOptimalTransferProcess,
  getTokensCanPayFee,
  isTonBounceableAddress,
  makeCrossChainTransfer,
  makeTransfer,
  saveRecentAccount,
  subscribeMaxTransfer,
} from 'messaging/index';
import { findAccountByAddress, getSignModeByAccountProxy } from 'utils/index';
import { formatBalance } from 'utils/number';
import { TokenItemType, TokenSelector, TokenSelectorItemType } from 'components/Modal/common/TokenSelector';
import { isAccountAll } from 'utils/accountAll';
import { ChainInfo, ChainItemType } from 'types/index';
import { useSubWalletTheme } from 'hooks/useSubWalletTheme';
import { useToast } from 'react-native-toast-notifications';
import usePreCheckAction from 'hooks/account/usePreCheckAction';
import { TransactionFormValues, useTransaction } from 'hooks/screen/Transaction/useTransaction';
import { useWatch } from 'react-hook-form';
import { Keyboard, ScrollView, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from 'routes/index';
import { AccountSelectField } from 'components/Field/AccountSelect';
import i18n from 'utils/i18n/i18n';
import { TokenSelectField } from 'components/Field/TokenSelect';
import { InputAddress } from 'components/Input/InputAddress';
import useGetAccountByAddress from 'hooks/screen/useGetAccountByAddress';
import { NetworkField } from 'components/Field/Network';
import { Button, Divider, Icon, PageIcon, Typography } from 'components/design-system-ui';
import { AccountSelector } from 'components/Modal/common/AccountSelector';
import { ChainSelector } from 'components/Modal/common/ChainSelector';
import { FormItem } from 'components/common/FormItem';
import { ValidateResult } from 'react-hook-form/dist/types/validator';
import { Amount, isInvalidAmountValue } from 'screens/Transaction/SendFund/Amount';
import { ArrowCircleRightIcon, PaperPlaneRightIcon, PaperPlaneTiltIcon, WarningIcon } from 'phosphor-react-native';
import { getButtonIcon } from 'utils/button';
import { UseControllerReturn } from 'react-hook-form/dist/types';
import { AmountValueConverter } from 'screens/Transaction/SendFund/AmountValueConverter';
import createStylesheet from './styles';
import { useGetAccountTokenBalance, useGetBalance } from 'hooks/balance';
import { ModalRef } from 'types/modalRef';
import useChainAssets from 'hooks/chain/useChainAssets';
import { TransactionDone } from 'screens/Transaction/TransactionDone';
import AlertBox from 'components/design-system-ui/alert-box/simple';
import {
  _getXcmUnstableWarning,
  _isMythosFromHydrationToMythos,
  _isXcmTransferUnstable,
} from '@subwallet/extension-base/core/substrate/xcm-parser';
import { AppModalContext } from 'providers/AppModalContext';
import { CommonActionType, commonProcessReducer, DEFAULT_COMMON_PROCESS } from 'reducers/transaction-process';
import useHandleSubmitMultiTransaction from 'hooks/transaction/useHandleSubmitMultiTransaction';
import { CommonStepType } from '@subwallet/extension-base/types/service-base';
import {
  getAvailBridgeGatewayContract,
  getSnowBridgeGatewayContract,
} from '@subwallet/extension-base/koni/api/contract-handler/utils';
import useFetchChainAssetInfo from 'hooks/screen/useFetchChainAssetInfo';
import useGetConfirmationByScreen from 'hooks/static-content/useGetConfirmationByScreen';
import { GlobalModalContext } from 'providers/GlobalModalContext';
import {
  AccountChainType,
  AccountProxy,
  AccountProxyType,
  AccountSignMode,
  BasicTxWarningCode,
  FeeChainType,
  TransactionFee,
} from '@subwallet/extension-base/types';
import { AccountAddressItemType } from 'types/account';
import { SelectModalField } from 'components/common/SelectModal/parts/SelectModalField';
import { ActionType } from '@subwallet/extension-base/core/types';
import { validateRecipientAddress } from 'utils/core/logic-validation/recipientAddress';
import { TON_CHAINS } from '@subwallet/extension-base/services/earning-service/constants';
import { FreeBalance } from '../parts/FreeBalance';
import { isAvailChainBridge } from '@subwallet/extension-base/services/balance-service/transfer/xcm/availBridge';
import { getAssetDisplayName } from 'utils/chainAndAsset';
import { _isPosChainL2Bridge } from '@subwallet/extension-base/services/balance-service/transfer/xcm/posBridge';
import { FeeEditor } from 'components/Modal/TransactionFee';
import { ResponseSubscribeTransfer } from '@subwallet/extension-base/types/balance/transfer';
import { TokenHasBalanceInfo } from '@subwallet/extension-base/services/fee-service/interfaces';
import useIsPolkadotUnifiedChain from 'hooks/common/useIsPolkadotUnifiedChain';
import AlertBoxInstant from 'components/design-system-ui/alert-box/instant';
import { SortableTokenItem, sortTokensByBalanceInSelector } from 'utils/sort/token';
import { findNetworkJsonByGenesisHash } from 'utils/getNetworkJsonByGenesisHash';
import { _isAcrossChainBridge } from '@subwallet/extension-base/services/balance-service/transfer/xcm/acrossBridge';
import { TransactionLayout } from 'screens/Transaction/parts/TransactionLayout';
import useCoreCreateReformatAddress from 'hooks/common/useCoreCreateReformatAddress';
import useCreateGetChainAndExcludedTokenByAccountProxy from 'hooks/chain/useCreateGetChainAndExcludedTokenByAccountProxy';
import { TransactionWarning } from '@subwallet/extension-base/background/warnings/TransactionWarning';
import { shouldHideMaxButton } from 'utils/transaction/maxTransfer';
import useDebouncedValue from 'hooks/common/useDebouncedValue';
import { useGetSubnetPoolPositionDetailByNetuid } from 'hooks/earning';
import { AlphaTokenBalance, AlphaTokenTransferSection } from 'screens/Transaction/parts/AlphaTokenTransferSection';
import { NominationInfo } from '@subwallet/extension-base/background/KoniTypes';
import { SubnetYieldPositionInfo } from '@subwallet/extension-base/types';

interface TransferFormValues extends TransactionFormValues {
  to: string;
  destChain: string;
  value: string;
  fromValidator?: string;
  toValidator?: string;
}

interface Props {
  sendFundSlug?: string;
  scanRecipient?: string;
}

type ViewStep = 1 | 2;

type SortableTokenSelectorItemType = TokenSelectorItemType & SortableTokenItem;

function getTokenAvailableDestinations(
  tokenSlug: string,
  xcmRefMap: Record<string, _AssetRef>,
  chainInfoMap: Record<string, _ChainInfo>,
): ChainItemType[] {
  if (!tokenSlug) {
    return [];
  }

  const result: ChainItemType[] = [];
  const originChain = chainInfoMap[_getOriginChainOfAsset(tokenSlug)];

  // Firstly, push the originChain of token
  result.push({
    name: originChain.name,
    slug: originChain.slug,
  });

  Object.values(xcmRefMap).forEach(xcmRef => {
    if (xcmRef.srcAsset === tokenSlug) {
      const destinationChain = chainInfoMap[xcmRef.destChain];

      if (destinationChain?.chainStatus === _ChainStatus.ACTIVE) {
        result.push({
          name: destinationChain.name,
          slug: destinationChain.slug,
        });
      }
    }
  });

  return result;
}

const FEE_SHOW_TYPES: Array<FeeChainType | undefined> = ['substrate', 'evm'];

const Component = ({ sendFundSlug, scanRecipient }: Props) => {
  const theme = useSubWalletTheme().swThemes;
  const stylesheet = createStylesheet(theme);
  const { show, hideAll } = useToast();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [viewStep, setViewStep] = useState<ViewStep>(1);
  const [transactionDone, setTransactionDone] = useState<boolean>(false);
  const accountSelectorRef = useRef<ModalRef | null>(null);
  const tokenSelectorRef = useRef<ModalRef | null>(null);
  const chainSelectorRef = useRef<ModalRef | null>(null);

  const {
    title,
    form: { setValue, resetField, clearErrors, setError, getValues, control, handleSubmit, trigger, setFocus },
    onChangeFromValue: setFrom,
    onChangeAssetValue: setAsset,
    onChangeChainValue: setChain,
    onTransactionDone: onDone,
    transactionDoneInfo,
  } = useTransaction<TransferFormValues>('send-fund', {
    mode: 'onSubmit',
    reValidateMode: 'onBlur',
    defaultValues: {
      destChain: '',
      to: '',
    },
  });

  const {
    asset: assetValue,
    chain: chainValue,
    from: fromValue,
    to: toValue,
    destChain: destChainValue,
    value: transferAmount,
    fromValidator,
    toValidator,
  } = {
    ...useWatch<TransferFormValues>({ control }),
    ...getValues(),
  };
  // Only query fee info when the user stops typing, like the extension does
  const debouncedTransferAmount = useDebouncedValue(transferAmount, 600);
  const scrollViewRef = useRef<ScrollView>(null);
  const { chainInfoMap, ledgerGenericAllowNetworks, priorityTokens, chainStateMap } = useSelector(
    (root: RootState) => root.chainStore,
  );
  const { xcmRefMap } = useSelector((root: RootState) => root.assetRegistry);
  const assetRegistry = useChainAssets().chainAssetRegistry;
  const { accountProxies, accounts, isAllAccount, currentAccountProxy } = useSelector(
    (state: RootState) => state.accountState,
  );
  const { getCurrentConfirmation, renderConfirmationButtons } = useGetConfirmationByScreen('send-fund');
  // Mirrors the extension (SendFund.tsx:174-201): a multisig sender on a cross-chain route
  // gets its own error, every other blocked case keeps the generic account-type notice.
  const selectedAccount = useGetAccountByAddress(fromValue);
  const isMultisigAccount = !!selectedAccount?.isMultisig;
  const isUnsupportedMultisigCrossChain =
    isMultisigAccount && !!chainValue && !!destChainValue && chainValue !== destChainValue;
  const checkAction = usePreCheckAction(
    fromValue,
    true,
    isUnsupportedMultisigCrossChain
      ? i18n.multisig.crossChainNotSupported
      : 'The account you are using is {{accountTitle}}, you cannot send assets with it',
    chainValue,
    isUnsupportedMultisigCrossChain ? 'danger' : 'normal',
  );
  const [loading, setLoading] = useState(false);
  // One transfer at a time. The path from the tap to makeTransfer awaits several times (the
  // multisig pre-check, form and recipient validation, getAlphaLockedToMove), and a second tap
  // inside any of those waits would queue a second, identical transaction. The ref, not
  // `loading`, is the guard: callbacks running past an await hold a stale `loading`.
  const submittingRef = useRef(false);

  const lockSubmit = useCallback((): boolean => {
    if (submittingRef.current) {
      return false;
    }

    submittingRef.current = true;
    setLoading(true);

    return true;
  }, []);

  const releaseSubmit = useCallback(() => {
    submittingRef.current = false;
    setLoading(false);
  }, []);
  const [isTransferAll, setIsTransferAll] = useState(false);
  const [isTransferBounceable, setTransferBounceable] = useState(false);
  const [, update] = useState({});
  const [isBalanceReady, setIsBalanceReady] = useState(true);
  const [forceUpdateMaxValue, setForceUpdateMaxValue] = useState<{ value: string | null } | undefined>(undefined);
  const [transferInfo, setTransferInfo] = useState<ResponseSubscribeTransfer | undefined>();
  const [isFetchingInfo, setIsFetchingInfo] = useState(false);
  const [isFetchingListFeeToken, setIsFetchingListFeeToken] = useState(false);
  const [isFetchingPoolTargets, setIsFetchingPoolTargets] = useState(false);
  const estimatedNativeFee = useMemo((): string => transferInfo?.feeOptions.estimatedFee || '0', [transferInfo]);
  const crossChainFee = useMemo((): string => transferInfo?.feeOptions?.crossChainFee || '0', [transferInfo]);
  const { confirmModal } = useContext(AppModalContext);
  const globalAppModalContext = useContext(GlobalModalContext);
  const assetInfo = useFetchChainAssetInfo(assetValue);
  const getReformatAddress = useCoreCreateReformatAddress();
  const [listTokensCanPayFee, setListTokensCanPayFee] = useState<TokenHasBalanceInfo[]>([]);
  const [defaultTokenPayFee, setDefaultTokenPayFee] = useState<string | undefined>(undefined);
  const [currentTokenPayFee, setCurrentTokenPayFee] = useState<string | undefined>(undefined);
  const [selectedTransactionFee, setSelectedTransactionFee] = useState<TransactionFee | undefined>();
  const checkIsPolkadotUnifiedChain = useIsPolkadotUnifiedChain();
  const isShowAddressFormatInfoBox = checkIsPolkadotUnifiedChain(chainValue);
  const getAccountTokenBalance = useGetAccountTokenBalance();
  const getChainAndExcludedTokenByAccountProxy = useCreateGetChainAndExcludedTokenByAccountProxy();

  const currentConfirmations = useMemo(() => {
    if (chainValue && destChainValue) {
      return getCurrentConfirmation([chainValue, destChainValue]);
    } else {
      return undefined;
    }
  }, [chainValue, destChainValue, getCurrentConfirmation]);

  const [processState, dispatchProcessState] = useReducer(commonProcessReducer, DEFAULT_COMMON_PROCESS);

  const accountAddressItems = useMemo(() => {
    const chainInfo = chainValue ? chainInfoMap[chainValue] : undefined;

    if (!chainInfo) {
      return [];
    }

    const isIgnoreSubstrateEcdsaLedger = !assetInfo || !isSubstrateEcdsaLedgerAssetSupported(assetInfo, chainInfo);
    const isIgnoreEvmLedger = !_isChainCompatibleLedgerEvm(chainInfo);

    const result: AccountAddressItemType[] = [];

    const updateResult = (ap: AccountProxy) => {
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
    };

    if (currentAccountProxy && isAccountAll(currentAccountProxy.id)) {
      accountProxies.forEach(ap => {
        if (isAccountAll(ap.id)) {
          return;
        }

        if ([AccountProxyType.READ_ONLY].includes(ap.accountType)) {
          return;
        }

        const signMode = getSignModeByAccountProxy(ap);

        if (signMode === AccountSignMode.ECDSA_SUBSTRATE_LEDGER && isIgnoreSubstrateEcdsaLedger) {
          return;
        }

        if (signMode === AccountSignMode.GENERIC_LEDGER) {
          if (ap.chainTypes.includes(AccountChainType.ETHEREUM) && isIgnoreEvmLedger) {
            return;
          }
        }

        updateResult(ap);
      });
    } else {
      currentAccountProxy && updateResult(currentAccountProxy);
    }

    return result;
  }, [accountProxies, assetInfo, chainInfoMap, chainValue, currentAccountProxy, getReformatAddress]);

  const targetAccountProxyIdForGetBalance = useMemo(() => {
    if (!currentAccountProxy) {
      return '';
    }

    if (!isAccountAll(currentAccountProxy.id) || !fromValue) {
      return currentAccountProxy.id;
    }

    const accountProxyByFromValue = accountAddressItems.find(a => a.address === fromValue);

    return accountProxyByFromValue?.accountProxyId || currentAccountProxy.id;
  }, [currentAccountProxy, fromValue, accountAddressItems]);

  const tokenItems = useMemo<SortableTokenSelectorItemType[]>(() => {
    if (!currentAccountProxy) {
      return [];
    }

    const items = (() => {
      const { allowedChains, excludedTokens } = getChainAndExcludedTokenByAccountProxy(currentAccountProxy);
      const result: TokenSelectorItemType[] = [];

      Object.values(assetRegistry).forEach(chainAsset => {
        const originChain = _getAssetOriginChain(chainAsset);

        if (!allowedChains.includes(originChain)) {
          return;
        }

        if (excludedTokens.includes(chainAsset.slug)) {
          return;
        }

        if (!sendFundSlug || chainAsset.slug === sendFundSlug || _getMultiChainAsset(chainAsset) === sendFundSlug) {
          result.push({
            slug: chainAsset.slug,
            name: _getAssetName(chainAsset),
            symbol: _getAssetSymbol(chainAsset),
            displayName: getAssetDisplayName(chainAsset, _getAssetSymbol(chainAsset)),
            originChain,
          });
        }
      });

      return result;
    })();

    const tokenBalanceMap = getAccountTokenBalance(
      items.map(item => item.slug),
      targetAccountProxyIdForGetBalance,
    );

    const tokenItemsSorted = items.map<SortableTokenSelectorItemType>(item => {
      const tokenBalanceInfo = tokenBalanceMap[item.slug];
      const balanceInfo =
        tokenBalanceInfo && chainStateMap[item.originChain]?.active
          ? {
              isReady: tokenBalanceInfo.isReady,
              isNotSupport: tokenBalanceInfo.isNotSupport,
              free: tokenBalanceInfo.free,
              locked: tokenBalanceInfo.locked,
              total: tokenBalanceInfo.total,
              currency: tokenBalanceInfo.currency,
              isTestnet: tokenBalanceInfo.isTestnet,
            }
          : undefined;

      return {
        ...item,
        balanceInfo,
        isTestnet: !!balanceInfo?.isTestnet,
        total: balanceInfo?.isReady && !balanceInfo?.isNotSupport ? balanceInfo?.free : undefined,
      };
    });

    sortTokensByBalanceInSelector(tokenItemsSorted, priorityTokens);

    return tokenItemsSorted;
  }, [
    assetRegistry,
    chainStateMap,
    currentAccountProxy,
    getAccountTokenBalance,
    getChainAndExcludedTokenByAccountProxy,
    priorityTokens,
    sendFundSlug,
    targetAccountProxyIdForGetBalance,
  ]);

  const senderAccountName = useMemo(() => {
    if (!fromValue) {
      return i18n.inputLabel.selectAcc;
    }

    const targetAccount = accountAddressItems.find(a => a.address === fromValue);

    return targetAccount?.accountName || '';
  }, [accountAddressItems, fromValue]);

  // A multisig account does not pay the network fee itself (the signatory does), so the
  // spendable amount shown to the user is the balance before fee deduction.
  const actualMaxTransferable = useMemo(
    () => (isMultisigAccount ? transferInfo?.maxTransferableWithoutFee : transferInfo?.maxTransferable),
    [isMultisigAccount, transferInfo?.maxTransferable, transferInfo?.maxTransferableWithoutFee],
  );

  // Kept identical to the extension: the destination list is not narrowed for a multisig
  // sender. Picking a cross-chain destination clears the sender instead (see
  // _onChangeDestChain), and submitting with one re-selected is refused by the pre-check.
  const destChainItems = useMemo<ChainItemType[]>(() => {
    return getTokenAvailableDestinations(assetValue, xcmRefMap, chainInfoMap);
  }, [assetValue, chainInfoMap, xcmRefMap]);

  const currentChainAsset = useMemo(() => {
    return assetValue ? assetRegistry[assetValue] : undefined;
  }, [assetValue, assetRegistry]);

  // `destAssetInfo` is the asset sent to the recipient address. For regular transactions,
  // the received asset is the same as the sent asset. For XCM transactions,
  // need to check the `xcmRefMap` channel to get the correct destination asset.
  const destAssetInfo = useMemo(() => {
    if (chainValue === destChainValue) {
      return assetInfo;
    }

    const destChainXCMAsset = Object.values(xcmRefMap).find(
      xcm => xcm.destChain === destChainValue && xcm.srcChain === chainValue && xcm.path === 'XCM',
    );

    return destChainXCMAsset ? assetRegistry[destChainXCMAsset.destAsset] : assetInfo;
  }, [assetInfo, assetRegistry, chainValue, destChainValue, xcmRefMap]);

  const decimals = useMemo(() => {
    return currentChainAsset ? _getAssetDecimals(currentChainAsset) : 0;
  }, [currentChainAsset]);

  const extrinsicType = useMemo((): ExtrinsicType => {
    if (!currentChainAsset) {
      return ExtrinsicType.UNKNOWN;
    } else {
      if (chainValue !== destChainValue) {
        return ExtrinsicType.TRANSFER_XCM;
      } else {
        if (currentChainAsset.assetType === _AssetType.NATIVE) {
          return ExtrinsicType.TRANSFER_BALANCE;
        } else {
          return ExtrinsicType.TRANSFER_TOKEN;
        }
      }
    }
  }, [chainValue, currentChainAsset, destChainValue]);

  const {
    nativeTokenBalance,
    nativeTokenSlug,
    isLoading: isNativeBalanceLoading,
    error: nativeBalanceError,
  } = useGetBalance(chainValue, fromValue);

  const isAlphaTokenTransfer = useMemo(() => {
    return (
      _BALANCE_CHAIN_GROUP.bittensor.includes(chainValue) &&
      !!assetInfo &&
      !_isNativeToken(assetInfo) &&
      !!assetInfo?.metadata?.netuid
    );
  }, [assetInfo, chainValue]);

  const netuid = useMemo((): number | undefined => {
    if (!isAlphaTokenTransfer) {
      return undefined;
    }

    return assetInfo?.metadata?.netuid as number | undefined;
  }, [assetInfo, isAlphaTokenTransfer]);

  const poolPositionDetail = useGetSubnetPoolPositionDetailByNetuid(netuid, fromValue);

  const activePosition = useMemo((): SubnetYieldPositionInfo | undefined => {
    const positions = poolPositionDetail?.positions;

    if (!positions || !positions.length) {
      return undefined;
    }

    return positions.find(p => p.nominations?.length > 0) ?? positions[0];
  }, [poolPositionDetail?.positions]);

  const alphaNominators = useMemo((): NominationInfo[] => {
    if (fromValue && activePosition?.nominations?.length) {
      return activePosition.nominations.filter(n => new BigN(n.activeStake || '0').gt(0));
    }

    return [];
  }, [activePosition, fromValue]);

  const bondedValue = useMemo((): string => {
    return activePosition?.nominations.find(item => item.validatorAddress === fromValidator)?.activeStake || '0';
  }, [activePosition, fromValidator]);

  const isShowAlphaTokenSection = !!(
    isAlphaTokenTransfer &&
    poolPositionDetail?.poolInfo &&
    poolPositionDetail?.positions?.length
  );

  const hideMaxButton = useMemo(() => {
    return shouldHideMaxButton(chainValue, destChainValue, assetInfo, chainInfoMap);
  }, [chainInfoMap, chainValue, assetInfo, destChainValue]);

  const disabledToAddressInput = useMemo(() => {
    if (_isPosChainL2Bridge(chainValue, destChainValue)) {
      return true;
    }

    return false;
  }, [chainValue, destChainValue]);

  const validateRecipient = useCallback(
    async (
      _recipientAddress: string,
      { chain, destChain, from }: TransactionFormValues,
    ): Promise<ValidateResult> => {
      const destChainInfo = chainInfoMap[destChain];
      const account = findAccountByAddress(accounts, _recipientAddress);
      return validateRecipientAddress({
        srcChain: chain,
        destChainInfo,
        assetInfo: destAssetInfo,
        fromAddress: from,
        toAddress: _recipientAddress,
        account,
        actionType: ActionType.SEND_FUND,
        autoFormatValue: false,
        allowLedgerGenerics: ledgerGenericAllowNetworks,
      });
    },
    [accounts, chainInfoMap, destAssetInfo, ledgerGenericAllowNetworks],
  );

  const recipientAddressRules = useMemo(
    () => ({
      validate: validateRecipient,
    }),
    [validateRecipient],
  );

  const amountRules = useMemo(
    () => ({
      validate: (amount: string): Promise<ValidateResult> => {
        const maxTransfer = (isShowAlphaTokenSection ? bondedValue : actualMaxTransferable) || '0';

        if (isInvalidAmountValue(amount)) {
          scrollToBottom();
          return Promise.resolve(i18n.errorMessage.invalidAmount);
        }

        if (!amount) {
          scrollToBottom();
          return Promise.resolve(i18n.errorMessage.amountRequiredError);
        }

        if (new BN(maxTransfer).lte(BN_ZERO)) {
          return Promise.resolve("You don't have enough tokens to proceed");
        }

        if (new BigN(amount).eq(new BigN(0))) {
          scrollToBottom();
          return Promise.resolve(i18n.errorMessage.amountMustBeGreaterThanZero);
        }

        if (new BigN(amount).gt(new BigN(maxTransfer))) {
          scrollToBottom();
          const maxString = formatBalance(maxTransfer, decimals);

          return Promise.resolve(i18n.formatString(i18n.errorMessage.amountMustBeEqualOrLessThan, maxString));
        }

        return Promise.resolve(undefined);
      },
    }),
    [actualMaxTransferable, bondedValue, decimals, isShowAlphaTokenSection],
  );

  const _onChangeFrom = (item: AccountAddressItemType) => {
    setFrom(item.address);
    accountSelectorRef?.current?.onCloseModal();
    resetField('asset');
    setForceUpdateMaxValue(undefined);
    setSelectedTransactionFee(undefined);
    setIsTransferAll(false);
    setValue('fromValidator', '');
    setValue('toValidator', '');
  };

  const _onChangeAsset = (item: TokenItemType) => {
    const chain = assetRegistry[item.slug].originChain;
    const newHideMaxButton = shouldHideMaxButton(chain, chain, assetRegistry[item.slug], chainInfoMap);
    setAsset(item.slug);
    setValue('to', '');
    clearErrors('to');
    setValue('destChain', item.originChain);
    tokenSelectorRef?.current?.onCloseModal();
    setForceUpdateMaxValue(newHideMaxButton && isTransferAll ? { value: null } : undefined);
    setCurrentTokenPayFee(chainValue === chain ? defaultTokenPayFee : undefined);
    if (newHideMaxButton && isTransferAll) {
      resetField('value');
      setIsTransferAll(false);
    }
    setSelectedTransactionFee(undefined);
    setTransferInfo(undefined);
    setValue('fromValidator', '');
    setValue('toValidator', '');
  };

  const _onChangeDestChain = (item: ChainInfo) => {
    const newHideMaxButton = shouldHideMaxButton(chainValue, item.slug, assetInfo, chainInfoMap);
    setValue('to', '');
    clearErrors('to');
    setValue('destChain', item.slug);

    // Extension SendFund.tsx:563-566: a multisig cannot sign XCM, so a cross-chain pick
    // drops the current sender and makes the user choose again.
    if (chainValue !== item.slug && isMultisigAccount) {
      setFrom('');
    }
    chainSelectorRef?.current?.onCloseModal();
    setCurrentTokenPayFee(defaultTokenPayFee);
    setSelectedTransactionFee(undefined);

    if (newHideMaxButton && isTransferAll) {
      resetField('value');
      setForceUpdateMaxValue({ value: null });
      setIsTransferAll(false);
    }
  };

  const onSubheaderPressBack = useCallback(() => {
    if (viewStep === 1) {
      navigation.goBack();
    } else {
      setTransferBounceable(false);
      setViewStep(1);
      resetField('value', {
        keepDirty: false,
        keepError: false,
        keepTouched: false,
      });
      setForceUpdateMaxValue({ value: null });
      setIsTransferAll(false);
    }
  }, [navigation, resetField, viewStep]);

  const isShowWarningOnSubmit = useCallback(
    (values: TransferFormValues): boolean => {
      setLoading(true);
      const { asset, chain, destChain, from: _from } = values;

      const account = findAccountByAddress(accounts, _from);

      if (!account) {
        releaseSubmit();
        hideAll();
        show("Can't find account", { type: 'danger' });

        return true;
      }

      const chainAsset = assetRegistry[asset];

      if (chain === destChain) {
        if (account.signMode === AccountSignMode.GENERIC_LEDGER && account.chainType === AccountChainType.ETHEREUM) {
          if (!_isTokenTransferredByEvm(chainAsset)) {
            releaseSubmit();
            hideAll();
            show('Ledger does not support transfer for this token', { type: 'warning' });

            return true;
          }
        }
      }

      return false;
    },
    [accounts, assetRegistry, hideAll, releaseSubmit, show],
  );

  const handleBasicSubmit = useCallback(
    (values: TransferFormValues): Promise<SWTransactionResponse> => {
      const {
        asset,
        chain,
        destChain,
        from: _from,
        fromValidator: _fromValidator,
        to,
        toValidator: _toValidator,
        value,
      } = values;

      let sendPromise: Promise<SWTransactionResponse>;
      const from = _from;

      if (chain === destChain) {
        // Transfer token or send fund
        sendPromise = makeTransfer({
          from,
          chain: chain,
          to: to,
          tokenSlug: asset,
          value: value,
          transferAll: isTransferAll,
          transferBounceable: isTransferBounceable,
          feeOption: selectedTransactionFee?.feeOption,
          feeCustom: selectedTransactionFee?.feeCustom,
          tokenPayFeeSlug: currentTokenPayFee,
          maxTransferableWithoutFee: transferInfo?.maxTransferableWithoutFee,
          maxTransferable: transferInfo?.maxTransferable,
          ...(!!netuid && !!_fromValidator && !!_toValidator
            ? {
                metadata: {
                  netuid,
                  fromValidator: _fromValidator,
                  toValidator: _toValidator,
                },
              }
            : {}),
        });
      } else {
        // Make cross chain transfer
        sendPromise = makeCrossChainTransfer({
          destinationNetworkKey: destChain,
          from,
          originNetworkKey: chain,
          tokenSlug: asset,
          to,
          value,
          transferAll: isTransferAll,
          transferBounceable: isTransferBounceable,
          feeOption: selectedTransactionFee?.feeOption,
          feeCustom: selectedTransactionFee?.feeCustom,
          tokenPayFeeSlug: undefined, // todo: support pay local fee for xcm later
        });
      }

      return sendPromise;
    },
    [
      currentTokenPayFee,
      isTransferAll,
      isTransferBounceable,
      netuid,
      selectedTransactionFee?.feeCustom,
      selectedTransactionFee?.feeOption,
      transferInfo?.maxTransferable,
      transferInfo?.maxTransferableWithoutFee,
    ],
  );

  const handleBridgeSpendingApproval = useCallback(
    (values: TransferFormValues): Promise<SWTransactionResponse> => {
      const isAvailBridge = isAvailChainBridge(values.destChain);
      const isAcrossBridge = _isAcrossChainBridge(values.chain, values.destChain);

      const tokenInfo = assetRegistry[values.asset];

      if (isAcrossBridge) {
        const chainInfo = chainInfoMap[values.chain];
        const chainId = _getEvmChainId(chainInfo);

        if (chainId) {
          const tokenApprovalStep = processState.steps.find(step => step.type === CommonStepType.TOKEN_APPROVAL); // Maybe can add index
          const metadata = tokenApprovalStep?.metadata;
          const SpokePoolAddress = metadata?.SpokePoolAddress as string;

          return approveSpending({
            amount: values.value,
            contractAddress: _getContractAddressOfToken(tokenInfo),
            spenderAddress: SpokePoolAddress,
            chain: values.chain,
            owner: values.from,
          });
        }
      }

      return approveSpending({
        amount: values.value,
        contractAddress: _getContractAddressOfToken(tokenInfo),
        spenderAddress: isAvailBridge
          ? getAvailBridgeGatewayContract(values.chain)
          : getSnowBridgeGatewayContract(values.chain),
        chain: values.chain,
        owner: values.from,
      });
    },
    [assetRegistry, chainInfoMap, processState.steps],
  );

  const handleWarning = useCallback(
    (warnings: TransactionWarning[]) => {
      if (warnings.some(w => w.warningType === BasicTxWarningCode.NOT_ENOUGH_EXISTENTIAL_DEPOSIT)) {
        setForceUpdateMaxValue({ value: actualMaxTransferable || '0' });
        setIsTransferAll(true);
      }
    },
    [actualMaxTransferable],
  );

  const { onError, onSuccess } = useHandleSubmitMultiTransaction(
    onDone,
    setTransactionDone,
    dispatchProcessState,
    handleWarning,
  );

  const doSubmit = useCallback(
    (values: TransferFormValues) => {
      if (isShowWarningOnSubmit(values)) {
        return;
      }

      const submitData = async (step: number): Promise<boolean> => {
        dispatchProcessState({
          type: CommonActionType.STEP_SUBMIT,
          payload: null,
        });

        const isFirstStep = step === 0;
        const isLastStep = step === processState.steps.length - 1;
        const needRollback = step === 1;

        try {
          if (isFirstStep) {
            dispatchProcessState({
              type: CommonActionType.STEP_COMPLETE,
              payload: true,
            });
            dispatchProcessState({
              type: CommonActionType.STEP_SUBMIT,
              payload: null,
            });

            return await submitData(step + 1);
          } else {
            const stepType = processState.steps[step].type;
            const submitPromise: Promise<SWTransactionResponse> | undefined =
              stepType === CommonStepType.TOKEN_APPROVAL
                ? handleBridgeSpendingApproval(values)
                : handleBasicSubmit(values);

            const rs = await submitPromise;
            const success = onSuccess(isLastStep, needRollback)(rs);

            if (success) {
              return await submitData(step + 1);
            } else {
              return false;
            }
          }
        } catch (e) {
          onError(e as Error);

          return false;
        }
      };

      setTimeout(() => {
        // Handle transfer action
        submitData(processState.currentStep)
          .catch(e => {
            onError(e as Error);
          })
          .finally(() => {
            releaseSubmit();
          });
      }, 300);
    },
    [
      handleBasicSubmit,
      handleBridgeSpendingApproval,
      isShowWarningOnSubmit,
      onError,
      onSuccess,
      processState.currentStep,
      processState.steps,
      releaseSubmit,
    ],
  );

  const onSetMaxTransferable = useCallback(() => {
    const maxTransfer = (isShowAlphaTokenSection ? bondedValue : actualMaxTransferable) || '0';

    setFocus('value');
    setForceUpdateMaxValue({ value: maxTransfer });
    const bnMaxTransfer = new BN(maxTransfer);

    if (!bnMaxTransfer.isZero()) {
      setIsTransferAll(true);
    }
  }, [actualMaxTransferable, bondedValue, isShowAlphaTokenSection, setFocus]);

  const onSetTokenPayFee = useCallback(
    (slug: string) => {
      setCurrentTokenPayFee(slug);
    },
    [setCurrentTokenPayFee],
  );

  const onChangeFromValidator = useCallback(
    (value: string) => {
      setValue('fromValidator', value);
      resetField('value');
      setForceUpdateMaxValue({ value: null });
      setIsTransferAll(false);
    },
    [resetField, setValue],
  );

  const onChangeToValidator = useCallback(
    (value: string) => {
      setValue('toValidator', value);
    },
    [setValue],
  );

  const onSubmit = useCallback(
    async (values: TransferFormValues) => {
      Keyboard.dismiss();

      let checkTransferAll = false;
      let checkLockedAlpha = false;

      // A throw on the way to doSubmit must not leave the button locked
      const onSubmitFailed = (error: unknown) => {
        console.error(error);
        releaseSubmit();
      };

      const _doSubmit = async () => {
        if (chainValue !== destChainValue) {
          const originChainInfo = chainInfoMap[chainValue];
          const destChainInfo = chainInfoMap[destChainValue];
          const assetSlug = values.asset;
          const isMythosFromHydrationToMythos = _isMythosFromHydrationToMythos(
            originChainInfo,
            destChainInfo,
            assetSlug,
          );

          if (_isXcmTransferUnstable(originChainInfo, destChainInfo, assetSlug)) {
            confirmModal.setConfirmModal({
              visible: true,
              title: isMythosFromHydrationToMythos ? 'High fee alert!' : 'Pay attention!', // TODO: i18n
              message: _getXcmUnstableWarning(originChainInfo, destChainInfo, assetSlug),
              completeBtnTitle: 'Continue',
              customIcon: <PageIcon icon={WarningIcon} color={theme.colorWarning} />,
              onCompleteModal: () => {
                doSubmit(values);
                confirmModal.hideConfirmModal();
              },
              onCancelModal: () => {
                releaseSubmit();
                confirmModal.hideConfirmModal();
              },
            });

            return;
          }
        }

        if (assetInfo && _isNativeToken(assetInfo)) {
          const bnMinAmount = new BN(_getTokenMinAmount(assetInfo));

          if (bnMinAmount.gt(BN_ZERO) && isTransferAll && values.chain === values.destChain && !checkTransferAll) {
            confirmModal.setConfirmModal({
              visible: true,
              title: i18n.warningTitle.payAttention,
              message: i18n.warningMessage.transferAllWarningMessage,
              completeBtnTitle: i18n.buttonTitles.transfer,
              customIcon: <PageIcon icon={WarningIcon} color={theme.colorWarning} />,
              onCompleteModal: () => {
                checkTransferAll = true;
                confirmModal.hideConfirmModal();
                _doSubmit().catch(onSubmitFailed);
              },
              onCancelModal: () => {
                releaseSubmit();
                confirmModal.hideConfirmModal();
              },
            });

            return;
          }
        }

        // Conviction-locked alpha beyond the unlocked part goes along and stays locked for the recipient: ask first
        if (netuid && values.toValidator && values.chain === values.destChain && !checkLockedAlpha) {
          const { lockedToMove } = await getAlphaLockedToMove({
            from: values.from,
            to: values.to,
            tokenSlug: values.asset,
            value: values.value,
            netuid,
            toValidator: values.toValidator,
          }).catch(() => ({ lockedToMove: '0' }));

          if (new BigN(lockedToMove).gt(0)) {
            confirmModal.setConfirmModal({
              visible: true,
              title: i18n.warningTitle.payAttention,
              message: i18n.formatString(
                i18n.bittensor.lockedAlphaMoves,
                formatBalance(lockedToMove, decimals),
                assetInfo?.symbol || '',
              ) as string,
              completeBtnTitle: i18n.buttonTitles.continue,
              cancelBtnTitle: i18n.buttonTitles.cancel,
              customIcon: <PageIcon icon={WarningIcon} color={theme.colorWarning} />,
              onCompleteModal: () => {
                checkLockedAlpha = true;
                confirmModal.hideConfirmModal();
                _doSubmit().catch(onSubmitFailed);
              },
              onCancelModal: () => {
                releaseSubmit();
                confirmModal.hideConfirmModal();
              },
            });

            return;
          }
        }

        doSubmit(values);
      };

      _doSubmit().catch(onSubmitFailed);
    },
    [
      chainValue,
      destChainValue,
      assetInfo,
      isTransferAll,
      chainInfoMap,
      confirmModal,
      theme.colorWarning,
      doSubmit,
      netuid,
      decimals,
      releaseSubmit,
    ],
  );

  const onPressNextStep = useCallback(async () => {
    Keyboard.dismiss();
    setTimeout(
      () =>
        trigger('to').then(async pass => {
          if (pass) {
            if (TON_CHAINS.includes(chainValue)) {
              const isShowTonBouncealbeModal = await isTonBounceableAddress({ address: toValue, chain: chainValue });
              const chainInfo = chainInfoMap[destChainValue];
              if (isShowTonBouncealbeModal && !isTransferBounceable) {
                const bounceableAddressPrefix = toValue.substring(0, 2);
                const formattedAddress = _reformatAddressWithChain(toValue, chainInfo);
                const formattedAddressPrefix = formattedAddress.substring(0, 2);

                confirmModal.setConfirmModal({
                  visible: true,
                  title: 'Unsupported address',
                  message: `Transferring to an ${bounceableAddressPrefix} address is not supported. Continuing will result in a transfer to the corresponding ${formattedAddressPrefix} address (same seed phrase)`,
                  customIcon: <PageIcon icon={WarningIcon} color={theme.colorWarning} />,
                  completeBtnTitle: 'Continue',
                  onCompleteModal: () => {
                    setValue('to', formattedAddress, {
                      shouldDirty: true,
                      shouldTouch: true,
                    });
                    setTransferBounceable(true);
                    setViewStep(2);
                    confirmModal.hideConfirmModal();
                  },
                  onCancelModal: () => {
                    setLoading(false);
                    confirmModal.hideConfirmModal();
                  },
                });

                return;
              }
            }

            setViewStep(2);
          }
        }),
      200,
    );
  }, [
    chainInfoMap,
    chainValue,
    confirmModal,
    destChainValue,
    isTransferBounceable,
    setValue,
    theme.colorWarning,
    toValue,
    trigger,
  ]);

  const onPressSubmit = useCallback(
    async (values: TransferFormValues) => {
      Keyboard.dismiss();

      // The recipient field only exists on step 1, and react-hook-form skips validation for
      // unmounted fields — so handleSubmit would never re-check `to`. Anything that rewrote it
      // after step 1 (a late domain resolution, for instance) has to be caught here.
      const recipientError = await validateRecipient(values.to, values);

      if (recipientError) {
        releaseSubmit();
        setViewStep(1);
        setError('to', {
          type: 'validate',
          message: typeof recipientError === 'string' ? recipientError : i18n.errorMessage.invalidAddress,
        });

        return;
      }

      setTimeout(() => {
        if (currentConfirmations && currentConfirmations.length) {
          // This modal also closes from the backdrop or the back button, which call no handler of
          // ours, so it must not hold the lock. It covers the button while open; OK takes the lock
          // again.
          releaseSubmit();
          globalAppModalContext.setGlobalModal({
            visible: true,
            title: currentConfirmations[0].name,
            message: currentConfirmations[0].content,
            type: 'confirmation',
            externalButtons: renderConfirmationButtons(globalAppModalContext.hideGlobalModal, () => {
              if (lockSubmit()) {
                onSubmit(values);
              }

              globalAppModalContext.hideGlobalModal();
            }),
          });
        } else {
          onSubmit(values);
        }
      }, 100);
    },
    [
      currentConfirmations,
      globalAppModalContext,
      lockSubmit,
      onSubmit,
      releaseSubmit,
      renderConfirmationButtons,
      setError,
      validateRecipient,
    ],
  );

  const onPressTransfer = useCallback(() => {
    if (!lockSubmit()) {
      return;
    }

    handleSubmit(onPressSubmit, releaseSubmit)().catch((error: unknown) => {
      console.error(error);
      releaseSubmit();
    });
  }, [handleSubmit, lockSubmit, onPressSubmit, releaseSubmit]);

  const isNextButtonDisable = (() => {
    return (
      !isBalanceReady ||
      loading ||
      (isTransferAll ? isFetchingInfo : false) ||
      (isShowAlphaTokenSection && (!fromValidator || !toValidator || isFetchingPoolTargets))
    );
  })();

  // The fee info in state still belongs to the previous amount until the debounced value catches up
  const isFeeInfoOutdated = transferAmount !== debouncedTransferAmount;
  const isLoadingFeeInfo = isFetchingInfo || isFeeInfoOutdated;

  const isDataReady =
    !isLoadingFeeInfo &&
    !isFetchingListFeeToken &&
    !!transferInfo?.feeOptions &&
    (!isAlphaTokenTransfer || !isFetchingPoolTargets);

  const isSubmitButtonDisable = (() => {
    return (
      !isBalanceReady ||
      loading ||
      isFetchingListFeeToken ||
      (isTransferAll ? isFetchingInfo : false) ||
      !isDataReady ||
      transferInfo?.isEvmRpcError
    );
  })();

  const onInputChangeAmount = useCallback(() => {
    setIsTransferAll(false);
  }, []);

  const renderAmountInput = useCallback(
    ({ field: { onBlur, onChange, value, ref } }: UseControllerReturn<TransferFormValues>) => {
      return (
        <>
          <Amount
            ref={ref}
            value={value}
            forceUpdateMaxValue={forceUpdateMaxValue}
            onChangeValue={onChange}
            onInputChange={onInputChangeAmount}
            onBlur={onBlur}
            onSideEffectChange={onBlur}
            decimals={decimals}
            clearErrors={clearErrors}
            placeholder={'0'}
            showMaxButton
          />
          <AmountValueConverter
            value={isInvalidAmountValue(value) ? '0' : value || '0'}
            tokenSlug={assetValue}
            style={stylesheet.amountValueConverter}
          />
        </>
      );
    },
    [assetValue, clearErrors, decimals, forceUpdateMaxValue, onInputChangeAmount, stylesheet.amountValueConverter],
  );

  useEffect(() => {
    if (scanRecipient) {
      setValue('to', scanRecipient, {
        shouldDirty: true,
        shouldTouch: true,
      });
    }
  }, [scanRecipient, setValue]);

  // use to update asset value, chain value, destChainValue
  useEffect(() => {
    const { asset, from } = getValues();

    const updateInfoWithTokenSlug = (tokenSlug: string) => {
      const tokenInfo = assetRegistry[tokenSlug];

      setValue('asset', tokenSlug);
      setValue('chain', tokenInfo.originChain);
      setValue('destChain', tokenInfo.originChain);
      setChain(tokenInfo.originChain);
    };

    if (tokenItems.length) {
      let isApplyDefaultAsset = true;

      if (!asset) {
        const account = findAccountByAddress(accounts, from);

        if (account?.originGenesisHash) {
          const network = findNetworkJsonByGenesisHash(chainInfoMap, account.originGenesisHash);

          if (network) {
            const token = tokenItems.find(item => item.originChain === network.slug);

            if (token) {
              updateInfoWithTokenSlug(token.slug);
              isApplyDefaultAsset = false;
            }
          }
        }
      } else {
        // Apply default asset if current asset is not in token list
        isApplyDefaultAsset = !tokenItems.some(i => i.slug === asset);
      }

      if (isApplyDefaultAsset) {
        updateInfoWithTokenSlug(tokenItems[0].slug);
      }
    }
  }, [accounts, tokenItems, assetRegistry, setChain, chainInfoMap, getValues, setValue]);

  useEffect(() => {
    const updateFromValue = () => {
      if (!accountAddressItems.length) {
        return;
      }

      if (accountAddressItems.length === 1) {
        if (!fromValue || accountAddressItems[0].address !== fromValue) {
          setFrom(accountAddressItems[0].address);
        }
      } else {
        if (fromValue && !accountAddressItems.some(i => i.address === fromValue)) {
          setFrom('');
        }
      }
    };

    updateFromValue();
  }, [accountAddressItems, fromValue, setFrom]);

  // Get max transfer value
  useEffect(() => {
    let cancel = false;
    let id = '';
    setIsFetchingInfo(true);

    const validate = () => {
      const currentTransferValue = getValues('value');

      if (currentTransferValue) {
        setTimeout(() => {
          trigger('value').finally(() => update({}));
        }, 100);
      }
    };

    const callback = (_transferInfo: ResponseSubscribeTransfer) => {
      if (!cancel) {
        setTransferInfo(_transferInfo);

        id = _transferInfo.id;

        validate();
      } else {
        cancelSubscription(_transferInfo.id).catch(console.error);
      }
    };

    if (fromValue && assetValue && (!isAlphaTokenTransfer || !!(fromValidator && toValidator))) {
      subscribeMaxTransfer(
        {
          address: fromValue,
          to: toValue,
          chain: assetRegistry[assetValue].originChain,
          token: assetValue,
          value: debouncedTransferAmount,
          destChain: destChainValue,
          feeOption: selectedTransactionFee?.feeOption,
          feeCustom: selectedTransactionFee?.feeCustom,
          tokenPayFeeSlug: currentTokenPayFee,
          transferAll: isTransferAll,
          ...(!!netuid && !!fromValidator && !!toValidator
            ? {
                metadata: {
                  netuid,
                  fromValidator,
                  toValidator,
                },
              }
            : {}),
        },
        callback,
      )
        .then(callback)
        .catch(e => {
          console.error('Error in subscribeMaxTransfer:', e);

          // A request that has since been replaced says nothing about the current inputs.
          if (cancel) {
            return;
          }

          setTransferInfo(undefined);
          validate();
        })
        .finally(() => {
          // Same here: clearing the flag for a replaced request would mark the fee info as loaded
          // while the current one is still pending, and let submit through with the old fee.
          if (!cancel) {
            setIsFetchingInfo(false);
          }
        });
    }

    return () => {
      cancel = true;
      id && cancelSubscription(id).catch(console.error);
    };
  }, [
    assetRegistry,
    assetValue,
    currentTokenPayFee,
    debouncedTransferAmount,
    destChainValue,
    fromValidator,
    fromValue,
    getValues,
    isAlphaTokenTransfer,
    isTransferAll,
    nativeTokenSlug,
    netuid,
    selectedTransactionFee?.feeCustom,
    selectedTransactionFee?.feeOption,
    toValidator,
    toValue,
    trigger,
  ]);

  useEffect(() => {
    if (isTransferAll && actualMaxTransferable && !hideMaxButton && !isAlphaTokenTransfer) {
      setForceUpdateMaxValue({ value: actualMaxTransferable });
    }
  }, [actualMaxTransferable, hideMaxButton, isAlphaTokenTransfer, isTransferAll]);

  useEffect(() => {
    const bnTransferAmount = new BN(isInvalidAmountValue(transferAmount) ? '0' : transferAmount || '0');
    const bnMaxTransfer = new BN(actualMaxTransferable || '0');

    if (bnTransferAmount.gt(BN_ZERO) && bnTransferAmount.eq(bnMaxTransfer)) {
      setIsTransferAll(true);
    }
  }, [actualMaxTransferable, transferAmount]);

  //TODO re-check and remove this useEffect
  useEffect(() => {
    if (scanRecipient) {
      if (isAddress(scanRecipient)) {
        saveRecentAccount(scanRecipient).catch(console.error);
      }
    }
  }, [scanRecipient]);

  useEffect(() => {
    addLazy('auto-focus-send-fund', () => {
      if (viewStep === 2) {
        setFocus('value');
      }
    });

    return () => {
      removeLazy('auto-focus-send-fund');
    };
  }, [setFocus, viewStep]);

  useEffect(() => {
    getOptimalTransferProcess({
      amount: debouncedTransferAmount,
      address: fromValue,
      originChain: chainValue,
      tokenSlug: assetValue,
      destChain: destChainValue,
    })
      .then(result => {
        dispatchProcessState({
          payload: {
            steps: result.steps,
            feeStructure: result.totalFee,
          },
          type: CommonActionType.STEP_CREATE,
        });
      })
      .catch(e => {
        console.log('error', e);
      });
  }, [assetValue, chainValue, debouncedTransferAmount, destChainValue, fromValue]);

  useEffect(() => {
    if (disabledToAddressInput) {
      setValue('to', fromValue);
      // TODO: update this useEffect when update autocomplete
    }
  }, [disabledToAddressInput, fromValue, setValue]);

  // Select the first validator that has stake by default for alpha token transfer
  useEffect(() => {
    if (!isShowAlphaTokenSection) {
      return;
    }

    if (!fromValidator || !alphaNominators.some(n => n.validatorAddress === fromValidator)) {
      setValue('fromValidator', alphaNominators[0]?.validatorAddress || '');
    }
  }, [alphaNominators, fromValidator, isShowAlphaTokenSection, setValue]);

  useEffect(() => {
    if (isShowAlphaTokenSection) {
      setIsBalanceReady(!isNativeBalanceLoading && !nativeBalanceError);
    }
  }, [isNativeBalanceLoading, isShowAlphaTokenSection, nativeBalanceError]);

  useEffect(() => {
    let cancel = false;

    const fetchTokens = async () => {
      setIsFetchingListFeeToken(true);
      setListTokensCanPayFee([]);

      try {
        const _response = await getTokensCanPayFee({
          chain: chainValue,
          address: fromValue,
        });

        const tokensCanPayFee = _response.tokensCanPayFee.filter(item => item !== null && item !== undefined);
        const defaultTokenSlug = _response.defaultTokenSlug;

        if (!cancel) {
          setDefaultTokenPayFee(defaultTokenSlug);
          setCurrentTokenPayFee(defaultTokenSlug);
          setListTokensCanPayFee(tokensCanPayFee);
          setIsFetchingListFeeToken(false);
        }
      } catch (error) {
        if (!cancel) {
          setListTokensCanPayFee([]);
          setIsFetchingListFeeToken(false);
        }

        console.error('Error fetching tokens:', error);
      }
    };

    fetchTokens().catch(error => {
      console.error('Unhandled error in fetchTokens:', error);
    });

    return () => {
      cancel = true;
    };
  }, [chainValue, fromValue, nativeTokenSlug, nativeTokenBalance]);

  // A multisig account does not pay the network fee itself — the signatory does — so editing it here
  // would be discarded.
  const isShowFeeEditor = useMemo(
    () =>
      FEE_SHOW_TYPES.includes(transferInfo?.feeType) &&
      !!toValue &&
      !!transferAmount &&
      !!nativeTokenSlug &&
      !isMultisigAccount,
    [isMultisigAccount, nativeTokenSlug, toValue, transferAmount, transferInfo?.feeType],
  );

  const scrollToBottom = () => {
    scrollViewRef.current?.scrollToEnd({ animated: true });
  };

  return (
    <>
      {!transactionDone ? (
        <TransactionLayout
          title={viewStep === 1 ? title : i18n.common.amount}
          disableMainHeader={loading}
          disableLeftButton={loading}
          disableRightButton={loading}
          onPressBack={onSubheaderPressBack}>
          <>
            <ScrollView
              ref={scrollViewRef}
              style={stylesheet.scrollView}
              contentContainerStyle={stylesheet.scrollViewContentContainer}
              keyboardShouldPersistTaps={'handled'}>
              {viewStep === 1 && (
                <Typography.Text style={stylesheet.brief}>{i18n.sendToken.transferringFungibleToken}</Typography.Text>
              )}
              {viewStep === 1 ? (
                <View style={stylesheet.row}>
                  <View style={stylesheet.rowItem}>
                    <TokenSelector
                      items={tokenItems}
                      selectedValueMap={{ [assetValue]: true }}
                      onSelectItem={_onChangeAsset}
                      showAddBtn={false}
                      tokenSelectorRef={tokenSelectorRef}
                      renderSelected={() => (
                        <TokenSelectField
                          logoKey={currentChainAsset?.slug || ''}
                          subLogoKey={currentChainAsset?.originChain || ''}
                          value={getAssetDisplayName(currentChainAsset, currentChainAsset?.symbol)}
                          outerStyle={{ marginBottom: 0 }}
                          showIcon
                        />
                      )}
                      selectedValue={currentChainAsset?.slug || ''}
                      disabled={!tokenItems.length || loading}
                    />
                  </View>

                  <View style={stylesheet.paperPlaneIconWrapper}>
                    <Icon phosphorIcon={PaperPlaneRightIcon} size={'md'} iconColor={theme['gray-5']} />
                  </View>

                  <View style={stylesheet.rowItem}>
                    <ChainSelector
                      items={destChainItems}
                      selectedValueMap={{ [destChainValue]: true }}
                      chainSelectorRef={chainSelectorRef}
                      onSelectItem={_onChangeDestChain}
                      renderSelected={() => (
                        <NetworkField
                          networkKey={destChainValue}
                          outerStyle={{ marginBottom: 0 }}
                          placeholder={i18n.placeholder.selectChain}
                          showIcon
                        />
                      )}
                      disabled={!destChainItems.length || loading}
                    />
                  </View>
                </View>
              ) : (
                <View style={stylesheet.row}>
                  <View style={stylesheet.rowItem}>
                    <SelectModalField
                      disabled={true}
                      renderSelected={() => (
                        <TokenSelectField
                          disabled={true}
                          logoKey={currentChainAsset?.slug || ''}
                          subLogoKey={currentChainAsset?.originChain || ''}
                          value={getAssetDisplayName(currentChainAsset, currentChainAsset?.symbol)}
                          outerStyle={{ marginBottom: 0 }}
                          showIcon
                        />
                      )}
                    />
                  </View>

                  <View style={stylesheet.paperPlaneIconWrapper}>
                    <Icon phosphorIcon={PaperPlaneRightIcon} size={'md'} iconColor={theme['gray-5']} />
                  </View>

                  <View style={stylesheet.rowItem}>
                    <SelectModalField
                      disabled={true}
                      renderSelected={() => (
                        <NetworkField
                          disabled={true}
                          networkKey={destChainValue}
                          outerStyle={{ marginBottom: 0 }}
                          placeholder={i18n.placeholder.selectChain}
                          showIcon
                        />
                      )}
                    />
                  </View>
                </View>
              )}
              {(isAllAccount || accountAddressItems.length > 2) && viewStep === 1 && (
                <View style={{ marginBottom: theme.marginSM }}>
                  <AccountSelector
                    items={accountAddressItems}
                    selectedValueMap={{ [fromValue]: true }}
                    onSelectItem={_onChangeFrom}
                    renderSelected={() => (
                      <AccountSelectField
                        label={'From:'}
                        horizontal
                        accountName={senderAccountName}
                        value={fromValue}
                        showIcon
                        labelStyle={{ width: 48 }}
                      />
                    )}
                    disabled={loading}
                    accountSelectorRef={accountSelectorRef}
                  />
                </View>
              )}

              {viewStep === 1 && (
                <>
                  <FormItem
                    style={{ marginBottom: theme.marginSM }}
                    control={control}
                    rules={recipientAddressRules}
                    render={({ field: { value, ref, onChange, onBlur }, formState: { errors } }) => (
                      <InputAddress
                        ref={ref}
                        label={'To:'}
                        value={value}
                        onChangeText={text => {
                          clearErrors('to');
                          onChange(text);
                        }}
                        isValidValue={!Object.keys(errors).length}
                        horizontal
                        showAvatar={false}
                        onBlur={onBlur}
                        onSideEffectChange={onBlur}
                        placeholder={i18n.placeholder.accountAddress}
                        disabled={loading || disabledToAddressInput}
                        chain={destChainValue}
                        fitNetwork
                        showAddressBook
                        saveAddress
                      />
                    )}
                    name="to"
                  />

                  {isShowAlphaTokenSection && poolPositionDetail?.poolInfo && (
                    <AlphaTokenTransferSection
                      chainValue={chainValue}
                      fromValue={fromValue}
                      poolInfo={poolPositionDetail.poolInfo}
                      nominators={alphaNominators}
                      fromValidator={fromValidator}
                      toValidator={toValidator}
                      onChangeFromValidator={onChangeFromValidator}
                      onChangeToValidator={onChangeToValidator}
                      setTargetLoading={setIsFetchingPoolTargets}
                      disabled={loading}
                    />
                  )}
                </>
              )}

              {viewStep === 2 ? (
                <View style={stylesheet.amountWrapper}>
                  <FormItem control={control} rules={amountRules} render={renderAmountInput} name="value" />
                </View>
              ) : (
                <View style={stylesheet.balanceWrapper}>
                  {isShowAlphaTokenSection ? (
                    <AlphaTokenBalance
                      bondedValue={bondedValue}
                      decimals={decimals}
                      symbol={currentChainAsset?.symbol || ''}
                      nativeTokenBalance={nativeTokenBalance}
                      isLoading={isNativeBalanceLoading}
                      error={nativeBalanceError}
                      label={i18n.sendToken.senderAvailableBalance}
                      style={stylesheet.balance}
                    />
                  ) : (
                    <FreeBalance
                      address={fromValue}
                      chain={chainValue}
                      tokenSlug={assetValue}
                      extrinsicType={extrinsicType}
                      label={i18n.sendToken.senderAvailableBalance}
                      style={stylesheet.balance}
                      onBalanceReady={setIsBalanceReady}
                    />
                  )}

                  {chainValue !== destChainValue && (
                    <AlertBox
                      title={i18n.warningTitle.payAttention}
                      description={i18n.warningMessage.crossChainTransferWarningMessage}
                      type={'warning'}
                    />
                  )}

                  {!(chainValue !== destChainValue) && isShowAddressFormatInfoBox && (
                    <AlertBoxInstant type={'new-address-format'} />
                  )}
                </View>
              )}
            </ScrollView>

            <View style={stylesheet.footer}>
              {viewStep === 1 && (
                <Button disabled={isNextButtonDisable} icon={getButtonIcon(ArrowCircleRightIcon)} onPress={onPressNextStep}>
                  {i18n.buttonTitles.next}
                </Button>
              )}
              {viewStep === 2 && (
                <>
                  <View style={stylesheet.footerBalanceWrapper}>
                    <Divider />
                    <View style={{ flexDirection: 'row', paddingBottom: isShowFeeEditor ? 0 : theme.padding }}>
                      {isShowAlphaTokenSection ? (
                        <AlphaTokenBalance
                          bondedValue={bondedValue}
                          decimals={decimals}
                          symbol={currentChainAsset?.symbol || ''}
                          nativeTokenBalance={nativeTokenBalance}
                          isLoading={isNativeBalanceLoading}
                          error={nativeBalanceError}
                          style={stylesheet.balanceStep2}
                        />
                      ) : (
                        <FreeBalance
                          address={fromValue}
                          chain={chainValue}
                          tokenSlug={assetValue}
                          extrinsicType={extrinsicType}
                          label={`${i18n.inputLabel.availableBalance}`}
                          style={stylesheet.balanceStep2}
                          onBalanceReady={setIsBalanceReady}
                        />
                      )}

                      {viewStep === 2 && !hideMaxButton && (
                        <TouchableOpacity onPress={onSetMaxTransferable} style={stylesheet.max}>
                          {<Typography.Text style={stylesheet.maxText}>{i18n.common.max}</Typography.Text>}
                        </TouchableOpacity>
                      )}
                    </View>
                    {viewStep === 2 && (
                      <>
                        {FEE_SHOW_TYPES.includes(transferInfo?.feeType) &&
                          !!toValue &&
                          !!transferAmount &&
                          !!nativeTokenSlug &&
                          !isMultisigAccount && (
                            <FeeEditor
                              chainValue={chainValue}
                              crossChainFee={crossChainFee}
                              currentTokenPayFee={currentTokenPayFee}
                              destChainValue={destChainValue}
                              estimateFee={estimatedNativeFee}
                              feeOptionsInfo={transferInfo?.feeOptions}
                              feePercentageSpecialCase={transferInfo?.feePercentageSpecialCase}
                              feeType={transferInfo?.feeType}
                              isLoadingFee={isLoadingFeeInfo}
                              isLoadingToken={isFetchingListFeeToken}
                              listTokensCanPayFee={listTokensCanPayFee}
                              nativeTokenSlug={nativeTokenSlug}
                              onSelect={setSelectedTransactionFee}
                              onSetTokenPayFee={onSetTokenPayFee}
                              selectedFeeOption={selectedTransactionFee}
                              tokenPayFeeSlug={currentTokenPayFee || nativeTokenSlug}
                              tokenSlug={assetValue}
                            />
                          )}
                      </>
                    )}
                  </View>
                  <Button
                    disabled={isSubmitButtonDisable}
                    // A multisig sender has no fee row (the signatory pays), so while the
                    // background is still pricing the transfer nothing on screen moves and the
                    // disabled button reads as broken. Spin it for the wait instead.
                    loading={loading || (isMultisigAccount && (isFetchingInfo || isFetchingListFeeToken))}
                    type={isTransferAll ? 'warning' : undefined}
                    onPress={checkAction(onPressTransfer, extrinsicType)}
                    icon={getButtonIcon(PaperPlaneTiltIcon)}>
                    {isTransferAll ? i18n.buttonTitles.transferAll : i18n.buttonTitles.transfer}
                  </Button>
                </>
              )}
            </View>
          </>
        </TransactionLayout>
      ) : (
        <TransactionDone transactionDoneInfo={transactionDoneInfo} extrinsicType={extrinsicType} />
      )}
    </>
  );
};

export const SendFund = ({ route: { params } }: SendFundProps) => {
  return <Component sendFundSlug={params?.slug} scanRecipient={params?.recipient} />;
};
