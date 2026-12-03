import { ConfirmationContent } from 'components/common/Confirmation';
import React, { useEffect } from 'react';
import { CommonTransactionInfo } from 'components/common/Confirmation/CommonTransactionInfo';
import { BaseTransactionConfirmationProps } from 'screens/Confirmations/variants/Transaction/variants/Base';
import { NotificationType, RequestUnbondingSubmit } from '@subwallet/extension-base/background/KoniTypes';
import { SubnetYieldLeaveParams } from '@subwallet/extension-base/types';
import useGetNativeTokenBasicInfo from 'hooks/useGetNativeTokenBasicInfo';
import MetaInfo from 'components/MetaInfo';
import i18n from 'utils/i18n/i18n';
import { useBuildAlertModalInfo } from 'hooks/modal/useAlertModal';
import { formatBalance } from 'utils/number';
import BigN from 'bignumber.js';

type Props = BaseTransactionConfirmationProps;

const UnbondTransactionConfirmation = ({ closeAlert, openAlert, transaction }: Props) => {
  const data = transaction.data as RequestUnbondingSubmit & Pick<SubnetYieldLeaveParams, 'expectedTao'>;
  const { decimals, symbol } = useGetNativeTokenBasicInfo(transaction.chain);
  const subnetSymbol = data.poolInfo?.metadata.subnetData?.subnetSymbol;
  const expectedTao = data.expectedTao;
  const networkFee = transaction.estimateFee?.value;
  const buildAlertModalInfo = useBuildAlertModalInfo();

  // A small Bittensor position can return less TAO than the transaction costs
  useEffect(() => {
    if (expectedTao === undefined || !networkFee || new BigN(expectedTao).gt(networkFee)) {
      return;
    }

    openAlert(
      buildAlertModalInfo(
        {
          title: i18n.warningTitle.payAttention,
          type: NotificationType.WARNING,
          content: i18n.formatString(
            i18n.bittensor.receiveNotMoreThanFeeWarning,
            formatBalance(expectedTao, decimals),
            symbol,
            formatBalance(networkFee, decimals),
          ) as string,
          okButton: {
            text: i18n.buttonTitles.iUnderstand,
            onPress: closeAlert,
          },
        },
        closeAlert,
      ),
    );
  }, [buildAlertModalInfo, closeAlert, decimals, expectedTao, networkFee, openAlert, symbol]);

  return (
    <ConfirmationContent isFullHeight isTransaction transaction={transaction}>
      <CommonTransactionInfo address={transaction.address} network={transaction.chain} />

      <MetaInfo hasBackgroundWrapper>
        <MetaInfo.Number
          decimals={decimals}
          label={i18n.inputLabel.unstakeAmount}
          suffix={subnetSymbol || symbol}
          value={data.amount}
        />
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

export default UnbondTransactionConfirmation;
