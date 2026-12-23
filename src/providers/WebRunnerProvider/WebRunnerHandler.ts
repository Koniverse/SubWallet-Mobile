import EventEmitter from 'eventemitter3';
import React from 'react';
import WebView from 'react-native-webview';
import StaticServer, { STATES } from '@dr.pogodin/react-native-static-server';
import { WebRunnerState, WebRunnerStatus } from 'providers/contexts';
import { AppState, AppStateStatus, DeviceEventEmitter, NativeSyntheticEvent, Platform } from 'react-native';
import { getId } from '@subwallet/extension-base/utils/getId';
import * as RNFS from '@dr.pogodin/react-native-fs';
import { getDevMode, mmkvStore, restoreStorageData, RestoreTargets, triggerBackupOnInit } from 'utils/storage';
import { WebViewMessage } from 'react-native-webview/lib/WebViewTypes';
import {
  ACCEPTABLE_RESPONSE_TIME,
  INTERNAL_MESSAGE_IDS,
  LONG_TIMEOUT,
  NEED_UPDATE_CHROME,
  WEB_SERVER_PORT,
} from 'providers/WebRunnerProvider/constant';
import { listenMessage, restartAllHandlers } from 'messaging/base';
import { Message } from '@subwallet/extension-base/types';
import { notifyUnstable } from 'providers/WebRunnerProvider/nofifyUnstable';
import { copyAndroidWebBundle } from 'providers/WebRunnerProvider/androidWebBundle';
import { localWebServer } from 'providers/WebRunnerProvider/localWebServer';
import { WEBVIEW_ANDROID_SYSTEM_MIN_VERSION } from 'constants/index';
import { getBuildNumber, getVersion } from 'react-native-device-info';
import {
  describeError,
  recordRunnerVersion,
  recordStartupEvent,
  setRunnerSnapshotProvider,
} from 'providers/WebRunnerProvider/startupDiagnostics';
export interface WebRunnerGlobalState {
  uri?: string;
  injectScript: string;
  runnerRef: React.RefObject<WebView<{}> | undefined>;
  stateRef: React.RefObject<WebRunnerState>;
  eventEmitter: EventEmitter;
}

interface WebRunnerControlAction {
  type: string;
  payload?: Partial<WebRunnerGlobalState>;
}

export const isWebRunnerAlive = (
  eventData: NativeSyntheticEvent<any>,
): boolean => {
  try {
    const data = JSON.parse(eventData.nativeEvent.data);
    return (
      !!data.id &&
      !INTERNAL_MESSAGE_IDS.includes(data.id) &&
      (data.response !== undefined || data.subscription !== undefined)
    );
  } catch {
    return false;
  }
};

const isFirstLaunch = mmkvStore.getAllKeys().length === 0;
const storedCompleteBackUpData = mmkvStore.getBoolean('backup-data-for-android');

const completeBackUpData = !isFirstLaunch ? storedCompleteBackUpData : true;
const isDevMode = getDevMode();
let server: StaticServer | null = null;
let started = false;
let serverReadyPromise: Promise<boolean> | null = null;
// Bumped by every teardown for a restart. A start loop that began before it is stale: it leaves the
// shared state alone and stops whatever it brought up itself. Without this, a loop that was mid-start
// when the restart came could stop the new loop's server, or mark it down, behind its back.
let serverGeneration = 0;
// The last server operation, a start loop or a teardown. The next one waits for it, so two of them
// never interleave their native calls.
let serverOperationTail: Promise<unknown> = Promise.resolve();
// Module scope like the rest of the runner's state, and for the same reason: the thing being
// repaired is the one native server of this process, so a repair is global, not per instance.
let isRecovering = false;
// Set by App.tsx, synchronously, when it takes over a long-background resume. Its teardown is
// async, so without this the handler's own resume branch below would still be first and would
// reload the WebView against a server that is about to be stopped - and, if that reload happened
// to land, hand recoverRunner a healthy runner to tear down again.
let isLongBackgroundRepairPending = false;
export const markLongBackgroundRepair = () => {
  isLongBackgroundRepairPending = true;
};

