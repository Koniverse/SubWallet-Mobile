import { ExternalRequestContextProvider } from 'providers/ExternalRequestContext';
import { QrSignerContextProvider } from 'providers/QrSignerContext';
import { ScannerContextProvider } from 'providers/ScannerContext';
import { SigningContextProvider } from 'providers/SigningContext';
import React, { Suspense, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  DeviceEventEmitter,
  Platform,
  ImageBackground,
  Linking,
  StatusBar,
  StyleProp,
  StyleSheet,
  View,
} from 'react-native';
import BootSplash from 'react-native-bootsplash';
import { ThemeContext, WebRunnerContext } from 'providers/contexts';
import { THEME_PRESET } from 'styles/themes';
import { ToastProvider } from 'react-native-toast-notifications';
import { FontMedium, FontSemiBold, STATUS_BAR_HEIGHT } from 'styles/sharedStyles';
import { useDispatch, useSelector } from 'react-redux';
import { RootState } from 'stores/index';
import useAppLock from 'hooks/useAppLock';
import useCryptoReady from 'hooks/init/useCryptoReady';
import useSetupI18n from 'hooks/init/useSetupI18n';
import { LoadingScreen } from 'screens/LoadingScreen';
import { StartupRecovery } from 'screens/StartupRecovery';
import { ColorMap } from 'styles/color';
import { AutoLockState } from 'utils/autoLock';
import { deviceHeight, deviceWidth, TOAST_DURATION } from 'constants/index';
import AppNavigator from './AppNavigator';
import { AppModalContextProvider } from 'providers/AppModalContext';
import { CustomToast } from 'components/design-system-ui/toast';
import { PortalProvider } from '@gorhom/portal';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, SafeAreaView, initialWindowMetrics } from 'react-native-safe-area-context';
import { LockTimeout } from 'stores/types';
import { keyringLock } from './messaging';
import { updateAutoLockTime } from 'stores/MobileSettings';
import { useShowBuyToken } from 'hooks/static-content/useShowBuyToken';
import { useGetDAppList } from 'hooks/static-content/useGetDAppList';
import { Button, Icon, Image, PageIcon, Typography } from 'components/design-system-ui';
import { WarningIcon } from 'phosphor-react-native';
import { Images } from 'assets/index';
import Text from 'components/Text';
import i18n from 'utils/i18n/i18n';
import { AppOnlineContentContextProvider } from 'providers/AppOnlineContentProvider';
import { GlobalModalContextProvider } from 'providers/GlobalModalContext';
import { useGetAppInstructionData } from 'hooks/static-content/useGetAppInstructionData';
import { useGetConfig } from 'hooks/static-content/useGetConfig';
import { mmkvStore } from 'utils/storage';
import { setIsShowRemindBackupModal } from 'screens/Home';
import { useGetBrowserConfig } from 'hooks/static-content/useGetBrowserConfig';
import RNRestart from 'react-native-restart-newarch';
import { ImageLogosMap } from 'assets/logo';
import { GlobalInstructionModalContextProvider } from 'providers/GlobalInstructionModalContext';
import { useGetShowReviewPopupScreen } from 'hooks/static-content/useGetShowReviewPopupScreen';
import { NEED_UPDATE_CHROME } from 'providers/WebRunnerProvider/constant.ts';
// The module, never the webRunnerHandler singleton: constructing it here would register its own
// AppState listener ahead of the one below, so its blind reload() would run before this restart.
import {
  isRunnerStartupInFlight,
  markLongBackgroundRepair,
  stopStaticServerForRestart,
} from 'providers/WebRunnerProvider/WebRunnerHandler';

const logoTextStyle: StyleProp<any> = {
  fontSize: 38,
  lineHeight: 46,
  ...FontSemiBold,
  color: ColorMap.light,
  paddingTop: 9,
};

const logoSubTextStyle: StyleProp<any> = {
  fontSize: 16,
  lineHeight: 24,
  ...FontMedium,
  color: 'rgba(255, 255, 255, 0.65)',
  paddingTop: 12,
};

const autoLockParams: {
  hasMasterPassword: boolean;
  isUseBiometric: boolean;
  timeAutoLock?: number;
  lock: () => void;
  isPreventLock: boolean;
  isMasterPasswordLocked: boolean;
} = {
  hasMasterPassword: false,
  isUseBiometric: false,
  timeAutoLock: undefined,
  lock: () => {},
  isPreventLock: false,
  isMasterPasswordLocked: false,
};

const imageBackgroundStyle: StyleProp<any> = {
  justifyContent: 'flex-end',
  position: 'relative',
  width: deviceWidth,
  height: deviceHeight + STATUS_BAR_HEIGHT,
  backgroundColor: 'black',
};

