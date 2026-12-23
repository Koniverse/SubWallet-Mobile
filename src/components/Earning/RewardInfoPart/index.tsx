import { useNavigation } from '@react-navigation/native';
import { _ChainAsset } from '@subwallet/chain-list/types';
import { EarningRewardHistoryItem, YieldPoolType, YieldPositionInfo } from '@subwallet/extension-base/types';
import BigN from 'bignumber.js';
import MetaInfo from 'components/MetaInfo';
import { EarningStatusUi } from 'constants/stakingStatusUi';
import useYieldRewardTotal from 'hooks/earning/useYieldRewardTotal';
import { useSubWalletTheme } from 'hooks/useSubWalletTheme';
import React, { useCallback, useMemo, useState } from 'react';
import { Linking, TouchableOpacity, View } from 'react-native';
import { RootNavigationProps } from 'routes/index';
import { BN_ZERO } from 'utils/chainBalances';
import i18n from 'utils/i18n/i18n';
import createStyles from './styles';
import { ActivityIndicator, Button, Icon, Number, Typography } from 'components/design-system-ui';
import { ArrowSquareOutIcon, CaretDownIcon, CaretUpIcon } from 'phosphor-react-native';
import { customFormatDate } from 'utils/customFormatDate';
import { useSelector } from 'react-redux';
import { RootState } from 'stores/index';
import { _STAKING_CHAIN_GROUP } from '@subwallet/extension-base/services/earning-service/constants';
import { HideBalanceItem } from 'components/HideBalanceItem';
import { isSameAddress } from '@subwallet/extension-base/utils';
import useCoreCreateReformatAddress from 'hooks/common/useCoreCreateReformatAddress';
import useAlertModal from 'hooks/modal/useAlertModal';
import { NotificationType } from '@subwallet/extension-base/background/KoniTypes';

type Props = {
  compound: YieldPositionInfo;
  inputAsset: _ChainAsset;
  isShowBalance: boolean;
  rewardHistories: EarningRewardHistoryItem[];
  transactionFromValue: string;
  transactionChainValue: string;
};