const SERVER_ORIGIN = `http://localhost:${WEB_SERVER_PORT}`;
const SERVER_START_MAX_ATTEMPTS = 6;
const LOAD_FAILURE_MAX_RECOVERIES = 5;
const SERVER_START_TIMEOUT = 15000;
const SERVER_START_TIMED_OUT = new Error(`lighttpd did not start within ${SERVER_START_TIMEOUT}ms`);
const SERVER_START_SUPERSEDED = new Error('Server start superseded by a restart');
// How long a server operation waits for the one before it: enough for a stale loop to reach its next
// check (a lighttpd start at most) and for the teardown after it. Bounded all the same, because where
// there is no fallback (iOS) lighttpd's start() has no deadline and may never settle.
const SERVER_OPERATION_WAIT = 2 * SERVER_START_TIMEOUT;
// How long a fallback that could not bind waits for a late lighttpd to finish coming up.
const LATE_LIGHTTPD_GRACE = SERVER_START_TIMEOUT;
const LIGHTTPD_CONFLICT_CODE = 'RN_STATIC_SERVER:ANOTHER_INSTANCE_IS_ACTIVE';
// lighttpd failures are counted per build, not per version: versionName stays the same across
// builds here, and a later build may have fixed whatever broke it.
const BUILD_ID = `${getVersion()}(${getBuildNumber()})`;
const LIGHTTPD_FAILURES_KEY = 'web-runner-lighttpd-failures';
// How many launches of one build in a row lighttpd must fail on before it is skipped. One is not
// enough: a single slow cold start (the first launch after the bundle copy, say) can miss the
// deadline on a device where lighttpd works fine.
const LIGHTTPD_FAILED_LAUNCHES_TO_SKIP = 2;

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** Waits for `promise`, but no longer than `ms`. Never rejects. */
const waitAtMost = async (promise: Promise<unknown>, ms: number) => {
  let timeout: NodeJS.Timeout | undefined;

  try {
    await Promise.race([
      promise.catch(() => undefined),
      new Promise(resolve => {
        timeout = setTimeout(resolve, ms);
      }),
    ]);
  } finally {
    timeout && clearTimeout(timeout);
  }
};

const enqueueServerOperation = <T>(operation: () => Promise<T>): Promise<T> => {
  const result = waitAtMost(serverOperationTail, SERVER_OPERATION_WAIT).then(operation);

  serverOperationTail = result.catch(() => undefined);

  return result;
};

const readLighttpdFailedLaunches = (): number => {
  try {
    const stored = JSON.parse(mmkvStore.getString(LIGHTTPD_FAILURES_KEY) ?? 'null') as {
      build?: string;
      launches?: number;
    } | null;

    return stored?.build === BUILD_ID && typeof stored.launches === 'number' ? stored.launches : 0;
  } catch {
    return 0;
  }
};

// Some devices cannot run lighttpd at all, and the runner then never loads. Where the Java fallback
// exists (Android), it takes over the same port: same origin, so the runner keeps its storage. Once
// it has had to take over in this process it stays the server here. A later launch skips lighttpd
// only after it has failed on LIGHTTPD_FAILED_LAUNCHES_TO_SKIP launches of this build in a row.
let preferFallbackServer = !!localWebServer && readLighttpdFailedLaunches() >= LIGHTTPD_FAILED_LAUNCHES_TO_SKIP;
let isFallbackServerActive = false;
let hasCountedLighttpdFailure = false;

const countLighttpdFailure = () => {
  if (!localWebServer || hasCountedLighttpdFailure) {
    return;
  }

  hasCountedLighttpdFailure = true;
  mmkvStore.set(
    LIGHTTPD_FAILURES_KEY,
    JSON.stringify({ build: BUILD_ID, launches: readLighttpdFailedLaunches() + 1 }),
  );
};

/** lighttpd works on this device after all: forget its failures, here and for the next launch. */
const clearLighttpdFailures = () => {
  preferFallbackServer = false;
  mmkvStore.remove(LIGHTTPD_FAILURES_KEY);
};

/** For StartupRecovery: the next launch tries lighttpd again, whatever happened before. */
export const resetStaticServerPreference = () => {
  mmkvStore.remove(LIGHTTPD_FAILURES_KEY);
};

interface LateLighttpd {
  instance: StaticServer;
  start: Promise<unknown>;
}

// A lighttpd whose start() missed the deadline. Until it reports back it holds the native module's
// semaphore, so no other lighttpd may be started meanwhile. It can also still come up, holding the
// very port the fallback needs. When it does, it is adopted rather than fought: dropping it used to
// leave it serving the port while every fallback bind failed and the app sat on the splash.
let lateLighttpd: LateLighttpd | null = null;

const isServerUp = () => started && (!!server || isFallbackServerActive);

/** Can a lighttpd start() be issued without blocking the native modules thread on its semaphore? */
const canStartLighttpd = () => !lateLighttpd;

/** Make the late lighttpd the server, if it has come up. The caller checks its generation first. */
const tryAdoptLateLighttpd = () => {
  const late = lateLighttpd;

  if (!late || late.instance.state !== STATES.ACTIVE) {
    return false;
  }

  lateLighttpd = null;
  server = late.instance;
  started = true;
  isFallbackServerActive = false;
  // It did start, only slowly: not a device lighttpd cannot run on.
  clearLighttpdFailures();
  console.warn('### WebRunner adopted a lighttpd that came up after its deadline');
  recordStartupEvent('server: up (late lighttpd adopted)');

  return true;
};

