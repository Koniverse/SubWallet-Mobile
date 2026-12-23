import { mobileBackup, mobileRestore } from '../messaging';
import { createMMKV } from 'react-native-mmkv';
import { Storage } from 'redux-persist';
import { addLazy } from '@subwallet/extension-base/utils/lazy';
import { isDevModeAvailable } from 'constants/devMode';
import { describeError, recordStartupEvent } from 'providers/WebRunnerProvider/startupDiagnostics';

const storage = createMMKV();

export const mmkvStore = storage;

export const mmkvReduxStore: Storage = {
  setItem: (key, value) => {
    storage.set(key, value);
    return Promise.resolve();
  },
  getItem: key => {
    const value = storage.getString(key);
    return Promise.resolve(value || null);
  },
  removeItem: key => {
    storage.remove(key);
    return Promise.resolve();
  },
};

export const BACKUP_BLACKLIST: string[] = ['mobile(storage.backup)'];
export const BACKUP_WHITELIST: string[] = [
  // Chain events
  'pri(chainService.upsertChain)',
  'pri(chainService.enableChains)',
  'pri(chainService.enableChain)',
  'pri(chainService.disableChains)',
  'pri(chainService.disableChain)',
  'pri(chainService.removeChain)',
  'pri(chainService.deleteCustomAsset)',
  'pri(chainService.upsertCustomAsset)',
  'pri(chainService.resetDefaultChains)',
  'pri(chainService.disableAllChains)',

  // Assets events
  'pri(assetSetting.update)',

  // Account events
  'pri(authorize.approveV2)',
  'pri(authorize.changeSiteAll)',
  'pri(authorize.changeSite)',
  'pri(authorize.changeSitePerAccount)',
  'pri(authorize.changeSitePerSite)',
  'pri(authorize.changeSiteBlock)',
  'pri(authorize.forgetSite)',
  'pri(authorize.forgetAllSite)',
  'pri(authorize.rejectV2)',
  'pri(authorize.toggle)',
  'pri(accounts.create.suriV2)',
  'pri(accounts.create.externalV2)',
  'pri(accounts.create.hardwareV2)',
  'pri(accounts.create.hardwareMultiple)',
  'pri(accounts.create.withSecret)',
  'pri(accounts.forget)',
  'pri(accounts.ton.version.change)',
  'pri(accounts.json.restoreV2)',
  'pri(accounts.json.batchRestoreV2)',
  'pri(accounts.saveCurrentProxy)',
  'pri(accounts.derive.createV3)',
  'pri(addressBook.saveRecent)',
  'pri(addressBook.edit)',
  'pri(addressBook.delete)',

  // Settings events
  'pri(settings.changeBalancesVisibility)',
  'pri(settings.saveAccountAllLogo)',
  'pri(settings.saveTheme)',
  'pri(settings.saveBrowserConfirmationType)',
  'pri(settings.saveCamera)',
  'pri(settings.saveAutoLockTime)',
  'pri(settings.saveUnlockType)',
  'pri(settings.saveEnableChainPatrol)',
  'pri(settings.saveLanguage)',
  'pri(settings.saveShowZeroBalance)',
  'pri(settings.saveShowBalance)',
  'pri(settings.saveNotificationSetup)',
  'pri(settings.update.allowOneSign)',

  // Confirmation events
  'pri(confirmations.complete)',

  // Keyring events
  'pri(keyring.change)',
  'pri(keyring.migrate)',
  'pri(keyring.reset)',
  'pri(signing.approve.passwordV2)',
  'pri(accounts.derive.create.multiple)',
  'pub(token.add)',

  // WalletConnect events
  'pri(walletConnect.session.approve)',
  'pri(walletConnect.session.disconnect)',

  // Others
  'pri(campaign.banner.complete)',
];

export const needBackup = (message: string): boolean => {
  return BACKUP_WHITELIST.includes(message);
};

