import { ConfirmationContent } from 'components/common/Confirmation';
import React, { useMemo } from 'react';
import { CommonTransactionInfo } from 'components/common/Confirmation/CommonTransactionInfo';
import { BaseTransactionConfirmationProps } from 'screens/Confirmations/variants/Transaction/variants/Base';
import { RequestBondingSubmit, StakingType } from '@subwallet/extension-base/background/KoniTypes';
import useGetNativeTokenBasicInfo from 'hooks/useGetNativeTokenBasicInfo';
import MetaInfo from 'components/MetaInfo';
import i18n from 'utils/i18n/i18n';
import { getValidatorLabel } from '@subwallet/extension-base/koni/api/staking/bonding/utils';
import useGetChainPrefixBySlug from 'hooks/chain/useGetChainPrefixBySlug';

type Props = BaseTransactionConfirmationProps;

// todo: i18n AlertBox
const BondTransactionConfirmation = ({ transaction }: Props) => {
  const data = transaction.data as RequestBondingSubmit;
  const handleValidatorLabel = useMemo(() => {
    return getValidatorLabel(transaction.chain);
  }, [transaction.chain]);
  const networkPrefix = useGetChainPrefixBySlug(transaction.chain);
  const { decimals, symbol } = useGetNativeTokenBasicInfo(transaction.chain);
  const addressList = data.selectedValidators.map(validator => validator.address);


  return (
    <ConfirmationContent isFullHeight isTransaction transaction={transaction}>
      <CommonTransactionInfo address={transaction.address} network={transaction.chain} />

      <MetaInfo hasBackgroundWrapper>
        <MetaInfo.AccountGroup
          addresses={addressList}
          content={`${data.selectedValidators.length} selected ${handleValidatorLabel.toLowerCase()}`}
          label={data.type === StakingType.POOLED ? i18n.inputLabel.pool : handleValidatorLabel}
          identPrefix={networkPrefix}
        />

        <MetaInfo.Number decimals={decimals} label={i18n.inputLabel.amount} suffix={symbol} value={data.amount} />
        {/* Once wrapped, the fee that gets paid belongs to the wrapping extrinsic. */}
        {!transaction.wrappingStatus && (
          <MetaInfo.Number
            decimals={decimals}
            label={i18n.inputLabel.networkFee}
            suffix={symbol}
            value={transaction.estimateFee?.value || 0}
          />
        )}
      </MetaInfo>
    </ConfirmationContent>
  );
};

export default BondTransactionConfirmation;
