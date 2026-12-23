import React, { useMemo } from 'react';
import {
  ExtrinsicType,
  RequestBondingSubmit,
  RequestUnbondingSubmit,
} from '@subwallet/extension-base/background/KoniTypes';
import { SWTransactionResult } from '@subwallet/extension-base/services/transaction-service/types';
import { SubmitBittensorChangeValidatorStaking } from '@subwallet/extension-base/types';
import AlertBox from 'components/design-system-ui/alert-box/simple';
import i18n from 'utils/i18n/i18n';

interface Props {
  transaction: SWTransactionResult;
}

interface StakingFeeNote {
  title: string;
  description: string;
}

/**
 * The fee a Bittensor stake, unstake or validator change takes from the stake. The confirmation shows it last, under
 * the signer a proxy or a multisig adds, not between the transaction's details and that signer.
 */
const BittensorStakingFeeArea = ({ transaction }: Props) => {
  const note = useMemo((): StakingFeeNote | undefined => {
    switch (transaction.extrinsicType) {
      case ExtrinsicType.STAKING_BOND: {
        const fee = (transaction.data as RequestBondingSubmit).subnetData?.stakingFee;

        return fee
          ? {
              title: i18n.bittensor.taoStakingFee,
              description: i18n.formatString(i18n.bittensor.taoStakingFeeDeductedInfo, fee) as string,
            }
          : undefined;
      }

      case ExtrinsicType.STAKING_UNBOND: {
        const fee = (transaction.data as RequestUnbondingSubmit).stakingFee;

        return fee
          ? {
              title: i18n.bittensor.taoUnstakingFee,
              description: i18n.formatString(i18n.bittensor.taoUnstakingFeeDeductedInfo, fee) as string,
            }
          : undefined;
      }

      case ExtrinsicType.CHANGE_EARNING_VALIDATOR: {
        const fee = (transaction.data as SubmitBittensorChangeValidatorStaking).subnetData?.stakingFee;

        return fee
          ? {
              title: i18n.message.validatorChangeFeeTitle,
              description: i18n.formatString(i18n.message.validatorChangeFeeInfo, fee) as string,
            }
          : undefined;
      }

      default:
        return undefined;
    }
  }, [transaction.data, transaction.extrinsicType]);

  if (!note) {
    return null;
  }

  return <AlertBox description={note.description} title={note.title} type={'info'} />;
};

export default BittensorStakingFeeArea;
