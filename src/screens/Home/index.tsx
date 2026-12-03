import React, { ComponentType, JSX, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { BottomTabBarButtonProps, createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import EarningScreen from 'screens/Home/Earning';
import { Platform, StyleSheet, TouchableOpacity, View } from 'react-native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ApertureIcon, GlobeIcon, ParachuteIcon, VaultIcon, WalletIcon } from 'phosphor-react-native';
import { FontMedium } from 'styles/sharedStyles';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BOTTOM_BAR_HEIGHT, deviceWidth } from 'constants/index';
import { ColorMap } from 'styles/color';
import useCheckEmptyAccounts from 'hooks/useCheckEmptyAccounts';
import { BrowserScreen } from 'screens/Home/Browser';
import { HomeStackParamList } from 'routes/home';
import NFTStackScreen from 'screens/Home/NFT/NFTStackScreen';
import RequestCreateMasterPasswordModal from 'screens/MasterPassword/RequestCreateMasterPasswordModal';
import { useDispatch, useSelector } from 'react-redux';
import { RootState } from 'stores/index';
import { ActivityIndicator } from 'components/design-system-ui';
import { useSubWalletTheme } from 'hooks/useSubWalletTheme';
import { createDrawerNavigator, DrawerContentComponentProps } from '@react-navigation/drawer';
import { WrapperParamList } from 'routes/wrapper';
import { Settings } from 'screens/Settings';
import i18n from 'utils/i18n/i18n';
import { RootStackParamList } from 'routes/index';
import { handleTriggerDeeplinkAfterLogin } from 'utils/deeplink';
import { isHandleDeeplinkPromise, setIsHandleDeeplinkPromise } from '../../App';
import { useShowBuyToken } from 'hooks/static-content/useShowBuyToken';
import { mmkvStore } from 'utils/storage';
import { GeneralTermModal } from 'components/Modal/GeneralTermModal';
import { TermAndCondition } from 'constants/termAndCondition';
import { RemindBackupModal } from 'components/Modal/RemindBackupModal';
import { ALL_ACCOUNT_KEY, UPGRADE_DUPLICATE_ACCOUNT_NAME } from '@subwallet/extension-base/constants';
import { StackActions, useIsFocused } from '@react-navigation/native';
import { updateMktCampaignStatus } from 'stores/AppState';
import { MissionPoolsByTabview } from 'screens/Home/Browser/MissionPool';
import { computeStatus } from 'utils/missionPools';
import { MissionPoolType } from 'screens/Home/Browser/MissionPool/predefined';
import withPageWrapper from 'components/pageWrapper';
import { NoticeModal } from 'components/Modal/NoticeModal';
import { RemindDuplicateAccountNameModal } from 'components/Modal/RemindDuplicateAccountNameModal';
import { getValueLocalStorageWS } from 'messaging/database';
import { noop } from 'utils/function';
import { WebRunnerContext } from 'providers/contexts';
import { saveAllowOneSign, saveOSConfig } from 'messaging/settings';
import DeviceInfo from 'react-native-device-info';
import FloatingBubble from 'components/FloatingBubble';
import { StepStatus } from '@subwallet/extension-base/types';
import { LockTimeout } from 'stores/types';
import { TokensScreen } from './Tokens';
import { Welcome } from 'screens/Home/Welcome.tsx';

interface tabbarIconColor {
  color: string;
}

const tokenTabBarIcon = ({ color }: tabbarIconColor) => {
  return <WalletIcon size={24} color={color} weight={'fill'} />;
};
const nftTabBarIcon = ({ color }: tabbarIconColor) => {
  return <ApertureIcon size={24} color={color} weight={'fill'} />;
};
const missionPoolTabBarIcon = ({ color }: tabbarIconColor) => {
  return <ParachuteIcon size={24} color={color} weight={'fill'} />;
};
const earningTabBarIcon = ({ color }: tabbarIconColor) => {
  return <VaultIcon size={24} color={color} weight={'fill'} />;
};
const browserTabBarIcon = ({ color }: tabbarIconColor) => {
  return <GlobeIcon size={24} color={color} weight={'fill'} />;
};
const getSettingsContent = (props: DrawerContentComponentProps) => {
  return <Settings {...props} />;
};

const MissionPoolScreen = (props: JSX.IntrinsicAttributes) => {
  return withPageWrapper(MissionPoolsByTabview as ComponentType, ['missionPool'])(props);
};

const MainScreen = () => {
  const Tab = createBottomTabNavigator<HomeStackParamList>();
  const insets = useSafeAreaInsets();
  const theme = useSubWalletTheme().swThemes;
  const { isShowBuyToken } = useShowBuyToken();
  const tabbarButtonStyle = (props: BottomTabBarButtonProps) => {
    let customStyle = {
      flexDirection: 'column',
    };
    if (props.accessibilityState?.selected) {
      customStyle = {
        ...customStyle,
        // @ts-ignore
        borderTopWidth: 2,
        borderTopColor: 'transparent',
        marginTop: -2,
      };
    }
    // @ts-ignore
    props.style = [[...props.style], customStyle];
    // @ts-ignore
    return <TouchableOpacity {...props} activeOpacity={1} />;
  };
  const storedLiveMissionPools = useMemo(() => {
    try {
      const result = JSON.parse(mmkvStore.getString('storedLiveMissionPools') || '[]');
      return result;
    } catch (e) {
      return [];
    }
  }, []);
  const [missionPoolIds, setMissionPoolIds] = useState<number[]>(storedLiveMissionPools);

  const { missions } = useSelector((state: RootState) => state.missionPool);
  const activeMissionPool = useMemo(() => {
    const computedMission =
      missions && missions.length
        ? missions.map(item => {
            return {
              ...item,
              status: computeStatus(item),
            };
          })
        : [];

    return computedMission.filter(item => item.status === MissionPoolType.LIVE);
  }, [missions]);

  const activeMissionPoolNumb = useMemo(() => {
    return activeMissionPool.map(item => item.id).filter(i => !missionPoolIds.includes(i)).length;
  }, [activeMissionPool, missionPoolIds]);

  return (
    <Tab.Navigator
      id="MainTabs"
      initialRouteName={'Tokens'}
      screenOptions={{
        headerShown: false,
        tabBarButton: tabbarButtonStyle,
        tabBarIconStyle: {
          marginTop: 10,
        },
        tabBarLabelStyle: {
          paddingTop: 2,
          paddingBottom: insets.bottom,
          fontSize: 10,
          lineHeight: 18,
          ...FontMedium,
        },
        tabBarStyle: {
          paddingTop: 0,
          paddingBottom: 0,
          backgroundColor: theme.colorBgSecondary,
          borderTopWidth: 1,
          paddingLeft: 16,
          paddingRight: 16,
          borderTopColor: theme.colorBgBorder,
          height: BOTTOM_BAR_HEIGHT + insets.bottom,
        },
        tabBarActiveTintColor: ColorMap.light,
        tabBarInactiveTintColor: '#777777',
      }}
    >
      <Tab.Screen
        name={'Tokens'}
        component={TokensScreen}
        options={{
          tabBarLabel: i18n.tabName.tokens,
          tabBarIcon: tokenTabBarIcon,
          freezeOnBlur: true,
        }}
      />
      <Tab.Screen
        name={'NFTs'}
        component={NFTStackScreen}
        options={{
          tabBarLabel: i18n.tabName.nfts,
          tabBarHideOnKeyboard: Platform.OS === 'android',
          tabBarIcon: nftTabBarIcon,
        }}
      />
      <Tab.Screen
        name={'Earning'}
        component={EarningScreen}
        listeners={({ navigation: tabNavigation, route }) => ({
          tabPress: () => {
            const routeState = tabNavigation.getState().routes.find(item => item.key === route.key)?.state;

            if (routeState?.type === 'stack') {
              tabNavigation.dispatch({
                ...StackActions.popToTop(),
                target: routeState.key,
              });
            }
          },
        })}
        options={{
          tabBarLabel: i18n.tabName.earning,
          tabBarHideOnKeyboard: Platform.OS === 'android',
          tabBarIcon: earningTabBarIcon,
        }}
      />
      {isShowBuyToken && (
        <Tab.Screen
          name={'Browser'}
          component={BrowserScreen}
          options={{
            tabBarLabel: i18n.tabName.browser,
            tabBarIcon: browserTabBarIcon,
          }}
        />
      )}
      {isShowBuyToken && (
        <Tab.Screen
          name={'MissionPools'}
          initialParams={{ type: 'all' }}
          listeners={() => ({
            tabPress: () => {
              const missionPoolActiveIds = activeMissionPool.map(item => item.id);
              setMissionPoolIds(missionPoolActiveIds);
              mmkvStore.set('storedLiveMissionPools', JSON.stringify(missionPoolActiveIds));
            },
          })}
          component={MissionPoolScreen}
          options={{
            tabBarLabel: 'Missions',
            tabBarHideOnKeyboard: Platform.OS === 'android',
            tabBarIcon: missionPoolTabBarIcon,
            tabBarBadge: activeMissionPoolNumb === 0 ? undefined : activeMissionPoolNumb,
            tabBarBadgeStyle: {
              top: Platform.OS === 'ios' ? 0 : 9,
              minWidth: 14,
              maxHeight: 14,
              borderRadius: 7,
              fontSize: 10,
              lineHeight: 13,
              alignSelf: undefined,
              backgroundColor: theme.colorError,
            },
          }}
        />
      )}
    </Tab.Navigator>
  );
}

const Wrapper = () => {
  const isEmptyAccounts = useCheckEmptyAccounts();
  const Drawer = createDrawerNavigator<WrapperParamList>();
  return (
    <Drawer.Navigator
      id="HomeDrawer"
      drawerContent={getSettingsContent}
      screenOptions={{
        drawerStyle: {
          width: deviceWidth,
        },
        drawerType: 'front',
        swipeEnabled: false,
      }}>
      {isEmptyAccounts ? (
        <Drawer.Screen name="FirstScreen" component={Welcome} options={{ headerShown: false }} />
      ) : (
        <Drawer.Screen name="Main" component={MainScreen} options={{ headerShown: false }} />
      )}
    </Drawer.Navigator>
  );
};
interface Props {
  navigation: NativeStackNavigationProp<RootStackParamList>;
}

export enum AppNavigatorDeepLinkStatus {
  AVAILABLE = 'available',
  BLOCK = 'block',
  RESET = 'reset',
}

let isShowCampaignModal = false;
export const isShowRemindBackupModal = { current: false };

export function setIsShowRemindBackupModal(value: boolean) {
  isShowRemindBackupModal.current = value;
}

export const Home = ({ navigation }: Props) => {
  const isEmptyAccounts = useCheckEmptyAccounts();
  const { hasMasterPassword, isReady, isLocked, accounts } = useSelector((state: RootState) => state.accountState);
  const { isAcknowledgedUnifiedAccountMigration, isUnifiedAccountMigrationInProgress } = useSelector(
    (state: RootState) => state.settings,
  );
  // Both flags above arrive from the web runner's settings subscription and are simply absent from
  // the slice's initialState, so until that first payload lands they read as undefined - which is
  // indistinguishable from "the user has never acknowledged the migration". Not the slice's
  // reduxStatus: the settings slice is persisted, so that is READY from the previous session as soon
  // as the store rehydrates, and the auth-url and app-settings updates set it too.
  const isSettingsReady = useSelector((state: RootState) => state.appState.isUiSettingsLoaded);
  const { timeAutoLock } = useSelector((state: RootState) => state.mobileSettings);
  const aliveProcessMap = useSelector((state: RootState) => state.requestState.aliveProcess);
  const { currentRoute } = useSelector((state: RootState) => state.settings);
  const [isLoading, setLoading] = useState(true);
  const [generalTermVisible, setGeneralTermVisible] = useState<boolean>(false);
  const appNavigatorDeepLinkStatus = useRef<AppNavigatorDeepLinkStatus>(AppNavigatorDeepLinkStatus.AVAILABLE);
  const isOpenGeneralTermFirstTime = mmkvStore.getBoolean('isOpenGeneralTermFirstTime');
  const language = useSelector((state: RootState) => state.settings.language);
  mmkvStore.set('generalTermContent', TermAndCondition[language as 'en' | 'vi' | 'zh' | 'ru' | 'ja']);
  const storedRemindBackupTimeout = mmkvStore.getNumber('storedRemindBackupTimeout');
  const lastTimeLogin = mmkvStore.getNumber('lastTimeLogin');
  const [modalVisible, setModalVisible] = useState<boolean>(false);
  const [noticeModalVisible, setNoticeModalVisible] = useState<boolean>(false);
  const [duplicateModalVisible, setDuplicateModalVisible] = useState<boolean>(false);
  const isOpenedNoticeModal = mmkvStore.getBoolean('isOpenedNoticeModal');
  const { isReady: isWebRunnerReady } = useContext(WebRunnerContext);
  const isFocused = useIsFocused();
  const dispatch = useDispatch();
  const needMigrate = useMemo(
    () =>
      !!accounts
        .filter(acc => acc.address !== ALL_ACCOUNT_KEY && !acc.isExternal && !acc.isInjected && !acc.pendingMigrate)
        .filter(acc => !acc.isMasterPassword).length || currentRoute?.name === 'MigratePassword',
    [accounts, currentRoute?.name],
  );

  const activePriorityPath = useMemo(() => {
    // Not knowing yet is not the same as "not acknowledged". Deciding before the settings arrive is
    // what re-opened the migration notice on every launch: with biometrics the app boots straight
    // into Login, and unlocking resets the stack onto a freshly mounted Home - so this ran again,
    // from scratch, ahead of the subscription every time.
    if (!isSettingsReady) {
      return undefined;
    }

    if (!isAcknowledgedUnifiedAccountMigration) {
      return { isNotice: true };
    }

    if (isUnifiedAccountMigrationInProgress) {
      return { isForceAccMigration: true };
    }

    return undefined;
  }, [isAcknowledgedUnifiedAccountMigration, isSettingsReady, isUnifiedAccountMigrationInProgress]);

  // Identifies which migration prompt has already been routed to, so a dismissed one is not
  // re-opened. Both flags behind `activePriorityPath` are persisted through the web-runner, so they
  // stay stale in redux for a round trip after the user acts on the screen.
  const openedPriorityKey = useMemo(
    () => (activePriorityPath ? Object.keys(activePriorityPath).join() : undefined),
    [activePriorityPath],
  );
  const routedPriorityKeyRef = useRef<string | undefined>(undefined);

  const processIds = useMemo(() => {
    const aliveProcesses = Object.values(aliveProcessMap).filter(p => ![StepStatus.QUEUED].includes(p.status));

    return aliveProcesses.map(p => p.id);
  }, [aliveProcessMap]);

  const lastProcessId = useMemo<string | undefined>(() => {
    return processIds.sort((a, b) => b.localeCompare(a))[0];
  }, [processIds]);

  useEffect(() => {
    if (isReady && isLoading && isWebRunnerReady) {
      const osConfig = { type: Platform.OS.toLowerCase(), version: DeviceInfo.getSystemVersion() };
      saveOSConfig({ osConfig }).finally(() => setLoading(false));
    }
  }, [isReady, isLoading, isWebRunnerReady]);

  useEffect(() => {
    const readyHandleDeeplink =
      isReady && !isLoading && !isLocked && hasMasterPassword && !isEmptyAccounts && !needMigrate;
    if (readyHandleDeeplink && isHandleDeeplinkPromise.current) {
      handleTriggerDeeplinkAfterLogin(appNavigatorDeepLinkStatus, navigation);
      setIsHandleDeeplinkPromise(false);
    }

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, isLoading, isLocked, needMigrate]);

  useEffect(() => {
    if (isShowCampaignModal) {
      return;
    }
  }, []);

  useEffect(() => {
    if (!isOpenGeneralTermFirstTime) {
      isShowCampaignModal = false;
      setGeneralTermVisible(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let cancelled = false;
    const isNeedShowNoticeModal = Platform.OS === 'ios' && parseFloat(Platform.Version) < 16.4;
    getValueLocalStorageWS(UPGRADE_DUPLICATE_ACCOUNT_NAME)
      .then(value => {
        // Importing an account flips `isEmptyAccounts`/`needMigrate` and resets the stack, which
        // re-runs this effect and remounts Home. Without this the pending call of a superseded run
        // still navigates, opening MigrateAccount a second time.
        if (cancelled) {
          return;
        }

        if (value === 'true') {
          setDuplicateModalVisible(true);
        } else {
          if (!!activePriorityPath && !isEmptyAccounts && !needMigrate && !isLocked) {
            // Covers the screen already sitting in the stack, which happens when Home remounts on
            // the stack reset that ends an import while MigrateAccount is open.
            const isAlreadyOpen = navigation.getState().routes.some(route => route.name === 'MigrateAccount');
            // Covers the window after a dismiss, where the screen has been popped but the persisted
            // flag has not made it back into redux yet.
            const isAlreadyRouted = routedPriorityKeyRef.current === openedPriorityKey;

            // Marked even when the navigation is skipped: the user is looking at this prompt right
            // now, so leaving the screen must not bring them straight back to it.
            routedPriorityKeyRef.current = openedPriorityKey;

            if (!isAlreadyOpen && !isAlreadyRouted) {
              navigation.navigate('MigrateAccount', activePriorityPath);
            }

            return;
          }

          if (lastTimeLogin && storedRemindBackupTimeout) {
            if (Date.now() - lastTimeLogin > storedRemindBackupTimeout) {
              setModalVisible(true);
              dispatch(updateMktCampaignStatus(false));
            } else if (isNeedShowNoticeModal) {
              setNoticeModalVisible(true);
              dispatch(updateMktCampaignStatus(false));
            } else {
              dispatch(updateMktCampaignStatus(true));
            }
          }
        }
      })
      .catch(noop);

    return () => {
      cancelled = true;
    };
  }, [
    activePriorityPath,
    openedPriorityKey,
    dispatch,
    isEmptyAccounts,
    isLocked,
    lastTimeLogin,
    navigation,
    needMigrate,
    storedRemindBackupTimeout,
  ]);

  useEffect(() => {
    if (timeAutoLock === LockTimeout.ALWAYS) {
      saveAllowOneSign(false).catch(console.error);
    }
  }, [timeAutoLock]); // disable one sign when user using require unlock = Always

  const onPressAcceptBtn = () => {
    mmkvStore.set('isOpenGeneralTermFirstTime', true);
    setGeneralTermVisible(false);
  };

  const navigateToNotification = useCallback(
    (processId: string) => {
      return () => {
        navigation.navigate('Notification', {
          transactionProcess: { processId: processId, triggerTime: `${Date.now()}` },
        });
      };
    },
    [navigation],
  );

  if (isLoading) {
    return (
      <View style={styles.indicatorWrapper}>
        <ActivityIndicator indicatorColor="white" size={30} />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      {lastProcessId && <FloatingBubble navigateToNotification={navigateToNotification(lastProcessId)} />}
      <Wrapper />
      {!isLocked && <RequestCreateMasterPasswordModal visible={!hasMasterPassword && !isEmptyAccounts} />}
      {!isLocked && !isOpenGeneralTermFirstTime && !needMigrate && (
        <GeneralTermModal
          modalVisible={generalTermVisible}
          setVisible={setGeneralTermVisible}
          onPressAcceptBtn={onPressAcceptBtn}
          disabledOnPressBackDrop={true}
        />
      )}
      {!isEmptyAccounts && !needMigrate && isFocused && (
        <RemindDuplicateAccountNameModal modalVisible={duplicateModalVisible} setVisible={setDuplicateModalVisible} />
      )}

      {!isEmptyAccounts && !needMigrate && isFocused && (
        <RemindBackupModal modalVisible={modalVisible} setVisible={setModalVisible} />
      )}

      {!isEmptyAccounts && !isOpenedNoticeModal && !needMigrate && isFocused && !isShowRemindBackupModal.current && (
        <NoticeModal modalVisible={noticeModalVisible} setVisible={setNoticeModalVisible} /> // Consider deleting this modal
      )}
    </View>
  );
};

// @ts-ignore
const styles = StyleSheet.create({
  root: { flex: 1, position: 'relative' },
  indicatorWrapper: { flex: 1, justifyContent: 'center', alignItems: 'center' },
});
