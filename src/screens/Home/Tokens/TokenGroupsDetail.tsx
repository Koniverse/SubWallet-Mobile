import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LayoutChangeEvent, View } from 'react-native';
import { CryptoNavigationProps, TokenGroupsDetailProps } from 'routes/home';
import { SwNumberProps } from 'components/design-system-ui/number';
import { TokenBalanceItemType } from 'types/balance';
import { GradientBackgroundColorSet, ScreenContainer } from 'components/ScreenContainer';
import { Header } from 'components/Header';
import { TokensLayout } from 'screens/Home/Tokens/shared/TokensLayout';
import { itemWrapperStyle } from 'screens/Home/Tokens/layers/shared';
import { TokenBalanceItem } from 'components/common/TokenBalanceItem';
import { TokenGroupsDetailUpperBlock } from 'screens/Home/Tokens/TokenGroupsDetailUpperBlock';
import { useNavigation } from '@react-navigation/native';
import { TokenDetailModal } from 'screens/Home/Tokens/TokenDetailModal';
import { useSubWalletTheme } from 'hooks/useSubWalletTheme';
import useReceiveQR from 'hooks/screen/Home/Tokens/useReceiveQR';
import { useSelector } from 'react-redux';
import { RootState } from 'stores/index';
import useTokenGroup from 'hooks/screen/useTokenGroup';
import useAccountBalance from 'hooks/screen/useAccountBalance';
import { useToast } from 'react-native-toast-notifications';
import i18n from 'utils/i18n/i18n';
import { SelectAccAndTokenModal } from 'components/Modal/SelectAccAndTokenModal';
import useGetBannerByScreen from 'hooks/campaign/useGetBannerByScreen';
import { AccountChainType, AccountProxy, AccountProxyType } from '@subwallet/extension-base/types';
import { TON_CHAINS } from '@subwallet/extension-base/services/earning-service/constants';
import {
  _getMultiChainAssetPriceId,
} from '@subwallet/extension-base/services/chain-service/utils';
import { canShowChart } from 'messaging/index';
import { useMMKVBoolean } from 'react-native-mmkv';
import { IS_SHOW_TON_CONTRACT_VERSION_WARNING } from 'constants/localStorage';
import AlertBox from 'components/design-system-ui/alert-box/simple';
import { Typography } from 'components/design-system-ui';
import { TonWalletContractSelectorModal } from 'components/Modal/TonWalletContractSelectorModal';
import { ModalRef } from 'types/modalRef';
import { AccountAddressItemType } from 'types/account';
import { KeypairType } from '@subwallet/keyring/types';
import { AccountSelector } from 'components/Modal/common/AccountSelector';
import { isTonAddress } from '@subwallet/keyring';
import { sortTokensByStandard } from 'utils/sort/token';
import useGetChainSlugsByCurrentAccountProxy from 'hooks/chain/useGetChainSlugsByCurrentAccountProxy';
import { ListRenderItemInfo } from '@shopify/flash-list';
import useGetChainAndExcludedTokenByCurrentAccountProxy from 'hooks/chain/useGetChainAndExcludedTokenByCurrentAccountProxy';
import { getAssetDisplayName } from 'utils/chainAndAsset';
import { getAlphaPriceId, getAssetPriceId } from 'utils/bittensor';

type CurrentSelectToken = {
  symbol: string;
  displayName?: string;
  slug: string;
};

