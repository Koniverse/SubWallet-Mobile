import {
  ArrowsLeftRightIcon,
  ArrowSquareDownLeftIcon,
  ArrowSquareUpRightIcon,
  BellSimpleRingingIcon,
  BellSimpleSlashIcon,
  ChecksIcon,
  CoinsIcon,
  DatabaseIcon,
  DownloadSimpleIcon,
  GearIcon,
  GiftIcon,
  IconProps,
  InfoIcon,
  ListBulletsIcon,
  UserSwitchIcon,
} from 'phosphor-react-native';
import {
  _NotificationInfo,
  BridgeTransactionStatus,
  ClaimAvailBridgeNotificationMetadata,
  ClaimPolygonBridgeNotificationMetadata,
  MultisigApprovalNotificationMetadata,
  MultisigApprovalNotificationStatus,
  NotificationActionType,
  NotificationSetup,
  NotificationTab,
  ProcessNotificationMetadata,
  WithdrawClaimNotificationMetadata,
} from '@subwallet/extension-base/services/inapp-notification-service/interfaces';
import { useSubWalletTheme } from 'hooks/useSubWalletTheme';
import { useSelector } from 'react-redux';
import { RootState } from 'stores/index';
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchInappNotifications,
  getInappNotification,
  getIsClaimNotificationStatus,
  getPendingMultisigTxs,
  markAllReadNotification,
  switchReadNotificationStatus,
} from 'messaging/transaction';
import { GetNotificationParams, RequestSwitchStatusParams } from '@subwallet/extension-base/types/notification';
import { FlatListScreen } from 'components/FlatListScreen';
import { EmptyList } from 'components/EmptyList';
import i18n from 'utils/i18n/i18n';
import { ListRenderItemInfo } from '@shopify/flash-list';
import { NotificationItem } from 'components/Item/Notification/NotificationItem';
import { getTotalWidrawable, getYieldRewardTotal } from 'utils/notification';
import BigN from 'bignumber.js';
import { BN_ZERO } from 'utils/chainBalances';
import { isClaimedPosBridge } from '@subwallet/extension-base/services/balance-service/transfer/xcm/posBridge';
import { COMMON_CHAIN_SLUGS } from '@subwallet/chain-list';
import { AppModalContext } from 'providers/AppModalContext';
import { Button, Icon, PageIcon } from 'components/design-system-ui';
import { useNavigation } from '@react-navigation/native';
import { NotificationProps, RootNavigationProps } from 'routes/index';
import useChainChecker from 'hooks/chain/useChainChecker';
import { SwTab, TabItem } from 'components/design-system-ui/tab';
import { saveNotificationSetup } from 'messaging/settings';
import { FontSemiBold } from 'styles/sharedStyles';
import { NotificationDetailModal } from 'components/Modal/NotificationDetailModal';
import { Keyboard, StyleSheet, View } from 'react-native';
import { ThemeTypes } from 'styles/themes';
import { ALL_ACCOUNT_KEY } from '@subwallet/extension-base/constants';
import useGetChainSlugsByCurrentAccountProxy from 'hooks/chain/useGetChainSlugsByCurrentAccountProxy';
import { NOTI_MULTISIG_PENDINGTX_ID } from 'constants/localStorage';
import { mmkvStore } from 'utils/storage';
import { useToast } from 'react-native-toast-notifications';

export interface NotificationInfoItem extends _NotificationInfo {
  backgroundColor: string;
  leftIcon?: React.ElementType<IconProps>;
  disabled?: boolean;
}

export enum NotificationIconBackgroundColorMap {
  SEND = 'colorSuccess',
  RECEIVE = 'lime-7',
  WITHDRAW = 'blue-8',
  CLAIM = 'yellow-7',
  CLAIM_AVAIL_BRIDGE_ON_AVAIL = 'yellow-7', // temporary set
  CLAIM_AVAIL_BRIDGE_ON_ETHEREUM = 'yellow-7',
  CLAIM_POLYGON_BRIDGE = 'yellow-7',
  SWAP = 'blue-8',
  EARNING = 'blue-8',
  MULTISIG_APPROVAL = 'geekblue-9',
}

