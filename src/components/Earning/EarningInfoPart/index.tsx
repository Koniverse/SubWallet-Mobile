import { _ChainAsset } from '@subwallet/chain-list/types';
import { _STAKING_CHAIN_GROUP } from '@subwallet/extension-base/services/earning-service/constants';
import { calculateReward } from '@subwallet/extension-base/services/earning-service/utils';
import {
  NormalYieldPoolStatistic,
  YieldCompoundingPeriod,
  YieldPoolInfo,
  YieldPoolType,
  YieldPositionInfo,
} from '@subwallet/extension-base/types';
import { balanceFormatter, formatNumber } from '@subwallet/extension-base/utils';
import BigN from 'bignumber.js';
import { Button, Icon, Logo, Typography } from 'components/design-system-ui';
import MetaInfo from 'components/MetaInfo';
import { useSubWalletTheme } from 'hooks/useSubWalletTheme';
import { CaretDownIcon, CaretUpIcon } from 'phosphor-react-native';
import React, { useCallback, useMemo, useState } from 'react';
import { TouchableOpacity, View } from 'react-native';
import i18n from 'utils/i18n/i18n';
import createStyles from './styles';
import { getEarningTimeText } from 'utils/earning';
import { useCreateGetSubnetStakingTokenName } from 'hooks/earning';
import { useSubnetApr } from 'hooks/earning/useSubnetApr';
import { getPositionApr } from 'utils/bittensor';

type Props = {
  inputAsset: _ChainAsset;
  poolInfo: YieldPoolInfo;
  compound?: YieldPositionInfo;
};

const EarningInfoPart: React.FC<Props> = (props: Props) => {
  const { compound, inputAsset, poolInfo } = props;

  const theme = useSubWalletTheme().swThemes;

  const styles = useMemo(() => createStyles(theme), [theme]);

  const totalApy = useMemo((): number | undefined => {
    return (
      poolInfo.statistic?.totalApy ||
      (poolInfo.statistic?.totalApr
        ? calculateReward(poolInfo.statistic.totalApr, undefined, YieldCompoundingPeriod.YEARLY).apy
        : undefined)
    );
  }, [poolInfo.statistic?.totalApr, poolInfo.statistic?.totalApy]);

  const unstakePeriod = useMemo((): number | undefined => {
    if (poolInfo?.statistic && 'unstakingPeriod' in poolInfo?.statistic) {
      return (poolInfo?.statistic as NormalYieldPoolStatistic).unstakingPeriod;
    } else {
      return undefined;
    }
  }, [poolInfo?.statistic]);

  const isSubnetStaking = useMemo(() => [YieldPoolType.SUBNET_STAKING].includes(poolInfo.type), [poolInfo.type]);
  const isBittensor = useMemo(() => _STAKING_CHAIN_GROUP.bittensor.includes(poolInfo.chain), [poolInfo.chain]);

  // A Bittensor position earns its validators' APR, weighted by the stake on each: on a subnet from the chain,
  // on root the proxy's 30-day figures
  const subnetApr = useSubnetApr(isBittensor ? poolInfo : undefined);
  const positionApr = useMemo((): number | undefined => {
    if (!subnetApr || !compound) {
      return undefined;
    }

    return getPositionApr(
      compound.nominations.map(({ activeStake, validatorAddress }) => ({
        hotkey: validatorAddress,
        stake: new BigN(activeStake),
      })),
      subnetApr,
    );
  }, [compound, subnetApr]);

  const getSubnetStakingTokenName = useCreateGetSubnetStakingTokenName();

  const subnetToken = useMemo(() => {
    return getSubnetStakingTokenName(poolInfo.chain, poolInfo.metadata.subnetData?.netuid || 0);
  }, [getSubnetStakingTokenName, poolInfo.chain, poolInfo.metadata.subnetData?.netuid]);

  const [showDetail, setShowDetail] = useState(false);

  const toggleDetail = useCallback(() => {
    setShowDetail(old => !old);
  }, []);

  return (
    <MetaInfo hasBackgroundWrapper={true} labelColorScheme="gray" spaceSize="sm" style={styles.wrapper}>
      <TouchableOpacity
        style={[styles.header, showDetail ? undefined : styles.headerBottom]}
        activeOpacity={1}
        onPress={toggleDetail}>
        <Typography.Text style={styles.headerText}>Earning info</Typography.Text>
        <Button
          type="ghost"
          size="xs"
          icon={<Icon phosphorIcon={showDetail ? CaretUpIcon : CaretDownIcon} size="sm" iconColor={theme['gray-5']} />}
          onPress={toggleDetail}
        />
      </TouchableOpacity>
      {showDetail && (
        <MetaInfo
          labelColorScheme="gray"
          valueColorScheme="light"
          spaceSize="sm"
          labelFontWeight="regular"
          style={styles.infoContainer}>
          {!isSubnetStaking ? (
            <MetaInfo.Chain label={i18n.common.network} chain={poolInfo.chain} />
          ) : (
            <MetaInfo.Default label={'Subnet'}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.sizeXXS }}>
                <Logo size={24} isShowSubLogo={false} network={poolInfo.chain} shape={'circle'} token={subnetToken} />
                <Typography.Text style={{ color: theme.colorTextLight1 }}>
                  {poolInfo.metadata.shortName}
                </Typography.Text>
              </View>
            </MetaInfo.Default>
          )}

          {isBittensor ? (
            <MetaInfo.Default label={i18n.inputLabel.estimatedEarnings}>
              {/* A measured 0 shows as 0%; "—" only when there is no figure at all */}
              {positionApr === undefined
                ? '—'
                : isSubnetStaking
                ? (i18n.formatString(
                    i18n.bittensor.aprInAlpha,
                    formatNumber(positionApr * 100, 0, balanceFormatter),
                    poolInfo.metadata.subnetData?.subnetSymbol || '',
                  ) as string)
                : (i18n.formatString(
                    i18n.bittensor.aprInTao,
                    formatNumber(positionApr * 100, 0, balanceFormatter),
                  ) as string)}
            </MetaInfo.Default>
          ) : (
            totalApy !== undefined && (
              <MetaInfo.Number
                label={i18n.inputLabel.estimatedEarnings}
                valueColorSchema="even-odd"
                value={totalApy}
                suffix={'% per year'}
              />
            )
          )}
          {/*{poolInfo?.metadata.farmerCount !== undefined && (*/}
          {/*  <MetaInfo.Number label="Active nominators" value={poolInfo?.metadata.farmerCount} />*/}
          {/*)}*/}

          <MetaInfo.Number
            label={i18n.inputLabel.minimumStaked}
            value={poolInfo?.statistic?.earningThreshold.join || '0'}
            decimals={inputAsset?.decimals || 0}
            valueColorSchema="even-odd"
            suffix={inputAsset?.symbol}
          />
          {unstakePeriod !== undefined && (
            <MetaInfo.Default label={i18n.inputLabel.unstakingPeriod}>
              {/* A Bittensor unstake is an immediate swap; a root hold, when the chain sets one, lasts up to that long */}
              {isBittensor && unstakePeriod === 0
                ? i18n.bittensor.immediately
                : `${
                    poolInfo.type === YieldPoolType.LIQUID_STAKING ||
                    poolInfo.type === YieldPoolType.SUBNET_STAKING ||
                    isBittensor
                      ? 'Up to '
                      : ''
                  }${getEarningTimeText(unstakePeriod)}`}
            </MetaInfo.Default>
          )}
        </MetaInfo>
      )}
    </MetaInfo>
  );
};

export default EarningInfoPart;
