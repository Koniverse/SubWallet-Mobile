import EventEmitter from 'eventemitter3';
import { mobileRestore } from '../../messaging';
import { WebRunnerHandler } from './WebRunnerHandler';
import { notifyUnstable } from './nofifyUnstable';
import { mmkvStore } from '../../utils/storage';

jest.mock('react-native', () => ({
  AppState: { addEventListener: jest.fn(), currentState: 'active' },
  Platform: { OS: 'ios' },
}));
jest.mock('react-native-device-info', () => ({ getVersion: () => 'test', getBuildNumber: () => '1' }));
jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getAllKeys: () => [],
    getBoolean: jest.fn(),
    getNumber: () => 1,
    getString: jest.fn((key: string) => key),
    set: jest.fn(),
  }),
}));
jest.mock('@dr.pogodin/react-native-fs', () => ({}));
jest.mock('@dr.pogodin/react-native-static-server', () => ({}));
jest.mock('@subwallet/extension-base/utils/getId', () => ({}));
jest.mock('@subwallet/extension-base/utils/lazy', () => ({}));
jest.mock('../../constants/devMode', () => ({ isDevModeAvailable: false }));
jest.mock('../../constants/index', () => ({}));
jest.mock('../../messaging', () => ({ mobileRestore: jest.fn().mockResolvedValue(null) }));
jest.mock('../../messaging/base', () => ({
  listenMessage: (data: unknown, _: unknown, onStatus: (value: unknown) => void) => onStatus(data),
  restartAllHandlers: jest.fn(),
}));
jest.mock('./nofifyUnstable', () => ({ notifyUnstable: jest.fn() }));

let runner: WebRunnerHandler;
const statusChanged = jest.fn();

function send(status: string, targets?: { storage: boolean; indexedDB: boolean }) {
  const data = JSON.stringify({ id: '0', response: { status, targets } });

  runner.onRunnerMessage({ nativeEvent: { data } } as Parameters<WebRunnerHandler['onRunnerMessage']>[0]);
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  runner = new WebRunnerHandler();
  runner.eventEmitter = new EventEmitter().on('update-status', statusChanged);
  jest.spyOn(runner, 'recoverRunner').mockResolvedValue(undefined);
});

afterEach(() => {
  runner.stopPing();
  runner.clearReadyWatchdog();
  jest.useRealTimers();
});

test('database recovery never reads the wallet backup or raises a wallet reset alert', () => {
  send('require_restore', { storage: false, indexedDB: true });
  expect(mmkvStore.getString).not.toHaveBeenCalledWith('backup-localstorage');
  expect(mobileRestore).toHaveBeenCalledWith({ indexedDB: 'backup-indexedDB' });
  expect(notifyUnstable).not.toHaveBeenCalled();
});

test('wallet recovery leaves the database alone', () => {
  send('require_restore', { storage: true, indexedDB: false });
  expect(mmkvStore.getString).not.toHaveBeenCalledWith('backup-indexedDB');
  expect(mobileRestore).toHaveBeenCalledWith({ storage: 'backup-localstorage' });
});

test('runners without target flags still receive both backups', () => {
  send('require_restore');
  expect(mobileRestore).toHaveBeenCalledWith({ indexedDB: 'backup-indexedDB', storage: 'backup-localstorage' });
});

test('one retry per failure sequence, then a visible failure until a successful boot', () => {
  send('restore_failed');
  jest.advanceTimersByTime(1500);
  expect(runner.recoverRunner).toHaveBeenCalledTimes(1);
  send('restore_failed');
  expect(statusChanged).toHaveBeenLastCalledWith('restore_failed');
  jest.advanceTimersByTime(120000);
  expect(runner.recoverRunner).toHaveBeenCalledTimes(1);
  send('crypto_ready');
  send('restore_failed');
  jest.advanceTimersByTime(1500);
  expect(runner.recoverRunner).toHaveBeenCalledTimes(2);
});

test('a missing restore response also stops retrying and can recover late', () => {
  send('require_restore');
  jest.advanceTimersByTime(46500);
  send('require_restore');
  jest.advanceTimersByTime(46500);
  expect(runner.recoverRunner).toHaveBeenCalledTimes(1);
  expect(statusChanged).toHaveBeenLastCalledWith('restore_failed');
  send('crypto_ready');
  expect(statusChanged).toHaveBeenLastCalledWith('crypto_ready');
});
