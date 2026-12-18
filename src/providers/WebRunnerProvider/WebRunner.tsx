// Create web view with solution suggested in https://medium0.com/@caphun/react-native-load-local-static-site-inside-webview-2b93eb1c4225
import { NativeSyntheticEvent, Platform, View } from 'react-native';
import EventEmitter from 'eventemitter3';
import React, { useEffect, useReducer } from 'react';
import WebView from 'react-native-webview';
import { WebViewMessage } from 'react-native-webview/lib/WebViewTypes';
import { WebRunnerState } from 'providers/contexts';
import { backupStorageData, mmkvStore } from 'utils/storage';
import { WEB_SERVER_PORT } from './constant';
import { getJsInjectContent, safeJSONParse } from 'providers/WebRunnerProvider/utils';
import { WebRunnerGlobalState } from 'providers/WebRunnerProvider/WebRunnerHandler';
import { webRunnerHandler } from 'providers/WebRunnerProvider/instance';
import { getVersion, getBuildNumber } from 'react-native-device-info';
import { DEV_WEB_RUNNER_URL } from 'constants/localStorage';
import { recordStartupEvent } from 'providers/WebRunnerProvider/startupDiagnostics';

const oldLocalStorageBackUpData = mmkvStore.getString('backupStorage');
const isFirstLaunch = mmkvStore.getAllKeys().length === 0;
const storedCompleteBackUpData = mmkvStore.getBoolean('backup-data-for-android');

const completeBackUpData = !isFirstLaunch ? storedCompleteBackUpData : true;

// Set by the first load failure; getBaseUri() then stops honouring the custom runner URL.
let needFallBack = false;

interface WebRunnerControlAction {
  type: string;
  payload?: Partial<WebRunnerGlobalState>;
}

// Recomputed per activation: a recovery that re-navigates to a byte-identical URL can be served
// from cache, and would not even count as a change if the uri had not been cleared in between.
const getUriParams = () =>
  '?platform=' + Platform.OS + `&version=${getVersion()}&build=${getBuildNumber()}&time=${Date.now()}`;

const devWebRunnerURL = mmkvStore.getString(DEV_WEB_RUNNER_URL);

const getBaseUri = () => {
  const osWebRunnerURL =
    Platform.OS === 'android' && !completeBackUpData
      ? 'file:///android_asset/FallbackWeb.bundle'
      : `http://localhost:${WEB_SERVER_PORT}`;

  // needFallBack drops the custom URL, which is what makes the fallback below mean anything: that
  // URL is only reachable through the Web View Debugger screen, and once the runner is down the
  // screen is gone with the rest of the navigator (App gates it on isWebRunnerReady), so a URL
  // that stopped answering used to hang every launch with no way out. The key is deliberately
  // left in storage - a local server that was merely restarting is honoured again on the next
  // launch, and a dead one simply falls back again.
  if (needFallBack || !devWebRunnerURL || devWebRunnerURL === '') {
    return osWebRunnerURL;
  }

  return devWebRunnerURL;
};

let BASE_URI = getBaseUri();

// Every way the runner page can die lands here. onError means the origin could not be reached at
// all (connection refused, bad host), onHttpError means a server answered with 4xx/5xx, and the
// two process-death callbacks mean the page itself was killed by the OS while the URL was fine -
// so only the first two may drop a custom dev URL. The repair itself is the handler's, which
// probes the port and rebuilds the server before remounting.
// The native event's code and text, e.g. "[-1004] Could not connect to the server." - not its URL,
// which is always the runner page plus a timestamp.
const describeLoadFailure = (event: unknown) => {
  const { code, statusCode, description } = (event || {}) as {
    code?: number;
    statusCode?: number;
    description?: string;
  };
  const status = statusCode ?? code;

  return [status !== undefined ? `[${status}]` : '', description || ''].filter(Boolean).join(' ');
};

const onRunnerLoadFailure = (label: string, event: unknown, downgradeUri = true) => {
  console.debug(`### WebRunner ${label}`, event);
  recordStartupEvent(`webview: ${label} ${describeLoadFailure(event)}`.trim());

  if (downgradeUri && !needFallBack) {
    needFallBack = true;
    BASE_URI = getBaseUri();
  }

  webRunnerHandler.onLoadFailure(label);
};

const webRunnerReducer = (state: WebRunnerGlobalState, action: WebRunnerControlAction): WebRunnerGlobalState => {
  const { type } = action;

  switch (type) {
    case 'rerender':
      state.eventEmitter?.emit('update-status', 'reloading');
      if (state.stateRef.current) {
        state.stateRef.current.status = 'reloading';
      }
      state.eventEmitter.emit('reloading');
      return { ...state };
    case 'active':
      const targetURI = `${BASE_URI}/index.html${getUriParams()}`;
      return { ...state, uri: targetURI };
    case 'sleep':
      state.uri = undefined;
      state.eventEmitter?.emit('update-status', 'sleep');
      if (state.stateRef.current) {
        state.stateRef.current.status = 'sleep';
        state.stateRef.current.url = '';
        state.stateRef.current.version = '';
      }
      state.eventEmitter.emit('sleep');
      return { ...state };
  }

  return state;
};