// Backup and restore data
export const backupStorageData = (
  forceBackup: boolean = false,
  markAppIsSetup: boolean = true,
  callback?: () => void,
) => {
  mobileBackup()
    .then(response => {
      if (typeof response.storage !== 'string') {
        return;
      }
      const preBackupData = JSON.parse(response.storage);
      const isAccount = Object.keys(preBackupData).find((item: string) => item.startsWith('account:'));
      if ((isAccount && preBackupData['keyring:subwallet']) || forceBackup) {
        const lastBackupTime = new Date();
        mmkvStore.set('backup-indexedDB', response.indexedDB);
        mmkvStore.set('backup-localstorage', response.storage);
        mmkvStore.set('webRunnerLastBackupTime', lastBackupTime.toString());
        mmkvStore.set('webRunnerLastBackupTimestamp', lastBackupTime.getTime());
        mmkvStore.set('app-is-setup', markAppIsSetup);
        callback && callback();
        // console.debug('** Backup storage data success');
      }
    })
    .catch(e => console.debug('** Backup storage data error:', e));
};

export const triggerBackup = (message = '*** Backup storage') => {
  addLazy(
    'backupStorageData',
    () => {
      console.debug(message);
      backupStorageData();
    },
    3000,
    9000,
    false,
  );
};

export const triggerBackupOnInit = () => {
  const lastBackupTimestamp = mmkvStore.getNumber('webRunnerLastBackupTimestamp');
  // Backup logic with device not ios 17
  if (!lastBackupTimestamp) {
    triggerBackup('*** Backup storage on init');
  }
};

export interface RestoreTargets {
  storage: boolean;
  indexedDB: boolean;
}

// Older runners don't report which store was lost. Preserve their original protocol.
export const restoreStorageData = (targets?: RestoreTargets) => {
  const indexedDB = targets?.indexedDB === false ? undefined : mmkvStore.getString('backup-indexedDB');
  const localstorage = targets?.storage === false ? undefined : mmkvStore.getString('backup-localstorage');
  // Sizes only: whether there was a backup to restore at all, and whether it is big enough to matter.
  const kb = (data?: string) => (data ? `${Math.ceil(data.length / 1024)} KB` : 'none');

  recordStartupEvent(`restore: sent (storage ${kb(localstorage)}, db ${kb(indexedDB)})`);
  mobileRestore({ indexedDB, storage: localstorage })
    .then(() => {
      console.debug('** Restore storage data success');
      recordStartupEvent('restore: done');
      mmkvStore.set('webRunnerLastRestoreTime', new Date().toString());
    })
    .catch(e => {
      console.debug('** Restore storage data error:', e);
      recordStartupEvent(`restore: failed: ${describeError(e)}`);
    });
};

// MKT Campaign flags for iOS 17 when reset data happen
const bannerSlugKey = 'bannerSlugs';
export const setBannerSlugs = (newSlug: string) => {
  const bannerSlugs = getBannerSlugs() || [];
  bannerSlugs.push(newSlug);
  mmkvStore.set(bannerSlugKey, JSON.stringify(bannerSlugs));
};
export const getBannerSlugs = () => {
  let bannerSlugs = mmkvStore.getString(bannerSlugKey);
  try {
    bannerSlugs = JSON.parse(bannerSlugs ?? '');
  } catch (error) {
    bannerSlugs = undefined;
  }

  return bannerSlugs as string[] | undefined;
};

export const tokenDetailBannerKey = 'hideTokenDetailBanner';
export const setHideBanner = (key: string, value: string) => {
  const campaignId = getHideBanner(key) || [];
  campaignId.push(value);
  mmkvStore.set(key, JSON.stringify(campaignId));
};
export const getHideBanner = (key: string) => {
  let campaignId = mmkvStore.getString(key);
  try {
    campaignId = JSON.parse(campaignId ?? '');
  } catch (error) {
    campaignId = undefined;
  }

  return campaignId as string[] | undefined;
};
export const devMode = (isDevMode: boolean) => {
  mmkvStore.set('DEV_MODE', isDevMode);
};
export const getDevMode = () => {
  // Dev Mode serves the web runner out of DevModeWeb.bundle, which ordinary release
  // builds do not ship. Ignore a stored flag such a build cannot honour, otherwise
  // anyone who turned Dev Mode on before updating is left with a runner that never
  // starts, on a screen that no longer offers a way to turn it back off.
  if (!isDevModeAvailable) {
    return false;
  }

  return mmkvStore.getBoolean('DEV_MODE') ?? false;
};
export const getStaticContentByDevMode = () => {
  const isDevMode = getDevMode();
  return isDevMode ? 'preview' : 'list';
};