export const TokenGroupsDetail = ({
  route: {
    params: { slug: tokenGroupSlug },
  },
}: TokenGroupsDetailProps) => {
  const tonAccountRef = useRef<ModalRef | null>(null);
  const theme = useSubWalletTheme().swThemes;
  const navigation = useNavigation<CryptoNavigationProps>();
  const priorityTokens = useSelector((root: RootState) => root.chainStore.priorityTokens);
  const [currentTokenInfo, setCurrentTokenInfo] = useState<CurrentSelectToken | undefined>(undefined);
  const [tokenDetailVisible, setTokenDetailVisible] = useState<boolean>(false);
  const assetRegistryMap = useSelector((root: RootState) => root.assetRegistry.assetRegistry);
  const [isChartSupported, setIsChartSupported] = useState(false);
  // The header grows and shrinks with the price chart, so measure it instead of
  // hard-coding the offset the sticky header hands over at.
  const [headerHeight, setHeaderHeight] = useState<number | undefined>(undefined);

  const onHeaderLayout = useCallback((event: LayoutChangeEvent) => {
    setHeaderHeight(event.nativeEvent.layout.height);
  }, []);
  const multiChainAssetMap = useSelector((state: RootState) => state.assetRegistry.multiChainAssetMap);
  const { banners, dismissBanner, onPressBanner } = useGetBannerByScreen('token_detail', tokenGroupSlug);
  const { accountProxies, currentAccountProxy, isAllAccount } = useSelector((state: RootState) => state.accountState);
  const { excludedTokens } = useGetChainAndExcludedTokenByCurrentAccountProxy();
  const [isShowTonWarning = true, setIsShowTonWarning] = useMMKVBoolean(IS_SHOW_TON_CONTRACT_VERSION_WARNING);
  const [isTonVersionSelectorVisible, setTonVersionSelectorVisible] = useState<boolean>(false);
  const tonAddress = useMemo(() => {
    return currentAccountProxy?.accounts.find(acc => isTonAddress(acc.address))?.address;
  }, [currentAccountProxy]);
  const [currentTonAddress, setCurrentTonAddress] = useState(isAllAccount ? undefined : tonAddress);
  const groupSymbol = useMemo<string>(() => {
    if (tokenGroupSlug) {
      if (multiChainAssetMap[tokenGroupSlug]) {
        return multiChainAssetMap[tokenGroupSlug].symbol;
      }

      if (assetRegistryMap[tokenGroupSlug]) {
        return getAssetDisplayName(assetRegistryMap[tokenGroupSlug], assetRegistryMap[tokenGroupSlug].symbol);
      }
    }

    return '';
  }, [tokenGroupSlug, assetRegistryMap, multiChainAssetMap]);

  const filteredAccountList: AccountAddressItemType[] = useMemo(() => {
    return accountProxies
      .filter(acc => {
        const isTonSoloAcc = acc.accountType === AccountProxyType.SOLO && acc.chainTypes.includes(AccountChainType.TON);

        return acc.accountType === AccountProxyType.UNIFIED || isTonSoloAcc;
      })
      .map(item => {
        const tonAcc = item.accounts.find(a => isTonAddress(a.address));

        return {
          accountName: item.name,
          accountProxyId: item.id,
          accountProxyType: item.accountType,
          accountType: tonAcc?.type as KeypairType,
          address: tonAcc?.address || '',
          accountActions: item.accountActions,
        };
      });
  }, [accountProxies]);

  const {
    accountSelectorItems,
    onOpenReceive,
    openSelectAccount,
    openSelectToken,
    tokenSelectorItems,
    accountRef,
    tokenRef,
  } = useReceiveQR(tokenGroupSlug);

  const toast = useToast();

  const isShowBalance = useSelector((state: RootState) => state.settings.isShowBalance);

  const isSwapSupported = useMemo(() => {
    const isSupportAccount = (currentAcc: AccountProxy) => {
      const isReadOnlyAccount = currentAcc.accountType === AccountProxyType.READ_ONLY;
      // A multisig account has no SWAP action, so the extension greys the button out too.
      const isMultisigAccount = currentAcc.accountType === AccountProxyType.MULTISIG;
      const isLedgerAccount = currentAcc.accountType === AccountProxyType.LEDGER;
      const isSoloAccount = currentAcc.accountType === AccountProxyType.SOLO;
      const validEcosystem = [AccountChainType.ETHEREUM, AccountChainType.SUBSTRATE, AccountChainType.BITCOIN].includes(
        currentAcc.chainTypes[0],
      );
      const invalidSoloAccount = isSoloAccount && !validEcosystem;

      return !invalidSoloAccount && !isLedgerAccount && !isReadOnlyAccount && !isMultisigAccount;
    };

    const isSupportAllAccount = (_accountProxies: AccountProxy[]) => {
      return _accountProxies
        .filter(account => account.accountType !== AccountProxyType.ALL_ACCOUNT)
        .some(account => isSupportAccount(account));
    };

    if (!currentAccountProxy || currentAccountProxy.chainTypes.length <= 0) {
      return false;
    }

    if (isAllAccount) {
      return isSupportAllAccount(accountProxies);
    } else {
      return isSupportAccount(currentAccountProxy);
    }
  }, [accountProxies, currentAccountProxy, isAllAccount]);

  const chainsByAccountType = useGetChainSlugsByCurrentAccountProxy();
  const { tokenGroupMap, isComputing: isTokenGroupComputing } = useTokenGroup(chainsByAccountType, true);
  const {
    tokenBalanceMap,
    tokenGroupBalanceMap,
    isComputing: isAccountBalanceComputing,
  } = useAccountBalance(tokenGroupMap, true);
  const [isLoadingData, setLoadingData] = useState(true);
  const tokenBalanceValue = useMemo<SwNumberProps['value']>(() => {
    if (tokenGroupSlug) {
      if (tokenGroupBalanceMap[tokenGroupSlug]) {
        return tokenGroupBalanceMap[tokenGroupSlug].total.convertedValue;
      }

      if (tokenBalanceMap[tokenGroupSlug]) {
        return tokenBalanceMap[tokenGroupSlug].total.convertedValue;
      }
    }

    return '0';
  }, [tokenGroupSlug, tokenBalanceMap, tokenGroupBalanceMap]);

  const tokenBalanceItems = useMemo<TokenBalanceItemType[]>(() => {
    if (tokenGroupSlug) {
      if (tokenGroupMap[tokenGroupSlug]) {
        const items: TokenBalanceItemType[] = [];

        tokenGroupMap[tokenGroupSlug].forEach(tokenSlug => {
          if (tokenBalanceMap[tokenSlug]) {
            items.push(tokenBalanceMap[tokenSlug]);
          }
        });

        sortTokensByStandard(items, priorityTokens);

        return items;
      }

      if (tokenBalanceMap[tokenGroupSlug]) {
        return [tokenBalanceMap[tokenGroupSlug]];
      }
    }

    return [] as TokenBalanceItemType[];
  }, [tokenGroupSlug, tokenGroupMap, tokenBalanceMap, priorityTokens]);

  const onClickItem = useCallback((item: TokenBalanceItemType) => {
    return () => {
      setCurrentTokenInfo({
        slug: item.slug,
        symbol: item.symbol,
        displayName: item.displayName,
      });
      setTokenDetailVisible(true);
    };
  }, []);

  const onClickBack = useCallback(() => {
    navigation.goBack();
  }, [navigation]);

  const isHaveOnlyTonSoloAcc = useMemo(() => {
    const checkValidAcc = (currentAcc: AccountProxy) => {
      return currentAcc?.accountType === AccountProxyType.SOLO && currentAcc?.chainTypes.includes(AccountChainType.TON);
    };

    if (isAllAccount) {
      return accountProxies
        .filter(a => a.accountType !== AccountProxyType.ALL_ACCOUNT)
        .every(acc => checkValidAcc(acc));
    } else {
      return currentAccountProxy && checkValidAcc(currentAccountProxy);
    }
  }, [accountProxies, currentAccountProxy, isAllAccount]);

  const isSupportSendFund = useMemo(() => {
    return !excludedTokens.length || tokenBalanceItems.some(({ slug }) => !excludedTokens.includes(slug));
  }, [excludedTokens, tokenBalanceItems]);

  const isReadonlyAccount = useMemo(() => {
    return currentAccountProxy && currentAccountProxy.accountType === AccountProxyType.READ_ONLY;
  }, [currentAccountProxy]);

  const isIncludesTonToken = useMemo(() => {
    return !!TON_CHAINS.length && tokenBalanceItems.some(item => item.chain && TON_CHAINS.includes(item.chain));
  }, [tokenBalanceItems]);

  const onBackTonWalletContactModal = useCallback(() => {
    setIsShowTonWarning(false);
    setTonVersionSelectorVisible(false);
  }, [setIsShowTonWarning]);

  const onCloseTonWalletContactModal = useCallback(() => {
    setIsShowTonWarning(false);
    setTimeout(() => {
      tonAccountRef && tonAccountRef.current?.closeModal?.();
      setTonVersionSelectorVisible(false);
    }, 200);
  }, [setIsShowTonWarning]);

  const onOpenTonWalletContactModal = useCallback(() => {
    if (isAllAccount) {
      tonAccountRef && tonAccountRef.current?.onOpenModal();
    } else {
      setCurrentTonAddress(tonAddress);
      setTonVersionSelectorVisible(true);
    }
  }, [isAllAccount, tonAddress]);

  const onCloseAccountSelector = useCallback(() => {
    setIsShowTonWarning(false);
    tonAccountRef && tonAccountRef.current?.closeModal?.();
  }, [setIsShowTonWarning]);

  const onSelectAccountSelector = useCallback((item: AccountAddressItemType) => {
    setCurrentTonAddress(item.address);
    setTonVersionSelectorVisible(true);
  }, []);

  const showNoti = useCallback(
    (text: string) => {
      toast.hideAll();
      toast.show(text, { textStyle: { textAlign: 'center' }, type: 'normal' });
    },
    [toast],
  );

  const _onOpenSendFund = useCallback(() => {
    if (!currentAccountProxy) {
      return;
    }

    if (currentAccountProxy.accountType === AccountProxyType.READ_ONLY) {
      showNoti(i18n.notificationMessage.watchOnlyNoti);
      return;
    }

    if (currentAccountProxy.accountType === AccountProxyType.LEDGER) {
      showNoti(i18n.formatString(i18n.notificationMessage.accountTypeNoti, 'ledger') as string);
      return;
    }

    navigation.navigate('Drawer', {
      screen: 'TransactionAction',
      params: { screen: 'SendFund', params: { slug: tokenGroupSlug } },
    });
  }, [currentAccountProxy, navigation, showNoti, tokenGroupSlug]);

  const _onOpenSwap = useCallback(() => {
    if (!currentAccountProxy) {
      return;
    }

    if (currentAccountProxy.accountType === AccountProxyType.READ_ONLY) {
      showNoti(i18n.notificationMessage.watchOnlyNoti);
      return;
    }

    if (currentAccountProxy.accountType === AccountProxyType.LEDGER) {
      showNoti(i18n.formatString(i18n.notificationMessage.accountTypeNoti, 'ledger') as string);
      return;
    }

    navigation.navigate('Drawer', {
      screen: 'TransactionAction',
      params: { screen: 'Swap', params: { slug: tokenGroupSlug } },
    });
  }, [currentAccountProxy, navigation, showNoti, tokenGroupSlug]);

  const priceId = useMemo<string | undefined>(() => {
    if (!tokenGroupSlug) {
      return undefined;
    }

    if (assetRegistryMap[tokenGroupSlug]) {
      return getAssetPriceId(assetRegistryMap[tokenGroupSlug]);
    }

    if (multiChainAssetMap[tokenGroupSlug]) {
      // A group of alpha copies has no price id of its own: it takes its subnet's
      return (
        _getMultiChainAssetPriceId(multiChainAssetMap[tokenGroupSlug]) ||
        getAlphaPriceId(assetRegistryMap[(tokenGroupMap[tokenGroupSlug] || [])[0]])
      );
    }

    return undefined;
  }, [assetRegistryMap, multiChainAssetMap, tokenGroupMap, tokenGroupSlug]);

  // Not every token CoinGecko prices has chart data, so ask before rendering one.
  useEffect(() => {
    let sync = true;

    if (!priceId) {
      setIsChartSupported(false);

      return;
    }

    canShowChart(priceId)
      .then(result => {
        if (sync) {
          setIsChartSupported(result);
        }
      })
      .catch(() => {
        if (sync) {
          setIsChartSupported(false);
        }
      });

    return () => {
      sync = false;
    };
  }, [priceId]);

  const listHeaderNode = useMemo(() => {
    return (
      <View onLayout={onHeaderLayout}>
        <TokenGroupsDetailUpperBlock
          onOpenReceive={onOpenReceive}
          onOpenSendFund={_onOpenSendFund}
          onOpenSwap={_onOpenSwap}
          balanceValue={tokenBalanceValue}
          onClickBack={onClickBack}
          groupSymbol={groupSymbol}
          tokenGroupSlug={tokenGroupSlug}
          tokenGroupMap={tokenGroupMap}
          isSwapSupported={isSwapSupported}
          isSupportSendFund={isSupportSendFund}
          priceId={priceId}
          isChartSupported={isChartSupported}
        />
      </View>
    );
  }, [
    onHeaderLayout,
    onOpenReceive,
    _onOpenSendFund,
    _onOpenSwap,
    tokenBalanceValue,
    onClickBack,
    priceId,
    isChartSupported,
    groupSymbol,
    tokenGroupSlug,
    tokenGroupMap,
    isSwapSupported,
    isSupportSendFund,
  ]);

  const renderItem = useCallback(
    ({ item }: ListRenderItemInfo<TokenBalanceItemType>) => (
      <View key={item.slug} style={[itemWrapperStyle, { backgroundColor: theme.colorBgSecondary }]}>
        <TokenBalanceItem onPress={onClickItem(item)} {...item} isShowBalance={isShowBalance} />
      </View>
    ),
    [isShowBalance, onClickItem, theme.colorBgSecondary],
  );

  // delay hide loading screen 300ms for smooth experience
  useEffect(() => {
    if (!isTokenGroupComputing && !isAccountBalanceComputing) {
      setTimeout(() => setLoadingData(false), 200);
    }
  }, [isAccountBalanceComputing, isTokenGroupComputing]);

  return (
    <ScreenContainer gradientBackground={GradientBackgroundColorSet[2]}>
      <>
        <Header />

        <TokensLayout
          loading={isLoadingData}
          items={tokenBalanceItems}
          layoutHeader={listHeaderNode}
          headerHeight={headerHeight}
          renderItem={renderItem}
          banners={banners}
          dismissBanner={dismissBanner}
          onPressBanner={onPressBanner}
          beforeListNode={
            <>
              {!isHaveOnlyTonSoloAcc && !isReadonlyAccount && isIncludesTonToken && isShowTonWarning && (
                <>
                  <AlertBox
                    description={
                      <Typography.Text>
                        <Typography.Text>
                          {'TON wallets have multiple versions, each with its own wallet address and balance. '}
                        </Typography.Text>
                        <Typography.Text
                          style={{ color: theme.colorPrimary, textDecorationLine: 'underline' }}
                          onPress={onOpenTonWalletContactModal}>
                          {'Change versions'}
                        </Typography.Text>
                        <Typography.Text>{" if you don't see balances"}</Typography.Text>
                      </Typography.Text>
                    }
                    title={'Change wallet address & version'}
                    type={'warning'}
                  />
                  {!!filteredAccountList.length && (
                    <AccountSelector
                      accountSelectorRef={tonAccountRef}
                      items={filteredAccountList}
                      selectedValueMap={{}}
                      onSelectItem={onSelectAccountSelector}
                      onCloseModal={onCloseAccountSelector}
                    />
                  )}
                  {currentTonAddress && isTonVersionSelectorVisible && (
                    <TonWalletContractSelectorModal
                      address={currentTonAddress}
                      chainSlug={'ton'}
                      onCancel={onCloseTonWalletContactModal}
                      setModalVisible={setTonVersionSelectorVisible}
                      modalVisible={isTonVersionSelectorVisible}
                      onChangeModalVisible={onBackTonWalletContactModal}
                    />
                  )}
                </>
              )}
            </>
          }
        />

        <TokenDetailModal
          currentTokenInfo={currentTokenInfo}
          tokenBalanceMap={tokenBalanceMap}
          modalVisible={tokenDetailVisible}
          setVisible={setTokenDetailVisible}
        />

        <SelectAccAndTokenModal
          accountRef={accountRef}
          tokenRef={tokenRef}
          accountItems={accountSelectorItems}
          tokenItems={tokenSelectorItems}
          openSelectAccount={openSelectAccount}
          openSelectToken={openSelectToken}
        />
      </>
    </ScreenContainer>
  );
};
