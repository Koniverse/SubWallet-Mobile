import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import RNRestart from 'react-native-restart-newarch';
import { ActivityIndicator, Button, Typography } from 'components/design-system-ui';
import { DEV_WEB_RUNNER_URL } from 'constants/localStorage';
import { FontMedium, FontSemiBold } from 'styles/sharedStyles';
import { ColorMap } from 'styles/color';
import { devMode, mmkvStore } from 'utils/storage';
import { resetStaticServerPreference } from 'providers/WebRunnerProvider/WebRunnerHandler';
import { formatStartupDiagnostics } from 'providers/WebRunnerProvider/startupDiagnostics';

interface Props {
  restoreFailed?: boolean;
  // The app's own gates, by name: which of them is still closed is half the diagnosis.
  readiness: Record<string, boolean>;
}

const DETAILS_REFRESH_INTERVAL = 1000;

/**
 * Replaces the plain spinner once the app has stayed not-ready for far too long.
 *
 * The web runner is the only way in: App gates the whole navigator on isWebRunnerReady, so a runner
 * that never starts - a custom `__development_web_runner_url__` that stopped answering, Dev Mode
 * stored by a build that ships no DevModeWeb.bundle - used to leave the user on the splash forever,
 * with the Web View Debugger that could undo either setting unreachable behind it. This panel is
 * that missing way out, and it clears only those two debug settings and the remembered choice of
 * static server: no accounts, no keyring, no app data. Strings are hardcoded English like the Outdated Webview panel in App.tsx, the other
 * last-resort screen that can show up before i18n is usable.
 *
 * It also shows where the startup stopped (see startupDiagnostics), for the user to screenshot or
 * copy to support: this screen is usually all there is to go on, on a phone nobody else has.
 */
export function StartupRecovery({ readiness, restoreFailed }: Props) {
  const [isResetting, setResetting] = useState(false);
  const [isCopied, setCopied] = useState(false);
  const restartTimeout = useRef<NodeJS.Timeout | undefined>(undefined);
  const copiedTimeout = useRef<NodeJS.Timeout | undefined>(undefined);
  const readinessRef = useRef(readiness);

  readinessRef.current = readiness;

  const [details, setDetails] = useState(() => formatStartupDiagnostics(readiness));

  // Polled rather than pushed: the trail lives outside React, and this panel is a rare last resort.
  useEffect(() => {
    const interval = setInterval(() => {
      setDetails(formatStartupDiagnostics(readinessRef.current));
    }, DETAILS_REFRESH_INTERVAL);

    return () => clearInterval(interval);
  }, []);

  useEffect(
    () => () => {
      restartTimeout.current && clearTimeout(restartTimeout.current);
      copiedTimeout.current && clearTimeout(copiedTimeout.current);
    },
    [],
  );

  const onPressCopy = useCallback(() => {
    Clipboard.setString(formatStartupDiagnostics(readinessRef.current));
    setCopied(true);
    copiedTimeout.current && clearTimeout(copiedTimeout.current);
    copiedTimeout.current = setTimeout(() => setCopied(false), 2000);
  }, []);

  const onPressReset = useCallback(() => {
    setResetting(true);
    if (restoreFailed) {
      import('../providers/WebRunnerProvider/instance')
        .then(({ webRunnerHandler }) => webRunnerHandler.recoverRunner('restore-retry'))
        .catch(e => console.warn('### Restore retry failed', e))
        .finally(() => setResetting(false));

      return;
    }

    mmkvStore.remove(DEV_WEB_RUNNER_URL);
    devMode(false);
    // And which static server to use: a remembered switch to the fallback is not to be trusted
    // when the app is stuck anyway.
    resetStaticServerPreference();

    // Repair in place first. RNRestart is only a JS-context reload on iOS, inside the same
    // process - which is exactly what leaves a stale native static server behind, so pressing a
    // button that does only that can fail for the very reason the app is stuck. Imported lazily
    // so the handler's AppState listener is not registered ahead of App.tsx's own.
    import('../providers/WebRunnerProvider/instance')
      .then(({ webRunnerHandler }) => webRunnerHandler.recoverRunner('startup-recovery'))
      .catch(e => console.warn('### Startup recovery failed', e))
      .finally(() => {
        // This screen unmounts as soon as the app becomes ready, cancelling the restart with it.
        restartTimeout.current = setTimeout(() => RNRestart.Restart(), 10000);
      });
  }, [restoreFailed]);

  return (
    <View style={styles.container}>
      {!restoreFailed && <ActivityIndicator size={40} indicatorColor={ColorMap.light} />}
      <Typography.Text style={styles.title}>{restoreFailed ? 'Unable to load wallet data' : 'Still starting'}</Typography.Text>
      <Typography.Text style={styles.description}>
        {restoreFailed
          ? 'SubWallet could not read or restore local data. Check available device storage and try again. Keep the app installed to preserve your local backup.'
          : 'SubWallet is taking much longer than usual to start. Resetting the web runner settings and restarting usually fixes this. Your accounts and settings are not affected.'}
      </Typography.Text>
      <Button
        style={styles.button}
        type={'secondary'}
        loading={isResetting}
        disabled={isResetting}
        onPress={onPressReset}
      >
        {restoreFailed ? 'Try again' : 'Reset & restart'}
      </Button>
      <View style={styles.details}>
        <Typography.Text style={styles.detailsTitle}>{'Details for support'}</Typography.Text>
        <ScrollView style={styles.detailsScroll} nestedScrollEnabled>
          <Text selectable style={styles.detailsText}>
            {details}
          </Text>
        </ScrollView>
        <Button size={'xs'} type={'ghost'} onPress={onPressCopy}>
          {isCopied ? 'Copied' : 'Copy details'}
        </Button>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
    gap: 16,
  },
  title: {
    fontSize: 20,
    lineHeight: 28,
    color: ColorMap.light,
    ...FontSemiBold,
  },
  // Not the Button's own `block`, which is flex: 1 and would stretch the button down the whole
  // column here; this panel only wants it full width.
  button: {
    alignSelf: 'stretch',
  },
  description: {
    fontSize: 14,
    lineHeight: 22,
    textAlign: 'center',
    color: 'rgba(255, 255, 255, 0.65)',
    ...FontMedium,
  },
  details: {
    alignSelf: 'stretch',
    gap: 8,
    padding: 12,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
  },
  detailsTitle: {
    fontSize: 12,
    lineHeight: 20,
    color: 'rgba(255, 255, 255, 0.45)',
    ...FontMedium,
  },
  // Bounded so the panel still fits a small screen; the trail scrolls inside it.
  detailsScroll: {
    maxHeight: 200,
  },
  detailsText: {
    fontSize: 11,
    lineHeight: 16,
    color: 'rgba(255, 255, 255, 0.65)',
    fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }),
  },
});