interface Props {
  webRunnerRef: React.RefObject<WebView<{}> | undefined>;
  webRunnerStateRef: React.RefObject<WebRunnerState>;
  webRunnerEventEmitter: EventEmitter;
  isReady: boolean;
  setUpdateComplete: (value: boolean) => void;
}

if (oldLocalStorageBackUpData) {
  // BACKUP-001: Migrate backed up local storage from 1.1.12 and remove old key
  mmkvStore.set('backup-localstorage', oldLocalStorageBackUpData);
  mmkvStore.set('webRunnerLastMigrationTime', new Date().toString());
  mmkvStore.remove('backupStorage');
}

export const WebRunner = React.memo(
  ({ webRunnerRef, webRunnerStateRef, webRunnerEventEmitter, isReady, setUpdateComplete }: Props) => {
    const [runnerGlobalState, dispatchRunnerGlobalState] = useReducer(webRunnerReducer, {
      injectScript: getJsInjectContent(),
      runnerRef: webRunnerRef,
      stateRef: webRunnerStateRef,
      eventEmitter: webRunnerEventEmitter,
    });

    useEffect(() => {
      webRunnerHandler.update(runnerGlobalState, dispatchRunnerGlobalState);
      webRunnerHandler.active();
      // eslint-disable-next-line
    }, []);

    useEffect(() => {
      if (Platform.OS === 'android') {
        if (isFirstLaunch) {
          mmkvStore.set('backup-data-for-android', true);
        }

        if (!isFirstLaunch && isReady && !storedCompleteBackUpData) {
          backupStorageData(true, false, () => {
            mmkvStore.set('backup-data-for-android', true);
            setUpdateComplete(true);
          });
        }
      }
    }, [isReady, setUpdateComplete]);


    const onMessage = (eventData: NativeSyntheticEvent<WebViewMessage>) => {
      // BACKUP-002: Check is account & keyring exist to back up
      const webData = safeJSONParse(eventData.nativeEvent.data);

      if (webData?.backupStorage && Object.keys(webData?.backupStorage || {})?.length > 0) {
        const isAccount = Object.keys(webData.backupStorage).find((item: string) => item.startsWith('account:'));
        if (isAccount && webData.backupStorage['keyring:subwallet']) {
          mmkvStore.set('backup-localstorage', JSON.stringify(webData.backupStorage));
        }
        return;
      }

      if (typeof webData.id !== 'string') {
        return;
      }

      webRunnerHandler.onRunnerMessage(eventData);
    };

    const onLoadStart = () => {
      recordStartupEvent('webview: load start');

      // BACKUP-002: Back up local storage for first open app purpose
      if (webRunnerRef.current) {
        webRunnerRef.current.injectJavaScript(
          'window.ReactNativeWebView.postMessage(JSON.stringify({backupStorage: window.localStorage || ""}));',
        );
      }
    };

    const onLoadProgress = () => {
      // BACKUP-002: Back up local storage for first open app purpose
      if (webRunnerRef.current) {
        webRunnerRef.current.injectJavaScript(
          'window.ReactNativeWebView.postMessage(JSON.stringify({backupStorage: window.localStorage || ""}));',
        );
      }
    };

    return (
      <View style={{ height: 0 }}>
        {runnerGlobalState.uri && (
          <WebView
            ref={webRunnerRef}
            source={{ uri: runnerGlobalState.uri }}
            onMessage={onMessage}
            originWhitelist={['*']}
            injectedJavaScript={runnerGlobalState.injectScript}
            webviewDebuggingEnabled
            onLoadStart={onLoadStart}
            onLoadEnd={() => recordStartupEvent('webview: load end')}
            onLoadProgress={onLoadProgress}
            onError={e => onRunnerLoadFailure('error', e.nativeEvent)}
            onHttpError={e => onRunnerLoadFailure('HttpError', e.nativeEvent)}
            onContentProcessDidTerminate={e => onRunnerLoadFailure('contentProcessDidTerminate', e.nativeEvent, false)}
            onRenderProcessGone={e => onRunnerLoadFailure('renderProcessGone', e.nativeEvent, false)}
            javaScriptEnabled={true}
            allowFileAccess={true}
            allowUniversalAccessFromFileURLs={true}
            allowFileAccessFromFileURLs={true}
            domStorageEnabled={true}
          />
        )}
      </View>
    );
  },
);