const describeServer = () => {
  if (isServerUp()) {
    return isFallbackServerActive ? 'up (fallback)' : 'up (lighttpd)';
  }

  return lateLighttpd ? 'down (late lighttpd pending)' : 'down';
};

// lighttpd reports a server that is still registered in more than one way: iOS and Android's server
// thread say 'Another Server instance is active', Android's module 'another server instance (#N) is
// active.' under its own code. Missing one counted a conflict as a broken device.
const isServerConflict = (e: unknown) => {
  const error = e as { code?: string; message?: string } | undefined;

  return error?.code === LIGHTTPD_CONFLICT_CODE || /another server instance/i.test(error?.message ?? '');
};

/**
 * lighttpd's start() settles only once its native thread reports back. One that never does keeps
 * the native module's semaphore, so the next start() would block the native modules thread - and
 * every module on it, the fallback included. Hence a deadline, and no further lighttpd attempt while
 * the late one is pending. Only where there is a fallback to go to: elsewhere waiting stays the
 * better bet.
 */
const startLighttpd = async (instance: StaticServer) => {
  const start = instance.start();

  if (!localWebServer) {
    await start;

    return;
  }

  let timeout: NodeJS.Timeout | undefined;

  try {
    await Promise.race([
      start,
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(SERVER_START_TIMED_OUT), SERVER_START_TIMEOUT);
      }),
    ]);
  } catch (e) {
    if (e === SERVER_START_TIMED_OUT) {
      const late: LateLighttpd = { instance, start };

      lateLighttpd = late;
      // Reporting back frees the native semaphore. A crash leaves nothing to adopt, so forget it;
      // a launch leaves it ACTIVE for tryAdoptLateLighttpd.
      start.catch(() => {
        if (lateLighttpd === late) {
          lateLighttpd = null;
        }
      });
    }

    throw e;
  } finally {
    timeout && clearTimeout(timeout);
  }
};

/**
 * Does anything actually answer on the runner's port?
 *
 * The only honest way to tell a live server from a dead one: the native module's own bookkeeping
 * survives a JS reload (iOS keeps the process), so `started`/`server` can describe a lighttpd that
 * another JS context has since shut down.
 */