const APP_BACKGROUND_RELOAD_TIMEOUT = 20 * 60 * 1000;

// How long the app may stay not-ready before StartupRecovery replaces the spinner. Generous on
// purpose: a first launch on a slow Android device still has to copy the web bundle out of assets
// and restore storage, and the panel offers a restart - premature is worse than late.
const APP_STARTUP_STUCK_TIMEOUT = 45 * 1000;
// And when the deadline passes while the runner is still being worked on, ask again this much
// later instead of accusing it of being stuck.
const APP_STARTUP_STUCK_RECHECK = 15 * 1000;

let lockWhenActive = false;
let lastAppInactiveAt: number | undefined;
let isRestartingAfterLongBackground = false;

AppState.addEventListener('change', (state: string) => {
  const now = Date.now();

  if (state === 'background' || state === 'inactive') {
    lastAppInactiveAt = now;
  } else if (state === 'active' && lastAppInactiveAt !== undefined) {
    const inactiveDuration = now - lastAppInactiveAt;

    if (inactiveDuration > APP_BACKGROUND_RELOAD_TIMEOUT && !isRestartingAfterLongBackground) {
      isRestartingAfterLongBackground = true;
      // Either way the static server goes first, so nothing is left holding the port.
      //
      // Android then restarts for real - Intent + exit(0) - and comes back on a clean process.
      // iOS does not: RNRestart there is only a JS-context reload inside the same process, driven
      // from the native module with a dispatch_sync onto the main thread, and a reload that does
      // not complete leaves the last rendered frame on screen with nothing handling touches. That
      // is what a "frozen after coming back to the app" report looks like, and the reload never
      // bought iOS what it buys Android anyway. Repair in place instead: rebuilding the server and
      // remounting the WebView is all the restart was ever there for, and crypto_ready re-runs
      // restartAllHandlers() for the subscriptions.
      if (Platform.OS === 'ios') {
        // Claim this resume before the teardown below starts: the handler's own AppState listener
        // runs right after this one and would otherwise reload the WebView in the meantime.
        markLongBackgroundRepair();
      }

      stopStaticServerForRestart()
        .catch(() => undefined)
        .finally(() => {
          if (Platform.OS !== 'ios') {
            RNRestart.Restart();

            return;
          }

          import('providers/WebRunnerProvider/instance')
            .then(({ webRunnerHandler }) => webRunnerHandler.restartAfterLongBackground())
            .catch(e => console.warn('### Long background recovery failed', e))
            .finally(() => {
              isRestartingAfterLongBackground = false;
            });
        });
      // If the restart never lands, do not lose long-background recovery for the rest of this run.
      setTimeout(() => {
        isRestartingAfterLongBackground = false;
      }, 15000);

      return;
    }

    lastAppInactiveAt = undefined;
  }

  const { isUseBiometric, timeAutoLock, lock, isMasterPasswordLocked } = autoLockParams;
  if (timeAutoLock === undefined) {
    return;
  }
  if (AutoLockState.isPreventAutoLock) {
    return;
  }

  if (state === 'background') {
    mmkvStore.set('lastTimeLogin', Date.now());
    if (timeAutoLock === LockTimeout.ALWAYS) {
      // Lock master password incase always require
      setIsShowRemindBackupModal(false);
      keyringLock().catch((e: Error) => console.log(e));
    }
    if (isUseBiometric) {
      lockWhenActive = true;
    } else {
      lockWhenActive = false;
      if (isMasterPasswordLocked) {
        setIsShowRemindBackupModal(false);
        lock();
      }
    }
  } else if (state === 'active') {
    if (lockWhenActive) {
      if (isMasterPasswordLocked) {
        setIsShowRemindBackupModal(false);
        lock();
      }
      lockWhenActive = false;
    }
  }
});

let firstTimeCheckPincode: boolean | undefined;
export let prevDeeplinkUrl = '';

export function setPrevDeeplinkUrl(value: string) {
  prevDeeplinkUrl = value;
}

export const isHandleDeeplinkPromise = { current: true };

export function setIsHandleDeeplinkPromise(value: boolean) {
  isHandleDeeplinkPromise.current = value;
}