export const NotificationIconMap = {
  SEND: ArrowSquareUpRightIcon,
  RECEIVE: ArrowSquareDownLeftIcon,
  WITHDRAW: DownloadSimpleIcon,
  CLAIM: GiftIcon,
  CLAIM_AVAIL_BRIDGE_ON_AVAIL: CoinsIcon, // temporary set
  CLAIM_AVAIL_BRIDGE_ON_ETHEREUM: CoinsIcon,
  CLAIM_POLYGON_BRIDGE: CoinsIcon,
  SWAP: ArrowsLeftRightIcon,
  EARNING: DatabaseIcon,
  MULTISIG_APPROVAL: UserSwitchIcon,
};

export const Notification = ({ route: { params } }: NotificationProps) => {
  const navigation = useNavigation<RootNavigationProps>();
  const paramTransactionProcess = params?.transactionProcess;
  const paramTransactionProcessId = paramTransactionProcess?.processId;
  const theme = useSubWalletTheme().swThemes;
  const chainsByAccountType = useGetChainSlugsByCurrentAccountProxy();
  const { confirmModal, transactionProcessDetailModal } = useContext(AppModalContext);
  const { turnOnChain } = useChainChecker();
  const { notificationSetup } = useSelector((state: RootState) => state.settings);
  const { accounts, currentAccountProxy, isAllAccount } = useSelector((state: RootState) => state.accountState);
  const { earningRewards, poolInfoMap, yieldPositions } = useSelector((state: RootState) => state.earning);
  const { chainInfoMap, chainStateMap } = useSelector((state: RootState) => state.chainStore);

  const filterTabItems = useMemo<TabItem[]>(() => {
    return [
      {
        label: 'All',
        onPress: () => {},
        value: NotificationTab.ALL,
      },
      {
        label: 'Unread',
        onPress: () => {},
        value: NotificationTab.UNREAD,
      },
      {
        label: 'Read',
        onPress: () => {},
        value: NotificationTab.READ,
      },
      {
        label: i18n.multisig.tabLabel,
        onPress: () => {},
        value: NotificationTab.MULTISIG,
      },
    ];
  }, []);
  const [selectedFilterTab, setSelectedFilterTab] = useState<NotificationTab>(NotificationTab.ALL);
  const [viewDetailItem, setViewDetailItem] = useState<NotificationInfoItem | undefined>(undefined);
  // The confirm modal is global, so a pending popup must not land on the next screen.
  const activeChainModalTimerRef = useRef<NodeJS.Timeout>();
  const [notifications, setNotifications] = useState<_NotificationInfo[]>([]);
  const [currentProxyId] = useState<string | undefined>(currentAccountProxy?.id);
  const [loadingNotification, setLoadingNotification] = useState<boolean>(false);
  const [isTrigger, setTrigger] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [detailModalVisible, setDetailModalVisible] = useState<boolean>(false);
  // One status check at a time: a second tap while the first is in flight does nothing
  const checkingMultisigNotification = useRef(false);
  const { show, hideAll } = useToast();
  const styles = createStyleSheet(theme);

  const enableNotification = notificationSetup.isEnabled;
  const _onSelectType = (value: string) => {
    setSelectedFilterTab(value as NotificationTab);
  };

  const openNotificationSetting = useCallback(() => {
    navigation.navigate('NotificationSetting');
  }, [navigation]);

  const onEnableNotification = useCallback(() => {
    const newNotificationSetup: NotificationSetup = {
      ...notificationSetup,
      isEnabled: true,
    };
    setLoadingNotification(true);
    saveNotificationSetup(newNotificationSetup)
      .catch(console.error)
      .finally(() => {
        setLoadingNotification(false);
      });
    openNotificationSetting();
  }, [notificationSetup, openNotificationSetting]);

  // The store has no query for the Multisig tab: getIsTabRead() returns undefined for it,
  // so its `item.isRead === undefined` test never matches and the tab comes back empty.
  // Ask for the full list instead and let filterTabFunction below pick the multisig ones.
  const fetchTab = selectedFilterTab === NotificationTab.MULTISIG ? NotificationTab.ALL : selectedFilterTab;

  const notificationItems = useMemo((): NotificationInfoItem[] => {
    const filterTabFunction = (item: NotificationInfoItem) => {
      const isMultisigAction = item.actionType === NotificationActionType.MULTISIG_APPROVAL;

      if (selectedFilterTab === NotificationTab.MULTISIG) {
        return isMultisigAction;
      }

      if (selectedFilterTab === NotificationTab.ALL) {
        return true;
      } else if (selectedFilterTab === NotificationTab.UNREAD) {
        return !item.isRead;
      } else {
        return item.isRead;
      }
    };

    const sortByTimeFunc = (itemA: NotificationInfoItem, itemB: NotificationInfoItem) => {
      return itemB.time - itemA.time;
    };

    return notifications
      .map(item => {
        let { description, title } = item;

        // The background keeps a multisig notification once you approve or the tx settles, and marks its status
        if (item.actionType === NotificationActionType.MULTISIG_APPROVAL) {
          const { status } = item.metadata as MultisigApprovalNotificationMetadata;
          const accountPrefix = item.title.match(/^\[.*\]\s*/)?.[0] || '';

          if (status === MultisigApprovalNotificationStatus.APPROVED) {
            title = accountPrefix + i18n.notification.multisigTxApprovedTitle;
            description = i18n.notification.multisigTxApprovedContent;
          } else if (status === MultisigApprovalNotificationStatus.RESOLVED) {
            title = accountPrefix + i18n.notification.multisigTxNoLongerPendingTitle;
            description = i18n.notification.multisigTxNoLongerPendingContent;
          }
        }

        return {
          id: item.id,
          title,
          description,
          address: item.address,
          time: item.time,
          extrinsicType: item.extrinsicType,
          isRead: item.isRead,
          actionType: item.actionType,
          backgroundColor: theme[NotificationIconBackgroundColorMap[item.actionType]],
          leftIcon: NotificationIconMap[item.actionType],
          metadata: item.metadata,
          proxyId: item.proxyId,
        };
      })
      .filter(filterTabFunction)
      .sort(sortByTimeFunc);
  }, [notifications, selectedFilterTab, theme]);

  const onPressMore = useCallback((item: NotificationInfoItem) => {
    return () => {
      Keyboard.dismiss();
      setTimeout(() => setViewDetailItem(item), 300);
      setDetailModalVisible(true);
    };
  }, []);

  const onPressBack = useCallback(() => {
    navigation.goBack();
  }, [navigation]);

  const showActiveChainModal = useCallback(
    (
      chainSlug: string,
      action: NotificationActionType.WITHDRAW | NotificationActionType.CLAIM | NotificationActionType.MULTISIG_APPROVAL,
    ) => {
      const chainInfo = chainInfoMap[chainSlug];
      const networkName = chainInfo?.name || chainSlug;
      const actionText = action === NotificationActionType.WITHDRAW ? 'withdrawing' : 'claiming';
      const content =
        action === NotificationActionType.MULTISIG_APPROVAL
          ? (i18n.formatString(i18n.notification.enableNetworkToViewMultisigTx, networkName) as string)
          : `${networkName} network is currently disabled. Enable the network and then re-click the notification to start ${actionText} your funds`;

      clearTimeout(activeChainModalTimerRef.current);
      activeChainModalTimerRef.current = setTimeout(() => {
        confirmModal.setConfirmModal({
          visible: true,
          completeBtnTitle: i18n.buttonTitles.enable,
          message: content,
          title: i18n.common.enableChain,
          onCancelModal: () => {
            setViewDetailItem(undefined);
            confirmModal.hideConfirmModal();
          },
          onCompleteModal: () => {
            turnOnChain(chainSlug);
            setTimeout(() => {
              setViewDetailItem(undefined);
              confirmModal.hideConfirmModal();
            }, 300);
          },
          messageIcon: chainSlug,
        });
      }, 700);
    },
    [chainInfoMap, confirmModal, turnOnChain],
  );

  const showWarningModal = useCallback(
    (action: string) => {
      confirmModal.setConfirmModal({
        title: `You’ve ${action} tokens`,
        message: `You’ve already ${action} your tokens. Check for unread notifications to stay updated on any important`,
        isShowCancelButton: false,
        completeBtnTitle: i18n.buttonTitles.iUnderstand,
        visible: true,
        onCompleteModal: () => {
          setViewDetailItem(undefined);
          confirmModal.hideConfirmModal();
        },
        customIcon: <PageIcon icon={InfoIcon} color={theme.colorInfo} />,
        onCancelModal: () => {
          setViewDetailItem(undefined);
          confirmModal.hideConfirmModal();
        },
      });
    },
    [confirmModal, theme.colorInfo],
  );

  const showMultisigStatusModal = useCallback(
    (status: MultisigApprovalNotificationStatus) => {
      const isApproved = status === MultisigApprovalNotificationStatus.APPROVED;

      // Same delay as showActiveChainModal: the detail modal may still be closing, and the confirm modal is global
      clearTimeout(activeChainModalTimerRef.current);
      activeChainModalTimerRef.current = setTimeout(() => {
        confirmModal.setConfirmModal({
          visible: true,
          title: isApproved
            ? i18n.notification.multisigTxApprovedTitle
            : i18n.notification.multisigTxNoLongerPendingTitle,
          message: isApproved
            ? i18n.notification.multisigTxApprovedContent
            : i18n.notification.multisigTxNoLongerPendingContent,
          isShowCancelButton: false,
          completeBtnTitle: i18n.buttonTitles.iUnderstand,
          onCompleteModal: () => {
            setViewDetailItem(undefined);
            confirmModal.hideConfirmModal();
          },
          onCancelModal: () => {
            setViewDetailItem(undefined);
            confirmModal.hideConfirmModal();
          },
          customIcon: <PageIcon icon={InfoIcon} color={theme.colorInfo} />,
        });
      }, 700);
    },
    [confirmModal, theme.colorInfo],
  );

  const onPressMultisigNotification = useCallback(
    async (item: NotificationInfoItem) => {
      if (checkingMultisigNotification.current) {
        return;
      }

      checkingMultisigNotification.current = true;

      const showUnavailable = () => {
        hideAll();
        show(i18n.notification.multisigTxStatusUnavailable, { type: 'warning' });
      };

      try {
        // Re-read it: the list may predate an approval or the tx settling
        const notification = await getInappNotification(item.id);

        if (!notification) {
          showUnavailable();

          return;
        }

        setNotifications(prev => prev.map(value => (value.id === notification.id ? notification : value)));

        const metadata = notification.metadata as MultisigApprovalNotificationMetadata;

        if (!metadata.status) {
          if (!chainStateMap[metadata.chain]?.active) {
            showActiveChainModal(metadata.chain, NotificationActionType.MULTISIG_APPROVAL);

            return;
          }

          // Read the background cache; an absent tx does not prove it was executed or cancelled
          const pendingTxs = await getPendingMultisigTxs({
            chain: metadata.chain,
            multisigAddress: metadata.multisigAddress,
          });

          if (!pendingTxs.some(tx => tx.id === metadata.multisigKey)) {
            showUnavailable();

            return;
          }
        }

        if (!notification.isRead) {
          await switchReadNotificationStatus({ id: notification.id, isRead: false });
          setNotifications(prev => prev.map(value => (value.id === notification.id ? { ...value, isRead: true } : value)));
          setTrigger(value => !value);
        }

        if (metadata.status) {
          showMultisigStatusModal(metadata.status);
        } else {
          // Pending multisig transactions are listed on the History screen's Multisig
          // tab; hand the id over so History can open this exact one.
          mmkvStore.set(NOTI_MULTISIG_PENDINGTX_ID, notification.id);
          navigation.navigate('History', {});
        }
      } catch (error) {
        console.error(error);
        showUnavailable();
      } finally {
        checkingMultisigNotification.current = false;
      }
    },
    [chainStateMap, hideAll, navigation, show, showActiveChainModal, showMultisigStatusModal],
  );

  const onPressItem = useCallback(
    (item: NotificationInfoItem) => {
      return () => {
        Keyboard.dismiss();
        const slug = (item.metadata as WithdrawClaimNotificationMetadata).stakingSlug;
        // Read the clock here instead of keeping it in state: a ticking state value
        // re-rendered the whole screen (and rebuilt renderItem) once a second.
        const totalWithdrawable = getTotalWidrawable(
          slug,
          poolInfoMap,
          yieldPositions,
          currentAccountProxy,
          isAllAccount,
          chainsByAccountType,
          Date.now(),
        );
        const switchStatusParams: RequestSwitchStatusParams = {
          id: item.id,
          isRead: false,
        };

        // Check chain active status before navigate
        switch (item.actionType) {
          case NotificationActionType.WITHDRAW: {
            const metadata = item.metadata as WithdrawClaimNotificationMetadata;

            const chainSlug = metadata.stakingSlug.split('___')[2];
            if (chainStateMap[chainSlug]?.active) {
              break;
            } else {
              showActiveChainModal(chainSlug, item.actionType);

              return;
            }
          }
        }

        // Check data available before navigate
        switch (item.actionType) {
          case NotificationActionType.WITHDRAW: {
            if (totalWithdrawable && BigN(totalWithdrawable).gt(BN_ZERO)) {
              const metadata = item.metadata as WithdrawClaimNotificationMetadata;

              switchReadNotificationStatus(switchStatusParams)
                .then(() => {
                  navigation.navigate('Drawer', {
                    screen: 'TransactionAction',
                    params: {
                      screen: 'Withdraw',
                      params: {
                        slug: metadata.stakingSlug,
                        chain: metadata.stakingSlug.split('___')[2],
                        from: item.address,
                      },
                    },
                  });
                })
                .catch(console.error);
            } else {
              showWarningModal('withdrawn');
            }

            break;
          }

          case NotificationActionType.CLAIM: {
            const unclaimedReward = getYieldRewardTotal(
              slug,
              earningRewards,
              poolInfoMap,
              accounts,
              isAllAccount,
              currentAccountProxy,
              chainsByAccountType,
            );
            const metadata = item.metadata as WithdrawClaimNotificationMetadata;
            const chainSlug = metadata.stakingSlug.split('___')[2];

            if (unclaimedReward && BigN(unclaimedReward).gt(BN_ZERO)) {
              switchReadNotificationStatus(switchStatusParams)
                .then(() => {
                  navigation.navigate('Drawer', {
                    screen: 'TransactionAction',
                    params: {
                      screen: 'ClaimReward',
                      params: {
                        slug: metadata.stakingSlug,
                        chain: chainSlug,
                        from: item.address,
                      },
                    },
                  });
                })
                .catch(console.error);
            } else {
              if (chainStateMap[chainSlug]?.active) {
                showWarningModal('claimed');
              } else {
                showActiveChainModal(chainSlug, item.actionType);

                return;
              }
            }

            break;
          }

          case NotificationActionType.CLAIM_POLYGON_BRIDGE: {
            const handleClaimPolygonBridge = async () => {
              try {
                const metadata = item.metadata as ClaimPolygonBridgeNotificationMetadata;
                let isClaimed = false;

                if (metadata.bridgeType === 'POS') {
                  const isTestnet = metadata.chainSlug === COMMON_CHAIN_SLUGS.ETHEREUM_SEPOLIA;

                  isClaimed = (await isClaimedPosBridge(metadata._id, metadata.userAddress, isTestnet)) || false;
                } else {
                  isClaimed = await getIsClaimNotificationStatus({
                    chainslug: metadata.chainSlug,
                    counter: metadata.counter ?? 0,
                    sourceNetwork: metadata.sourceNetwork ?? 0,
                  });
                }

                if (!isClaimed) {
                  await switchReadNotificationStatus(switchStatusParams);
                  navigation.navigate('Drawer', {
                    screen: 'TransactionAction',
                    params: {
                      screen: 'ClaimBridge',
                      params: {
                        chain: metadata.chainSlug,
                        asset: metadata.tokenSlug,
                        notificationId: item.id,
                        from: item.address,
                      },
                    },
                  });
                } else {
                  showWarningModal('claimed');
                }
              } catch (error) {
                console.error(error);
              }
            };

            handleClaimPolygonBridge().catch(err => {
              console.error('Error:', err);
            });
            break;
          }

          case NotificationActionType.CLAIM_AVAIL_BRIDGE_ON_ETHEREUM:
          case NotificationActionType.CLAIM_AVAIL_BRIDGE_ON_AVAIL: {
            const metadata = item.metadata as ClaimAvailBridgeNotificationMetadata;

            if (metadata.status === BridgeTransactionStatus.READY_TO_CLAIM) {
              switchReadNotificationStatus(switchStatusParams)
                .then(() => {
                  navigation.navigate('Drawer', {
                    screen: 'TransactionAction',
                    params: {
                      screen: 'ClaimBridge',
                      params: {
                        chain: metadata.chainSlug,
                        asset: metadata.tokenSlug,
                        notificationId: item.id,
                        from: item.address,
                      },
                    },
                  });
                })
                .catch(console.error);
            } else {
              showWarningModal('claimed');
            }

            break;
          }
          case NotificationActionType.EARNING:

          // eslint-disable-next-line no-fallthrough
          case NotificationActionType.SWAP: {
            const metadata = item.metadata as ProcessNotificationMetadata;

            transactionProcessDetailModal.setTransactionProcessDetailModalState({
              visible: true,
              transactionProcessId: metadata.processId,
            });

            break;
          }

          case NotificationActionType.MULTISIG_APPROVAL: {
            // Marks it read itself, and only once its status is known
            onPressMultisigNotification(item).catch(console.error);

            return;
          }
        }

        if (!item.isRead) {
          switchReadNotificationStatus(item)
            .catch(console.error)
            .finally(() => {
              setNotifications(prev => prev.map(n => n.id === item.id ? { ...n, isRead: true } : n));
            });
        }
      };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      accounts,
      chainStateMap,
      chainsByAccountType,
      currentAccountProxy,
      earningRewards,
      isAllAccount,
      isTrigger,
      navigation,
      onPressMultisigNotification,
      poolInfoMap,
      showActiveChainModal,
      showWarningModal,
      yieldPositions,
    ],
  );

  // On the Multisig tab, "mark all read" should only touch multisig notifications.
  const excludeNotificationIds = useMemo(() => {
    if (selectedFilterTab !== NotificationTab.MULTISIG) {
      return [];
    }

    return notifications
      .filter(item => item.actionType !== NotificationActionType.MULTISIG_APPROVAL)
      .map(item => item.id);
  }, [notifications, selectedFilterTab]);

  const markAllRead = useCallback(() => {
    markAllReadNotification({
      proxyId: currentProxyId || ALL_ACCOUNT_KEY,
      excludeNotificationIds,
    }).catch(console.error);

    setLoading(true);
    fetchInappNotifications({
      proxyId: currentProxyId,
      notificationTab: fetchTab,
    } as GetNotificationParams)
      .then(rs => {
        setNotifications(rs);
        setTimeout(() => setLoading(false), 300);
      })
      .catch(console.error);
  }, [currentProxyId, excludeNotificationIds, fetchTab]);

  const renderItem = useCallback(
    ({ item }: ListRenderItemInfo<NotificationInfoItem>) => {
      return (
        <NotificationItem
          actionType={item.actionType}
          address={item.address}
          backgroundColor={item.backgroundColor}
          description={item.description}
          extrinsicType={item.extrinsicType}
          id={item.id}
          isRead={item.isRead}
          key={item.id}
          leftIcon={item.leftIcon}
          metadata={item.metadata}
          onPress={onPressItem(item)}
          onPressMoreBtn={onPressMore(item)}
          proxyId={item.proxyId}
          time={item.time}
          title={item.title}
        />
      );
    },
    [onPressItem, onPressMore],
  );

  const searchFunction = useCallback((items: NotificationInfoItem[], searchString: string) => {
    const searchTextLowerCase = searchString.toLowerCase();

    return items.filter(item => item.title?.toLowerCase().includes(searchTextLowerCase));
  }, []);

  const renderEmptyList = () => {
    return (
      <EmptyList icon={ListBulletsIcon} title={'No notifications yet'} message={'Your notifications will appear here'} />
    );
  };

  const renderEnableNotifications = useCallback(() => {
    return (
      <EmptyList
        icon={BellSimpleSlashIcon}
        title={'Notifications are disabled'}
        message={'Enable notifications now to not miss anything!'}
        addBtnLabel={'Enable notifications'}
        iconButton={BellSimpleRingingIcon}
        onPressAddBtn={onEnableNotification}
        addBtnLoading={loadingNotification}
      />
    );
  }, [loadingNotification, onEnableNotification]);

  useEffect(() => {
    setLoading(true);
    fetchInappNotifications({
      proxyId: currentProxyId,
      notificationTab: fetchTab,
    } as GetNotificationParams)
      .then(rs => {
        setNotifications(rs);
        setTimeout(() => setLoading(false), 300);
      })
      .catch(console.error);
  }, [currentProxyId, isAllAccount, isTrigger, fetchTab]);

  useEffect(() => {
    return () => clearTimeout(activeChainModalTimerRef.current);
  }, []);

  useEffect(() => {
    // todo: may have more conditions
    if (paramTransactionProcessId) {
      Keyboard.dismiss();
      setTimeout(() => {
        transactionProcessDetailModal.setTransactionProcessDetailModalState({
          visible: true,
          transactionProcessId: paramTransactionProcessId,
        });
      }, 300);
    }
    // need paramTransactionProcess?.triggerTime to re-run this useEffect
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramTransactionProcessId, paramTransactionProcess?.triggerTime]);

  const renderBeforeList = useCallback(() => {
    return (
      <View style={styles.beforeListWrapperStyle}>
        <SwTab
          containerStyle={styles.tabContainerStyle}
          tabs={filterTabItems}
          onSelectType={_onSelectType}
          selectedValue={selectedFilterTab}
          itemStyle={styles.tabItemStyle}
          selectedStyle={styles.tabSelectedStyle}
          textStyle={styles.tabTextStyle}
          selectedTextStyle={styles.tabTextSelectedStyle}
          isShowDivider={true}
        />
        {selectedFilterTab !== NotificationTab.READ && (
          <Button
            icon={
              <Icon
                phosphorIcon={ChecksIcon}
                size={'sm'}
                iconColor={!enableNotification ? theme.colorTextLight4 : theme.colorWhite}
              />
            }
            type={'ghost'}
            size={'xs'}
            disabled={!enableNotification}
            onPress={markAllRead}
            style={styles.markAllReadBtnStyle}
          />
        )}
      </View>
    );
  }, [
    enableNotification,
    filterTabItems,
    markAllRead,
    selectedFilterTab,
    styles.beforeListWrapperStyle,
    styles.markAllReadBtnStyle,
    styles.tabContainerStyle,
    styles.tabItemStyle,
    styles.tabSelectedStyle,
    styles.tabTextSelectedStyle,
    styles.tabTextStyle,
    theme.colorTextLight4,
    theme.colorWhite,
  ]);

  return (
    <>
      <FlatListScreen
        style={{ flex: 1 }}
        beforeListItem={renderBeforeList()}
        items={notificationItems}
        renderListEmptyComponent={renderEmptyList}
        title={'Notifications'}
        renderItem={renderItem}
        placeholder={'Search notification'}
        loading={loading}
        autoFocus={!paramTransactionProcessId}
        isShowMainHeader={false}
        onPressBack={onPressBack}
        searchFunction={searchFunction}
        isShowCustomContent={!enableNotification}
        renderCustomContent={renderEnableNotifications}
        extraData={JSON.stringify(viewDetailItem)}
        rightIconOption={{ icon: GearIcon, onPress: openNotificationSetting }}
        flatListStyle={{
          paddingHorizontal: theme.padding,
          paddingBottom: theme.paddingXS,
        }}
      />

      {viewDetailItem && detailModalVisible && (
        <NotificationDetailModal
          isTrigger={isTrigger}
          notificationItem={viewDetailItem}
          onPressAction={onPressItem(viewDetailItem)}
          setNotifications={setNotifications}
          setTrigger={setTrigger}
          modalVisible={detailModalVisible}
          setModalVisible={setDetailModalVisible}
          onCancel={() => setViewDetailItem(undefined)}
        />
      )}
    </>
  );
};

function createStyleSheet(theme: ThemeTypes) {
  return StyleSheet.create({
    tabContainerStyle: {
      backgroundColor: 'transparent',
      marginBottom: theme.sizeXXS,
      paddingHorizontal: theme.paddingSM,
      marginTop: theme.size,
    },
    beforeListWrapperStyle: {
      flexDirection: 'row',
      width: '100%',
      justifyContent: 'space-between',
      alignItems: 'flex-end',
    },
    tabItemStyle: {
      backgroundColor: 'transparent',
      flex: undefined,
      height: 20,
      paddingHorizontal: theme.paddingXS,
    },
    tabSelectedStyle: { backgroundColor: 'transparent' },
    tabTextStyle: {
      fontSize: theme.fontSize,
      lineHeight: theme.fontSize * theme.lineHeight,
      color: theme.colorTextTertiary,
      ...FontSemiBold,
    },
    tabTextSelectedStyle: { color: theme.colorWhite },
    markAllReadBtnStyle: { marginRight: theme.margin },
  });
}