const isStaticServerReachable = async (timeoutMs = 2000): Promise<boolean> => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${SERVER_ORIGIN}/index.html?probe=${Date.now()}`, {
      signal: controller.signal,
      headers: { 'Cache-Control': 'no-cache' },
    });

    return response.ok;
  } catch (e) {
    return false;
  } finally {
    clearTimeout(timeout);
  }
};

/**
 * stop() that cannot hang. A CRASHED instance returns early on the JS side, and the iOS native
 * stop has no else-branch when its server ivar is nil - its promise then never settles at all.
 */
const safeStopServer = async (instance: StaticServer | null, timeoutMs = 5000) => {
  if (!instance || instance.state !== STATES.ACTIVE) {
    return;
  }

  await Promise.race([
    instance.stop('webrunner-restart').catch(() => undefined),
    new Promise(resolve => setTimeout(resolve, timeoutMs)),
  ]);
};

/**
 * Hand the next JS context a free port. On iOS RNRestart.Restart() keeps the unix process alive,
 * so without this the new context boots on top of a still-registered lighttpd: its start() fails
 * with 'Another Server instance is active' while this context's teardown shuts that very server
 * down, and the app is left pointing at a dead origin with `started` latched true.
 *
 * The bookkeeping is reset right away; the native teardown is queued behind any start loop still
 * running, which notices the new generation and cleans up after itself first.
 */
export const stopStaticServerForRestart = (timeoutMs = 5000) => {
  const current = server;
  const wasFallbackServerActive = isFallbackServerActive;

  serverGeneration += 1;
  server = null;
  started = false;
  serverReadyPromise = null;
  isFallbackServerActive = false;
  recordStartupEvent('server: stopped for restart');

  return enqueueServerOperation(async () => {
    await safeStopServer(current, timeoutMs);

    // A late lighttpd that came up but was never adopted is serving the port all the same. One
    // still pending is left alone: stopping it would block on its semaphore.
    const late = lateLighttpd;

    if (late && late.instance.state === STATES.ACTIVE) {
      lateLighttpd = null;
      await safeStopServer(late.instance, timeoutMs);
    }

    if (wasFallbackServerActive) {
      await localWebServer?.stop().catch(() => undefined);
    }
  });
};

/**
 * Is the handler actually working on the runner right now - starting the server, retry chain
 * included, or repairing it?
 *
 * App.tsx asks this before it replaces the spinner with the recovery panel. A first launch on a
 * slow device can legitimately spend the better part of a minute inside the start retries, and a
 * panel announcing that the app is stuck while it is visibly still trying is alarming for nothing.
 * Sitting in a backoff between chains deliberately does not count: a chain that keeps failing
 * would otherwise suppress the panel forever, and that is the one case that needs it.
 */
export const isRunnerStartupInFlight = () => serverReadyPromise !== null || isRecovering;

export class WebRunnerHandler {
  eventEmitter?: EventEmitter;
  webRef?: React.RefObject<WebView<{}> | undefined>;
  state?: WebRunnerGlobalState;
  runnerState: WebRunnerState = {};
  lastTimeResponse?: number;
  lastActiveTime?: number;
  pingTimeout?: NodeJS.Timeout;
  outOfResponseTimeTimeout?: NodeJS.Timeout;
  pingInterval?: NodeJS.Timeout;
  resumePingTimeout?: NodeJS.Timeout;
  status: 'inactive' | 'activating' | 'active' = 'inactive';
  dispatch?: React.Dispatch<WebRunnerControlAction>;
  shouldReloadHandler: boolean = false;
  isBackupOnInit = false;
  androidBundleReadyPromise: Promise<void> = Promise.resolve();
  activateRetryTimeout?: NodeJS.Timeout;
  activateAttempts = 0;
  // Identifies the current active() call. A sleep() in between makes an earlier one's outcome
  // irrelevant: it must neither mount the runner again nor schedule a retry behind the new one.
  activationId = 0;
  readyWatchdog?: NodeJS.Timeout;
  recoveryAttempts = 0;
  private restoreFailures = 0;
  loadFailureCount = 0;

  constructor() {
    if (Platform.OS === 'android') {
      if (completeBackUpData) {
        this.androidBundleReadyPromise = this.prepareAndroidBundle();
      }
    }

    AppState.addEventListener('change', this.onAppStateChange);
    setRunnerSnapshotProvider(() => ({
      server: describeServer(),
      startInFlight: serverReadyPromise !== null,
      recovering: isRecovering,
      handlerStatus: this.status,
      runnerStatus: this.runnerState.status,
      recoveryAttempts: this.recoveryAttempts,
      loadFailures: this.loadFailureCount,
    }));
  }

  private async prepareAndroidBundle() {
    const BUNDLE_PATH = isDevMode ? 'DevModeWeb.bundle' : 'Web.bundle';
    const ANDROID_BUNDLE_PATH = `${RNFS.DocumentDirectoryPath}/${BUNDLE_PATH}/site`;
    try {
      // Decide by comparing the shipped files with the copy on disk, not by app
      // version. index.html names the content-hashed runner chunk, so it changes
      // exactly when the runner changes. Keying this on the version instead meant
      // that installing over an existing app kept serving the previously copied
      // runner, because versionName and versionCode stay put across builds -- an
      // updated web-runner simply never reached the WebView.
      // The locale JSON is fetched by the runner at runtime and is not hashed into
      // index.html, so a locale-only update (a background error string patched in
      // place) needs its own comparison or it never reaches the WebView either.
      const FRESHNESS_FILES = ['index.html', 'locales/en/translation.json'];
      let isUpToDate = true;

      for (const file of FRESHNESS_FILES) {
        if (!(await RNFS.exists(`${ANDROID_BUNDLE_PATH}/${file}`))) {
          isUpToDate = false;
          break;
        }

        const shipped = await RNFS.readFileAssets(`${BUNDLE_PATH}/site/${file}`, 'utf8');
        const copied = await RNFS.readFile(`${ANDROID_BUNDLE_PATH}/${file}`, 'utf8');

        if (shipped !== copied) {
          isUpToDate = false;
          break;
        }
      }

      if (isUpToDate) {
        return;
      }

      await copyAndroidWebBundle(BUNDLE_PATH);
      started = false;
    } catch (e) {
      console.warn('Failed to prepare Android WebRunner bundle', e);
    }
  }

  update(globalState: WebRunnerGlobalState, dispatch: React.Dispatch<WebRunnerControlAction>) {
    this.state = globalState;
    this.runnerState = globalState.stateRef.current || {};
    this.webRef = globalState.runnerRef;
    this.eventEmitter = globalState.eventEmitter;
    this.dispatch = dispatch;
  }

  active() {
    if (this.status !== 'inactive') {
      return;
    }

    const activation = ++this.activationId;

    this.status = 'activating';
    this.activateRetryTimeout && clearTimeout(this.activateRetryTimeout);

    this.serverReady()
      .then(() => {
        if (activation !== this.activationId) {
          return;
        }

        this.activateAttempts = 0;
        recordStartupEvent('webview: open runner page');
        this.dispatch && this.dispatch({ type: 'active' });
        this.status = 'active';
        this.startReadyWatchdog();
      })
      .catch(e => {
        if (activation !== this.activationId) {
          return;
        }

        // Going back to 'inactive' is the whole point: the status used to stay at 'activating'
        // after a rejected serverReady(), and since active() only runs while 'inactive', nothing
        // could ever ask again - no WebView was mounted and the app sat on the spinner for good.
        console.warn('### WebRunner server start failed', e);
        this.status = 'inactive';

        const delay = Math.min(30000, 3000 * 2 ** this.activateAttempts);

        recordStartupEvent(`server: start gave up, retry in ${delay / 1000}s: ${describeError(e)}`);
        this.activateAttempts += 1;
        this.activateRetryTimeout = setTimeout(() => this.active(), delay);
      });
  }

  sleep() {
    this.activationId += 1;
    this.stopPing();
    this.clearReadyWatchdog();
    this.activateRetryTimeout && clearTimeout(this.activateRetryTimeout);
    this.activateRetryTimeout = undefined;
    recordStartupEvent('webview: closed');
    this.dispatch && this.dispatch({ type: 'sleep' });
    this.status = 'inactive';
  }

  reload() {
    recordStartupEvent('webview: reload');
    this.webRef?.current?.reload();
    // Stop claiming crypto_ready: the reducer's 'rerender' path writes this, the direct reload
    // here never did, and a stale crypto_ready makes recoverRunner's own guard - and the resume
    // branch of onAppStateChange - trust a runner that is being torn down. A reload that lands
    // nowhere then left nothing at all watching it.
    this.runnerState.status = 'reloading';
    this.eventEmitter?.emit('update-status', 'reloading');
    // A reload that leads nowhere is the common shape of this bug, so let the watchdog judge it.
    this.startReadyWatchdog();
    console.debug('Reload the web-runner');
  }

  /**
   * A WebView load failure (unreachable origin, 4xx/5xx, a dead content process). Bounded, but no
   * longer one-shot: the first failure used to consume the only repair attempt this JS context
   * had, so anything that failed twice stayed broken until the process was killed.
   */
  onLoadFailure(reason: string) {
    if (this.loadFailureCount >= LOAD_FAILURE_MAX_RECOVERIES) {
      return;
    }

    // Only a dead page may overrule a runner that last reported crypto_ready. Process death is
    // proof the page is gone, so clearing the status there lets recoverRunner past its guard -
    // that guard exists to stop a repair from tearing down a working runner, and a navigation
    // error is not proof of anything: iOS already filters cancelled navigations and reports
    // onHttpError for the main frame only, and whatever is left the ping will catch. Not emitted
    // on purpose either - the repair emits 'sleep' itself once it really tears the WebView down.
    const isPageGone = reason === 'contentProcessDidTerminate' || reason === 'renderProcessGone';

    if (isPageGone && this.runnerState.status === 'crypto_ready') {
      this.runnerState.status = 'reloading';
    }

    const attempt = (this.loadFailureCount += 1);

    // recoverRunner logs and swallows its own failures; the catch is only here so the promise is
    // never floating.
    setTimeout(() => {
      this.recoverRunner(reason).catch(() => undefined);
    }, Math.min(8000, 500 * 2 ** (attempt - 1)));
  }

  // Retry once with a fresh page, then let the user retry without resetting
  // settings. A lost bridge response and an explicit failure share this limit.
  private onRestoreFailure() {
    this.stopPing();
    this.clearReadyWatchdog();
    this.runnerState.status = 'restore_failed';
    this.restoreFailures += 1;

    if (this.restoreFailures === 1) {
      this.startReadyWatchdog(1500);
    } else {
      this.eventEmitter?.emit('update-status', 'restore_failed');
    }
  }

  /**
   * Fires when the runner has gone *silent*, not merely slow. The deadline is generous and every
   * message from the runner pushes it back (see onRunnerMessage): a cold WKWebView boot plus the
   * keyring restore can run well past twenty seconds on a real device, and tearing that down
   * mid-boot only starts the same wait again - with restartAllHandlers() on top.
   */
  startReadyWatchdog(delay = 45000) {
    this.clearReadyWatchdog();
    this.readyWatchdog = setTimeout(() => {
      if (this.runnerState.status === 'require_restore') {
        recordStartupEvent('restore: timed out');
        this.onRestoreFailure();

        return;
      }

      this.recoverRunner('ready-timeout').catch(() => undefined);
    }, delay);
  }

  clearReadyWatchdog() {
    this.readyWatchdog && clearTimeout(this.readyWatchdog);
    this.readyWatchdog = undefined;
  }

  /**
   * Resume after a long background, on the platforms where the app is not restarted outright.
   *
   * The static server has just been stopped, so whatever the runner last reported is stale by
   * construction: recoverRunner's own guard - there to avoid tearing down a live runner - would
   * otherwise see crypto_ready and skip the repair. Emitting the status as well is deliberate:
   * the app really is not ready until the WebView reports back, and the loading screen saying so
   * is the honest version of what the restart used to look like.
   */
  async restartAfterLongBackground() {
    recordStartupEvent('app: long-background repair');
    this.runnerState.status = 'reloading';
    this.eventEmitter?.emit('update-status', 'reloading');

    await this.recoverRunner('long-background');
  }

  async restartServer() {
    await stopStaticServerForRestart();

    return this.serverReady();
  }

  /**
   * The one repair path: probe the port, rebuild the server if it is gone, then remount the
   * WebView. Nothing else watched for "mounted but crypto_ready never arrived" - startPing only
   * runs after crypto_ready, so a runner that never got there had no way back.
   */
  async recoverRunner(reason: string) {
    if (isRecovering || this.runnerState.status === 'crypto_ready') {
      return;
    }

    // Never repair in the background: iOS can suspend mid-flight, and a server started there may
    // not survive to the next foreground - the resume path arms the watchdog again anyway.
    if (AppState.currentState !== 'active') {
      this.startReadyWatchdog();

      return;
    }

    isRecovering = true;
    this.recoveryAttempts += 1;
    console.warn(`### WebRunner recovery (${reason}) attempt ${this.recoveryAttempts}`);
    recordStartupEvent(`recovery: ${reason} (attempt ${this.recoveryAttempts})`);

    try {
      const isReachable = await isStaticServerReachable();

      recordStartupEvent(`recovery: server ${isReachable ? 'answers' : 'does not answer'}`);

      if (!isReachable) {
        await this.restartServer();
      }

      this.sleep();
      this.active();
    } catch (e) {
      console.warn('### WebRunner recovery failed', e);
      recordStartupEvent(`recovery: failed: ${describeError(e)}`);
    } finally {
      isRecovering = false;
      this.startReadyWatchdog(Math.min(120000, 45000 * this.recoveryAttempts));
    }
  }

  async waitForIndexHtml(dir: string, retry = 20) {
    for (let i = 0; i < retry; i++) {
      const ok = await RNFS.exists(`${dir}/index.html`);
      if (ok) return true;
      await new Promise(r => setTimeout(r, 300));
    }
    return false;
  }

  async serverReady(): Promise<boolean> {
    if (isServerUp()) {
      return true;
    }

    if (serverReadyPromise) {
      return serverReadyPromise;
    }

    const generation = serverGeneration;
    const promise = enqueueServerOperation(() => this.startServer(generation));

    serverReadyPromise = promise;

    try {
      return await promise;
    } catch (e) {
      // Overtaken by a restart. The server this caller is waiting for is the one after it, so wait
      // for that one instead of reporting a failure that is not one.
      if (e === SERVER_START_SUPERSEDED) {
        return this.serverReady();
      }

      throw e;
    } finally {
      // Only our own: a restart may already have handed the slot to the next loop.
      if (serverReadyPromise === promise) {
        serverReadyPromise = null;
      }
    }
  }

  private async startServer(generation: number): Promise<boolean> {
    const assertCurrent = () => {
      if (generation !== serverGeneration) {
        throw SERVER_START_SUPERSEDED;
      }
    };

    assertCurrent();

    if (isServerUp()) {
      return true;
    }

    if (Platform.OS === 'android') {
      await this.androidBundleReadyPromise;
      assertCurrent();
    }

    const BUNDLE_PATH = isDevMode ? 'DevModeWeb.bundle' : 'Web.bundle';
    const fileDir = Platform.OS === 'android'
      ? `${RNFS.DocumentDirectoryPath}/${BUNDLE_PATH}/site`
      : `${RNFS.MainBundlePath}/${BUNDLE_PATH}/site`;

    let hasIndexHtml = false;

    for (let i = 0; i < 20; i++) {
      if (await RNFS.exists(`${fileDir}/index.html`)) {
        hasIndexHtml = true;
        break;
      }

      await sleep(300);
    }

    assertCurrent();
    recordStartupEvent(hasIndexHtml ? 'server: starting' : `server: starting, but ${BUNDLE_PATH} has no index.html`);

    let lastError: unknown;
    // Once the fallback has failed in this loop, lighttpd is worth trying again even where it is not
    // preferred: a remembered preference for the fallback must never be what keeps the app stuck.
    let hasFallbackFailed = false;

    for (let attempt = 1; attempt <= SERVER_START_MAX_ATTEMPTS; attempt++) {
      // A lighttpd that missed its deadline may have come up since the last attempt.
      if (tryAdoptLateLighttpd()) {
        return true;
      }

      await safeStopServer(server);
      assertCurrent();
      server = null;
      started = false;

      if (canStartLighttpd() && (!localWebServer || !preferFallbackServer || hasFallbackFailed)) {
        // Not published as `server` until it is up: a teardown must never find one mid-start.
        const instance = new StaticServer({ port: WEB_SERVER_PORT, fileDir });
        let error: unknown;

        try {
          await startLighttpd(instance);
        } catch (e) {
          error = e;
        }

        if (generation !== serverGeneration) {
          // Overtaken by a restart while starting. Nobody else knows about this instance.
          if (error === undefined) {
            await safeStopServer(instance);
          }

          throw SERVER_START_SUPERSEDED;
        }

        if (error === undefined) {
          server = instance;
          started = true;
          isFallbackServerActive = false;
          clearLighttpdFailures();
          recordStartupEvent('server: up (lighttpd)');

          return true;
        }

        lastError = error;

        // A server from a previous JS context is still registered natively. Only treat that as
        // success when it really answers - it used to be trusted blindly, and the old context's
        // teardown is racing to shut down that exact server, which left the app on a dead port
        // with no way back: serverReady() short-circuits on `started && server` forever.
        if (isServerConflict(error)) {
          const isReachable = await isStaticServerReachable();

          assertCurrent();

          if (isReachable) {
            server = instance;
            started = true;
            recordStartupEvent('server: up (reused a lighttpd still registered natively)');

            return true;
          }

          console.warn(`### WebRunner server conflict, survivor unreachable (attempt ${attempt})`);
          recordStartupEvent(`server: lighttpd attempt ${attempt}: conflict, old server does not answer`);
        } else {
          console.warn(`### WebRunner server start failed (attempt ${attempt})`, error);
          recordStartupEvent(`server: lighttpd attempt ${attempt} failed: ${describeError(error)}`);
          countLighttpdFailure();
        }
      }

      if (localWebServer) {
        let error: unknown;

        try {
          await localWebServer.start(WEB_SERVER_PORT, fileDir);
        } catch (e) {
          error = e;
        }

        if (generation !== serverGeneration) {
          // Overtaken by a restart. The teardown queued behind this loop has not run yet, so the
          // fallback running now can only be the one this loop just started.
          if (error === undefined) {
            await localWebServer.stop().catch(() => undefined);
          }

          throw SERVER_START_SUPERSEDED;
        }

        if (error === undefined) {
          isFallbackServerActive = true;
          started = true;
          // It works where lighttpd did not (or was not tried): keep it for this process.
          preferFallbackServer = true;

          if (lastError !== undefined) {
            console.warn('### WebRunner serving the runner from the fallback server', lastError);
          }

          recordStartupEvent('server: up (fallback)');

          return true;
        }

        console.warn(`### WebRunner fallback server failed (attempt ${attempt})`, error);
        recordStartupEvent(`server: fallback attempt ${attempt} failed: ${describeError(error)}`);
        lastError = error;
        hasFallbackFailed = true;

        // Most likely the port is held by the lighttpd that missed its deadline and is now
        // finishing its start after all. Give it the time to, then take it over.
        if (lateLighttpd) {
          await waitAtMost(lateLighttpd.start, LATE_LIGHTTPD_GRACE);
          assertCurrent();

          if (tryAdoptLateLighttpd()) {
            return true;
          }
        }
      }

      if (attempt < SERVER_START_MAX_ATTEMPTS) {
        await sleep(Math.min(4000, 500 * 2 ** (attempt - 1)));
        assertCurrent();
      }
    }

    throw lastError;
  }

  ping() {
    this.webRef?.current?.injectJavaScript(
      `window.postMessage(${JSON.stringify({
        id: getId(),
        message: 'mobile(ping)',
        request: null,
        origin: undefined,
      })})`,
    );
  }

  startPing(pingInterval: number = 30000, timeCheck: number = 3000, pingTimeout: number = 15000) {
    this.stopPing();
    this.lastTimeResponse = undefined;
    this.pingInterval && clearInterval(this.pingInterval);
    this.pingInterval = setInterval(() => {
      this.ping();
      this.pingCheck(timeCheck, pingTimeout);
    }, pingInterval);

    // this.startPingCheck(timeout, directTimeCheck);
  }

  stopPing() {
    this.pingInterval && clearInterval(this.pingInterval);
    this.pingTimeout && clearTimeout(this.pingTimeout);
    this.clearResumePingTimeout();
    this.clearOutOfResponseTimeTimeout();
  }

  clearResumePingTimeout() {
    this.resumePingTimeout && clearTimeout(this.resumePingTimeout);
    this.resumePingTimeout = undefined;
  }

  clearOutOfResponseTimeTimeout() {
    this.outOfResponseTimeTimeout && clearTimeout(this.outOfResponseTimeTimeout);
  }

  pingCheck(timeCheck: number = 999, timeout = 9999, maxRetry = 3) {
    const flag = {
      retry: 0,
    };

    const check = () => {
      this.pingTimeout && clearTimeout(this.pingTimeout);

      this.pingTimeout = setTimeout(() => {
        const offsetTime = this.lastTimeResponse ? new Date().getTime() - this.lastTimeResponse : 0;
        if (offsetTime > timeout || offsetTime === 0) {
          if (flag.retry < maxRetry) {
            this.ping();
            check();
            flag.retry += 1;
          } else {
            this.reload();
          }
        } else {
          flag.retry = 0;
        }
      }, timeCheck);
    };

    check();
  }

  rerender() {
    this.dispatch && this.dispatch({ type: 'rerender' });
  }

  onRunnerMessage(eventData: NativeSyntheticEvent<WebViewMessage>) {
    if (isWebRunnerAlive(eventData)) {
      this.clearOutOfResponseTimeTimeout();

      if (AppState.currentState === 'active') {
        // Save the lastTimeResponse to check it later
        this.lastTimeResponse = new Date().getTime();

        this.outOfResponseTimeTimeout = setTimeout(() => {
          this.eventEmitter?.emit('update-status', 'out_of_response_time');
        }, ACCEPTABLE_RESPONSE_TIME);
      }
    }

    listenMessage(JSON.parse(eventData.nativeEvent.data), this.eventEmitter, (unHandleData: Message['data']) => {
      if (!this.runnerState) {
        this.runnerState = {};
      }
      const { id, response } = unHandleData as { id: string; response: Object };
      if (id === '0') {
        const statusData = response as { status: WebRunnerStatus; targets?: RestoreTargets };
        const webViewStatus = statusData?.status;
        this.runnerState.status = webViewStatus;

        console.debug(`### Web Runner Status: ${webViewStatus}`);
        recordStartupEvent(`runner: ${webViewStatus}`);

        if (webViewStatus === 'restore_failed') {
          this.onRestoreFailure();

          return true;
        }

        this.eventEmitter?.emit('update-status', webViewStatus);
        if (webViewStatus === 'require_restore') {
          this.startReadyWatchdog();
          restoreStorageData(statusData.targets);
          if (statusData.targets?.storage !== false) {
            notifyUnstable();
          }
        } else if (webViewStatus === 'crypto_ready') {
          this.clearReadyWatchdog();
          this.restoreFailures = 0;
          this.recoveryAttempts = 0;
          this.activateAttempts = 0;
          this.loadFailureCount = 0;

          if (this.shouldReloadHandler) {
            restartAllHandlers();
          }
          this.shouldReloadHandler = true;
          this.startPing();

          if (!this.isBackupOnInit) {
            triggerBackupOnInit();
            this.isBackupOnInit = true;
          }
        } else {
          this.stopPing();
          // Progress, not readiness. The runner is talking, so it is booting rather than gone -
          // give it a fresh window instead of letting the deadline armed by active()/reload()
          // expire in the middle of a boot it would have finished.
          this.startReadyWatchdog();
        }

        return true;
      } else if (id === '-1') {
        const info = response as { url: string; version: string; userAgent: string };
        console.debug('### Web Runner Info:', info);
        this.runnerState.url = info.url;
        this.runnerState.version = info.version;
        this.runnerState.userAgent = info.userAgent;
        recordRunnerVersion(info.version);
        if (Platform.OS === 'android') {
          const needUpdateChrome = parseInt(info.userAgent.match(/Chrom(e|ium)\/([0-9]+)\./)?.[2] || '0', 10);
          if (needUpdateChrome !== 0) {
            setTimeout(
              () => DeviceEventEmitter.emit(NEED_UPDATE_CHROME, needUpdateChrome <= WEBVIEW_ANDROID_SYSTEM_MIN_VERSION),
              500,
            );
          }
        }

        return true;
      } else if (id === '-2') {
        console.debug('### Web Runner Console:', ...(response as any[]));
        return true;
      } else if (response === 'mobile:ping') {
        console.log('mobile:ping');
        console.debug('### Web Runner Ping', this.lastTimeResponse);
        return true;
      } else {
        return false;
      }
    });
  }

  private onAppStateChange = (state: AppStateStatus) => {
    const now = Date.now();
    mmkvStore.set('runnerState', `${this.runnerState.status}`);
    recordStartupEvent(`app: ${state}`);
    if (state === 'active') {
      this.clearResumePingTimeout();

      if (isLongBackgroundRepairPending) {
        isLongBackgroundRepairPending = false;

        return;
      }

      if (this.runnerState.status === 'restore_failed' && this.restoreFailures > 1) {
        return;
      }

      if (this.lastActiveTime && now - this.lastActiveTime > LONG_TIMEOUT) {
        this.reload();
      } else if (this.runnerState.status === 'crypto_ready') {
        this.ping();
        this.startPing();
      } else {
        // Not ready on resume: ping later as before, but also let the watchdog repair it if the
        // runner never reports back - this branch used to install no recovery of any kind.
        this.startReadyWatchdog();
        this.resumePingTimeout = setTimeout(() => {
          this.ping();
          this.startPing();
        }, 15000);
      }
    } else {
      this.lastActiveTime = now;
      this.stopPing();
      this.clearReadyWatchdog();
    }
  }
}