export const App = () => {
  const isDarkMode = true;
  const theme = isDarkMode ? THEME_PRESET.dark : THEME_PRESET.light;

  const styles = createStyles();
  StatusBar.setBarStyle(isDarkMode ? 'light-content' : 'dark-content');

  const { isUseBiometric, timeAutoLock, isPreventLock } = useSelector((state: RootState) => state.mobileSettings);
  const { hasMasterPassword, isLocked, isReady: isAccountReady } = useSelector((state: RootState) => state.accountState);
  const language = useSelector((state: RootState) => state.settings.language);
  const { lock, unlockApp } = useAppLock();
  const dispatch = useDispatch();
  const isCryptoReady = useCryptoReady();
  const isI18nReady = useSetupI18n().isI18nReady;
  const { checkIsShowBuyToken } = useShowBuyToken();
  const { getDAppsData } = useGetDAppList();
  const { getShowReviewPopupScreen } = useGetShowReviewPopupScreen();
  const { getConfig } = useGetConfig();
  const { getBrowserConfig } = useGetBrowserConfig();
  const { getAppInstructionData } = useGetAppInstructionData(language); // data for app instruction, will replace getEarningStaticData
  const [needUpdateChrome, setNeedUpdateChrome] = useState<boolean>(false);
  const { isUpdateComplete, setUpdateComplete, isReady: isWebRunnerReady, restoreFailed } = useContext(WebRunnerContext);
  const hasHiddenSplash = useRef(false);
  const hasBeenAppReady = useRef(false);
  const [initDone, setInitDone] = useState(false);
  const [isStartupStuck, setStartupStuck] = useState(false);

  // Enable lock screen on the start app
  useEffect(() => {
    if (!firstTimeCheckPincode && isLocked) {
      lock();
    }
    if (!isLocked) {
      unlockApp();
    }
    firstTimeCheckPincode = true;
    autoLockParams.isMasterPasswordLocked = isLocked;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLocked]);

  useEffect(() => {
    autoLockParams.lock = lock;
    autoLockParams.timeAutoLock = timeAutoLock;
    autoLockParams.hasMasterPassword = hasMasterPassword;
    autoLockParams.isUseBiometric = isUseBiometric;
    autoLockParams.isPreventLock = isPreventLock;
  }, [timeAutoLock, isUseBiometric, isPreventLock, lock, hasMasterPassword]);

  const isRequiredStoresReady = true;

  // When update from v1.0.15, time auto lock could be wrong. We can remove this effect later
  useEffect(() => {
    if (!Object.values(LockTimeout).includes(timeAutoLock)) {
      dispatch(updateAutoLockTime(LockTimeout._15MINUTE));
    }
  }, [dispatch, timeAutoLock]);

  const isAppReady = useMemo(() => {
    return isRequiredStoresReady && isCryptoReady && isI18nReady && !!isWebRunnerReady && isAccountReady;
  }, [isAccountReady, isCryptoReady, isI18nReady, isRequiredStoresReady, isWebRunnerReady]);

  useEffect(() => {
    let mounted = true;

    const init = async () => {
      try {
        checkIsShowBuyToken();
        mmkvStore.remove('poolInfoMap');
        await Promise.all([getDAppsData(), getConfig(), getBrowserConfig(), getAppInstructionData(), getShowReviewPopupScreen()]);
      } catch (e) {
        console.warn('Init error', e);
      } finally {
        if (mounted) {
          setInitDone(true);
        }
      }
    }
    init();

    DeviceEventEmitter.addListener(NEED_UPDATE_CHROME, (data: boolean) => {
      setNeedUpdateChrome(data);
    });
    // if (buildNumber === 1) {
    // Set default value on the first time install
    // const buildNumberInt = parseInt(getBuildNumber(), 10);
    // dispatch(setBuildNumber(buildNumberInt));
    // }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (initDone && isAppReady && !hasHiddenSplash.current) {
      hasHiddenSplash.current = true;

      BootSplash.hide({ fade: true }).catch(() => {});
    }
  }, [initDone, isAppReady]);

  // A web runner that never becomes ready keeps isAppReady false forever, and with it the native
  // splash up and the whole navigator - Settings and the Web View Debugger with it - unmounted.
  // Offer a way out instead of an endless spinner, and hide the splash so it can be seen at all.
  useEffect(() => {
    if (isAppReady) {
      hasBeenAppReady.current = true;
      setStartupStuck(false);

      return;
    }

    // Only the first start, never a session that already worked: the runner also reports not-ready
    // while it reloads after a resume, and offering a reset there would be alarming for nothing -
    // whoever got that far can reach the Web View Debugger, or just kill the app, on their own.
    if (hasBeenAppReady.current) {
      return;
    }

    // Time without progress, not time since launch: the server start retries can legitimately
    // run past the deadline on a slow first launch, and polling the handler is enough here - the
    // panel is a last resort, so being a re-check late costs nothing, while showing it over a
    // runner that is visibly still starting would just look like a failure that is not one.
    let timeout: NodeJS.Timeout;

    const armStuckTimeout = (delay: number) => {
      timeout = setTimeout(() => {
        if (isRunnerStartupInFlight()) {
          armStuckTimeout(APP_STARTUP_STUCK_RECHECK);

          return;
        }

        setStartupStuck(true);
      }, delay);
    };

    armStuckTimeout(APP_STARTUP_STUCK_TIMEOUT);

    return () => clearTimeout(timeout);
  }, [isAppReady]);

  useEffect(() => {
    if ((isStartupStuck || restoreFailed) && !hasHiddenSplash.current) {
      hasHiddenSplash.current = true;

      BootSplash.hide({ fade: true }).catch(() => {});
    }
  }, [isStartupStuck, restoreFailed]);

  const onPressUpdateWebView = () => {
    Linking.canOpenURL('market://details?id=com.google.android.webview').then(() =>
      Linking.openURL('market://details?id=com.google.android.webview'),
    );
  };

  const onPressRestart = () => {
    setUpdateComplete && setUpdateComplete(false);
    RNRestart.Restart();
  };

  // TODO: merge GlobalModalContextProvider and AppModalContextProvider

  return (
    <SafeAreaProvider style={{ flex: 1 }} initialMetrics={initialWindowMetrics}>
      <>
        {!isUpdateComplete && isAppReady && (
          <View style={{ flex: 1 }}>
            <ToastProvider duration={TOAST_DURATION} renderToast={toast => <CustomToast toast={toast} />} placement={'top'} style={{ borderRadius: 8 }} normalColor={theme.colors.notification} textStyle={{ textAlign: 'center', ...FontMedium }} successColor={theme.colors.primary} warningColor={theme.colors.notification_warning} offsetTop={STATUS_BAR_HEIGHT + 40} dangerColor={theme.colors.notification_danger}>
              <ThemeContext.Provider value={theme}>
                <SigningContextProvider>
                  <ExternalRequestContextProvider>
                    <QrSignerContextProvider>
                      <ScannerContextProvider>
                        <GestureHandlerRootView style={styles.gestureRootStyle}>
                          <PortalProvider>
                            <GlobalModalContextProvider>
                              <AppOnlineContentContextProvider>
                                <GlobalInstructionModalContextProvider>
                                  <AppModalContextProvider>
                                    {!needUpdateChrome ? <AppNavigator isAppReady={isAppReady} /> : <></>}
                                  </AppModalContextProvider>
                                </GlobalInstructionModalContextProvider>
                              </AppOnlineContentContextProvider>
                            </GlobalModalContextProvider>
                          </PortalProvider>
                        </GestureHandlerRootView>
                      </ScannerContextProvider>
                    </QrSignerContextProvider>
                  </ExternalRequestContextProvider>
                </SigningContextProvider>
              </ThemeContext.Provider>
            </ToastProvider>
          </View>
        )}
        {!isAppReady && (
          <View style={styles.layerScreenStyle}>
            {isStartupStuck || restoreFailed ? (
              <StartupRecovery
                restoreFailed={restoreFailed}
                readiness={{
                  crypto: isCryptoReady,
                  i18n: isI18nReady,
                  runner: !!isWebRunnerReady,
                  accounts: isAccountReady,
                  init: initDone,
                }}
              />
            ) : (
              <LoadingScreen />
            )}
          </View>
        )}
        {needUpdateChrome && (
          <View style={{ width: deviceWidth, height: deviceHeight, justifyContent: 'flex-end' }}>
            <ImageBackground source={Images.backgroundImg} resizeMode={'contain'} style={imageBackgroundStyle}>
              <View
                style={{
                  flex: 1,
                  justifyContent: 'flex-end',
                  paddingBottom: 40,
                  alignItems: 'center',
                  backgroundColor: theme.swThemes.colorBgSecondary,
                  opacity: 0.3,
                  marginBottom: -32,
                }}>
                <Image src={Images.SubWalletLogoGradient} style={{ width: 66, height: 100 }} />
                <Text style={logoTextStyle}>SubWallet</Text>
                <Text style={logoSubTextStyle}>{i18n.title.slogan}</Text>
              </View>
              <View
                style={{
                  maxHeight: deviceHeight * 0.6,
                  backgroundColor: theme.swThemes.colorBgDefault,
                  borderTopLeftRadius: theme.swThemes.borderRadiusXXL,
                  borderTopRightRadius: theme.swThemes.borderRadiusXXL,
                }}>
                <View
                  style={{
                    paddingTop: theme.swThemes.paddingXS,
                    paddingHorizontal: theme.swThemes.padding,
                    alignItems: 'center',
                  }}>
                  <View
                    style={{
                      width: 70,
                      height: 5,
                      borderRadius: 100,
                      backgroundColor: 'rgba(255, 255, 255, 0.2)',
                      marginBottom: 16,
                    }}
                  />
                  <Typography.Title
                    style={{
                      color: theme.swThemes.colorWhite,
                      fontSize: theme.swThemes.fontSizeXL,
                      lineHeight: theme.swThemes.fontSizeXL * theme.swThemes.lineHeightHeading4,
                      paddingBottom: theme.swThemes.paddingXL,
                    }}>
                    {'Outdated Webview'}
                  </Typography.Title>
                  <PageIcon
                    customIcon={<Icon phosphorIcon={WarningIcon} iconColor={theme.swThemes.colorWarning} customSize={64} />}
                    color={theme.swThemes.colorWarning}
                    backgroundColor={'rgba(217, 197, 0, 0.1)'}
                  />
                  <Typography.Text
                    style={{
                      color: theme.swThemes.colorTextLight4,
                      textAlign: 'center',
                      paddingTop: theme.swThemes.paddingMD,
                      ...FontMedium,
                    }}>
                    {
                      "Your Webview version is outdated and doesn't support SubWallet. Update to a new version and try again."
                    }
                  </Typography.Text>
                </View>
                <Button onPress={onPressUpdateWebView} style={{ margin: 16 }}>
                  Update Webview
                </Button>
                <SafeAreaView edges={['bottom']} />
              </View>
            </ImageBackground>
          </View>
        )}
        {isUpdateComplete && (
          <View style={{ width: deviceWidth, height: deviceHeight + STATUS_BAR_HEIGHT, justifyContent: 'flex-end' }}>
            <ImageBackground source={Images.backgroundImg} resizeMode={'cover'} style={imageBackgroundStyle}>
              <View
                style={{
                  flex: 1,
                  justifyContent: 'flex-end',
                  paddingBottom: 40,
                  alignItems: 'center',
                  backgroundColor: theme.swThemes.colorBgSecondary,
                  opacity: 0.3,
                  marginBottom: -32,
                }}>
                <Image src={Images.SubWalletLogoGradient} style={{ width: 66, height: 100 }} />
                <Text style={logoTextStyle}>SubWallet</Text>
                <Text style={logoSubTextStyle}>{i18n.title.slogan}</Text>
              </View>
              <View
                style={{
                  maxHeight: deviceHeight * 0.6,
                  backgroundColor: theme.swThemes.colorBgDefault,
                  borderTopLeftRadius: theme.swThemes.borderRadiusXXL,
                  borderTopRightRadius: theme.swThemes.borderRadiusXXL,
                }}>
                <View
                  style={{
                    paddingTop: theme.swThemes.paddingXS,
                    paddingHorizontal: theme.swThemes.padding,
                    alignItems: 'center',
                  }}>
                  <View
                    style={{
                      width: 70,
                      height: 5,
                      borderRadius: 100,
                      backgroundColor: 'rgba(255, 255, 255, 0.2)',
                      marginBottom: 16,
                    }}
                  />
                  <Typography.Title
                    style={{
                      color: theme.swThemes.colorWhite,
                      fontSize: theme.swThemes.fontSizeXL,
                      lineHeight: theme.swThemes.fontSizeXL * theme.swThemes.lineHeightHeading4,
                      paddingBottom: theme.swThemes.paddingXL,
                    }}>
                    {'Restart your app'}
                  </Typography.Title>
                  <Suspense>
                    <ImageLogosMap.RestartLogo width={112} height={112} />
                  </Suspense>
                  <Typography.Text
                    style={{
                      color: theme.swThemes.colorTextLight4,
                      textAlign: 'center',
                      paddingTop: theme.swThemes.paddingMD,
                      paddingHorizontal: theme.swThemes.paddingLG,
                      ...FontMedium,
                    }}>
                    {
                      'The latest version of SubWallet is installed on your device. Restart the app to complete the update'
                    }
                  </Typography.Text>
                </View>
                <Button onPress={onPressRestart} style={{ marginTop: 16, marginHorizontal: 16, marginBottom: 46 }}>
                  Restart app
                </Button>
                <SafeAreaView edges={['bottom']} />
              </View>
            </ImageBackground>
          </View>
        )}
      </>
    </SafeAreaProvider>
  );
}

function createStyles() {
  return StyleSheet.create({
    layerScreenStyle: {
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      position: 'absolute',
      backgroundColor: ColorMap.dark1,
      zIndex: 10,
    },
    gestureRootStyle: {
      flex: 1,
    }
  });
}

export default App;
