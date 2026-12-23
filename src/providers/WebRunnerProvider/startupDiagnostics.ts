import { Platform } from 'react-native';
import { getBuildNumber, getVersion } from 'react-native-device-info';

/**
 * An in-memory trail of what the web runner went through since launch, for StartupRecovery.
 *
 * A startup that hangs on a user's phone cannot be reproduced without the phone: the panel shows
 * this trail, and the user can copy it to support, so one screenshot says where it stopped -
 * the static server, the page load, the runner's own boot, or the account list after it. Facts
 * about the startup machinery only: no addresses, keys or storage content ever go in here.
 */

interface StartupEvent {
  at: number;
  text: string;
}

export interface RunnerDiagnosticsSnapshot {
  server: string;
  startInFlight: boolean;
  recovering: boolean;
  handlerStatus: string;
  runnerStatus?: string;
  recoveryAttempts: number;
  loadFailures: number;
}

const launchedAt = Date.now();
const MAX_EVENTS = 24;
// The beginning of the trail (the first server start, the first page load) explains most of what
// follows, so it survives when older events are dropped to make room.
const KEEP_FIRST = 8;
const MAX_TEXT_LENGTH = 180;

const events: StartupEvent[] = [];
let droppedEvents = 0;
let runnerVersion: string | undefined;
let snapshotProvider: (() => RunnerDiagnosticsSnapshot) | undefined;

const since = (at: number) => `t+${((at - launchedAt) / 1000).toFixed(1)}s`;

// Error text can quote its input: a JSON parse error in the runner (JavaScriptCore, V8) echoes a
// fragment of the string it failed on, and during a restore that string is the wallet's storage.
// What was quoted never matters for the diagnosis; that something failed, and how, does.
const redactQuoted = (text: string) => text.replace(/"[^"]*"/g, '"…"');

/** One line for any error shape the runner machinery produces: Error, native rejection, string. */
export const describeError = (e: unknown): string => {
  if (e === undefined || e === null) {
    return 'unknown error';
  }

  if (typeof e === 'string') {
    return redactQuoted(e);
  }

  const error = e as { code?: unknown; message?: unknown; name?: unknown };
  const message = typeof error.message === 'string' && error.message ? error.message : String(e);
  const code = typeof error.code === 'string' || typeof error.code === 'number' ? `[${error.code}] ` : '';

  return redactQuoted(`${code}${message}`);
};

export const recordStartupEvent = (text: string) => {
  events.push({
    at: Date.now(),
    text: text.length > MAX_TEXT_LENGTH ? `${text.slice(0, MAX_TEXT_LENGTH)}…` : text,
  });

  if (events.length > MAX_EVENTS) {
    events.splice(KEEP_FIRST, 1);
    droppedEvents += 1;
  }
};

export const recordRunnerVersion = (version: string | undefined) => {
  runnerVersion = version;
};

/** Registered by the handler, so this module never has to import it (or construct it early). */
export const setRunnerSnapshotProvider = (provider: () => RunnerDiagnosticsSnapshot) => {
  snapshotProvider = provider;
};

// A gate that is still closed is the point of the panel, so it shouts; the rest just reads.
const gate = (value: boolean) => (value ? 'yes' : 'NO');
const yesNo = (value: boolean) => (value ? 'yes' : 'no');

export const formatStartupDiagnostics = (readiness: Record<string, boolean>): string => {
  const lines: string[] = [];

  lines.push(
    `SubWallet ${getVersion()} (${getBuildNumber()}) · ${Platform.OS} ${Platform.Version} · ${since(Date.now())}`,
  );
  lines.push(
    `Ready: ${Object.entries(readiness)
      .map(([name, value]) => `${name} ${gate(value)}`)
      .join(' · ')}`,
  );

  if (snapshotProvider) {
    try {
      const snapshot = snapshotProvider();

      lines.push(
        `Runner: ${snapshot.runnerStatus || 'no status'} · v${runnerVersion || '?'} · handler ${snapshot.handlerStatus}`,
      );
      lines.push(
        `Server: ${snapshot.server} · starting ${yesNo(snapshot.startInFlight)} · recovering ${yesNo(
          snapshot.recovering,
        )} · recoveries ${snapshot.recoveryAttempts} · load failures ${snapshot.loadFailures}`,
      );
    } catch (e) {
      lines.push(`Runner: snapshot failed: ${describeError(e)}`);
    }
  }

  lines.push('Events:');
  events.forEach((event, index) => {
    if (droppedEvents && index === KEEP_FIRST) {
      lines.push(`  … ${droppedEvents} earlier events omitted`);
    }

    lines.push(`${since(event.at)} ${event.text}`);
  });

  return lines.join('\n');
};