const RewardInfoPart: React.FC<Props> = (props: Props) => {
  const { inputAsset, compound, isShowBalance, rewardHistories, transactionChainValue, transactionFromValue } = props;
  const { slug, type } = compound;
  const { currentAccountProxy } = useSelector((state: RootState) => state.accountState);
  const chainInfoMap = useSelector((state: RootState) => state.chainStore.chainInfoMap);
  const navigation = useNavigation<RootNavigationProps>();
  const theme = useSubWalletTheme().swThemes;
  const { openAlert } = useAlertModal();

  const styles = useMemo(() => createStyles(theme), [theme]);
  const total = useYieldRewardTotal(slug);
  const getReformatAddress = useCoreCreateReformatAddress();
  const [showDetail, setShowDetail] = useState(false);

  const toggleDetail = useCallback(() => {
    setShowDetail(old => !old);
  }, []);
  // const [showDetail, setShowDetail] = useState(false);

  const isDAppStaking = useMemo(() => _STAKING_CHAIN_GROUP.astar.includes(compound.chain), [compound.chain]);
  const isMythosStaking = useMemo(() => _STAKING_CHAIN_GROUP.mythos.includes(compound.chain), [compound.chain]);
  // Only the netuid 0 position accrues a claimable root basket, the subnet ones don't
  const isBittensorRootStaking = useMemo(
    () => type === YieldPoolType.NATIVE_STAKING && _STAKING_CHAIN_GROUP.bittensor.includes(compound.chain),
    [compound.chain, type],
  );

  const canClaim = useMemo((): boolean => {
    switch (type) {
      case YieldPoolType.LENDING:
      case YieldPoolType.LIQUID_STAKING:
      case YieldPoolType.SUBNET_STAKING:
        return false;
      case YieldPoolType.NATIVE_STAKING:
        return isDAppStaking || isMythosStaking || isBittensorRootStaking;
      case YieldPoolType.NOMINATION_POOL:
        return true;
      default:
        return false;
    }
  }, [isBittensorRootStaking, isDAppStaking, isMythosStaking, type]);

  const showRewardValue = useMemo(
    () => type === YieldPoolType.NOMINATION_POOL || isMythosStaking || isBittensorRootStaking,
    [isBittensorRootStaking, isMythosStaking, type],
  );

  const title = useMemo(() => {
    if (type === YieldPoolType.NOMINATION_POOL || isBittensorRootStaking) {
      return i18n.inputLabel.unclaimedRewards;
    } else {
      return 'Rewards';
    }
  }, [isBittensorRootStaking, type]);

  // const toggleDetail = useCallback(() => {
  //   setShowDetail(old => !old);
  // }, []);

  const onPressWithdraw = useCallback(() => {
    if (type === YieldPoolType.NATIVE_STAKING && isDAppStaking) {
      navigation.navigate('BrowserTabsManager', { url: 'https://portal.astar.network/', name: 'Astar Portal' });
      return;
    }

    if (total && new BigN(total).gt(BN_ZERO)) {
      navigation.navigate('Drawer', {
        screen: 'TransactionAction',
        params: {
          screen: 'ClaimReward',
          params: { slug: slug, chain: transactionChainValue, from: transactionFromValue },
        },
      });
    } else {
      openAlert({
        title: 'Rewards unavailable',
        type: NotificationType.ERROR,
        content: "You don't have any rewards to claim at the moment. Try again later.",
      });
    }
  }, [isDAppStaking, navigation, openAlert, slug, total, transactionChainValue, transactionFromValue, type]);

  const onPressViewExplore = useCallback(() => {
    if (currentAccountProxy && currentAccountProxy.accounts.length > 0) {
      const subscanSlug = chainInfoMap[compound.chain]?.extraInfo?.subscanSlug;
      const accountJson = currentAccountProxy.accounts.find(account =>
        isSameAddress(account.address, compound.address),
      );

      if (!subscanSlug || !accountJson) {
        return;
      }

      const formatAddress = getReformatAddress(accountJson, chainInfoMap[compound.chain]);

      if (formatAddress) {
        Linking.openURL(`https://${subscanSlug}.subscan.io/account/${formatAddress}?tab=reward`);
      }
    }
  }, [chainInfoMap, compound.address, compound.chain, currentAccountProxy, getReformatAddress]);

  return (
    <MetaInfo hasBackgroundWrapper={true} labelColorScheme="gray" style={styles.wrapper}>
      <MetaInfo.Status
        label={title}
        statusIcon={EarningStatusUi[compound.status].icon}
        statusName={EarningStatusUi[compound.status].name}
        valueColorSchema={EarningStatusUi[compound.status].schema}
      />

      {(type === YieldPoolType.NOMINATION_POOL ||
        (type === YieldPoolType.NATIVE_STAKING && (isDAppStaking || isMythosStaking || isBittensorRootStaking))) && (
        <>
          <View style={styles.withdrawButtonContainer}>
            {showRewardValue ? (
              <>
                {isShowBalance ? (
                  total ? (
                    <Number
                      value={total}
                      decimal={inputAsset.decimals || 0}
                      suffix={inputAsset.symbol}
                      size={theme.fontSizeHeading4}
                      textStyle={styles.totalUnstake}
                      subFloatNumber={true}
                      decimalOpacity={0.45}
                      unitOpacity={0.45}
                    />
                  ) : (
                    <ActivityIndicator size={20} />
                  )
                ) : (
                  <HideBalanceItem isShowConvertedBalance={false} />
                )}
              </>
            ) : (
              <Typography.Text style={{ color: theme.colorTextTertiary }}>{'Visit Astar portal'}</Typography.Text>
            )}
            {canClaim && (
              <Button size="xs" onPress={onPressWithdraw}>
                {type === YieldPoolType.NATIVE_STAKING && isDAppStaking
                  ? 'Check rewards'
                  : i18n.buttonTitles.claimRewards}
              </Button>
            )}
          </View>
        </>
      )}

      {type === YieldPoolType.SUBNET_STAKING && (
        // Nothing to claim on a subnet: the chain adds the validator's dividends to the stake every epoch
        <View style={styles.withdrawButtonContainer}>
          <Typography.Text style={{ color: theme.colorTextLight4 }}>{i18n.bittensor.subnetRewardsCompound}</Typography.Text>
        </View>
      )}

      {!!(rewardHistories && rewardHistories.length) && (
        <>
          <View style={styles.withdrawSeparator} />

          <TouchableOpacity
            style={[styles.header, showDetail ? undefined : styles.headerBottom]}
            activeOpacity={1}
            onPress={toggleDetail}>
            <Typography.Text style={styles.headerText}>Reward history</Typography.Text>
            <Button
              type="ghost"
              size="xs"
              icon={<Icon phosphorIcon={showDetail ? CaretUpIcon : CaretDownIcon} size="sm" iconColor={theme['gray-5']} />}
              onPress={toggleDetail}
            />
          </TouchableOpacity>
        </>
      )}
      {showDetail && (
        <MetaInfo
          labelColorScheme="gray"
          valueColorScheme="light"
          spaceSize="sm"
          labelFontWeight="regular"
          style={styles.infoContainer}>
          {rewardHistories.map((item, index) => (
            <MetaInfo.Number
              key={`${item.slug}-${index}`}
              label={customFormatDate(new Date(item.blockTimestamp), '#DD# #MMM#, #YYYY#')}
              value={item.amount}
              decimals={inputAsset.decimals || 0}
              suffix={inputAsset.symbol}
            />
          ))}

          <Button
            size={'sm'}
            type={'ghost'}
            onPress={onPressViewExplore}
            icon={<Icon phosphorIcon={ArrowSquareOutIcon} iconColor={theme.colorTextLight4} />}>
            {i18n.common.viewOnExplorer}
          </Button>
        </MetaInfo>
      )}
    </MetaInfo>
  );
};

export default RewardInfoPart;
