import { useCallback, useSyncExternalStore } from 'react';
import { useToast } from 'react-native-toast-notifications';
import { updateChainActiveState } from 'messaging/index';
import i18n from 'utils/i18n/i18n';
import { ChainInfoWithStateAnhStatus } from 'hooks/chain/useChainInfoWithStateAndStatus';

// A toggle can outlive the screen -- the user may navigate away while a request is in
// flight -- so pending rows live at module level, per caller rather than per mount. Keyed
// so that the screens toggling chains do not inherit each other's pending rows.
//
// Written here directly, never through component state: a request that settles after the
// screen unmounted must still release its row. Going through setState lost that release
// (a no-op on an unmounted component), and the next mount picked the row up as pending for
// good -- spinner, disabled, and ignored by toggleChain until the app restarted.
const pendingChainMapCache: Record<string, Record<string, boolean>> = {};
const pendingChainListeners: Record<string, Set<() => void>> = {};
const EMPTY_PENDING_CHAIN_MAP: Record<string, boolean> = Object.freeze({}) as Record<string, boolean>;

const getPendingChainMap = (cacheKey: string) => pendingChainMapCache[cacheKey] || EMPTY_PENDING_CHAIN_MAP;

const updatePendingChainMap = (
  cacheKey: string,
  update: (prevPendingChainMap: Record<string, boolean>) => Record<string, boolean>,
) => {
  pendingChainMapCache[cacheKey] = update(getPendingChainMap(cacheKey));
  pendingChainListeners[cacheKey]?.forEach(listener => listener());
};

const releasePendingChains = (cacheKey: string, slugs: string[]) => {
  updatePendingChainMap(cacheKey, prevPendingChainMap => {
    const nextPendingChainMap = { ...prevPendingChainMap };

    slugs.forEach(slug => {
      delete nextPendingChainMap[slug];
    });

    return nextPendingChainMap;
  });
};

export interface ChainToggle {
  /** Requested state per slug, for rows the backend has not confirmed yet. */
  pendingChainMap: Record<string, boolean>;
  hasPendingChain: boolean;
  isChainPending: (slug: string) => boolean;
  /** The requested state while pending, otherwise the state the backend reports. */
  getChainActiveState: (slug: string) => boolean;
  toggleChain: (slug: string) => void;
}

/** Shared toggle state for the screens that switch chains on and off. */
export default function useChainToggle(
  chainInfoMap: Record<string, ChainInfoWithStateAnhStatus>,
  cacheKey: string,
): ChainToggle {
  const toast = useToast();

  const subscribe = useCallback(
    (listener: () => void) => {
      const listeners = (pendingChainListeners[cacheKey] ??= new Set());

      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    [cacheKey],
  );

  const getSnapshot = useCallback(() => getPendingChainMap(cacheKey), [cacheKey]);

  const pendingChainMap = useSyncExternalStore(subscribe, getSnapshot);

  const isChainPending = useCallback((slug: string) => pendingChainMap[slug] !== undefined, [pendingChainMap]);

  const getChainActiveState = useCallback(
    (slug: string) => pendingChainMap[slug] ?? chainInfoMap[slug]?.active ?? false,
    [chainInfoMap, pendingChainMap],
  );

  const toggleChain = useCallback(
    (slug: string) => {
      // The store, not the render's snapshot: two taps within one render must not both go through.
      if (getPendingChainMap(cacheKey)[slug] !== undefined) {
        return;
      }

      const nextActiveState = !(chainInfoMap[slug]?.active ?? false);

      updatePendingChainMap(cacheKey, prevPendingChainMap => ({ ...prevPendingChainMap, [slug]: nextActiveState }));

      // Release the row when the request settles, the way the extension does, rather
      // than waiting for the store to report the new state. The backend publishes that
      // only after awaiting balance detection and API init, so waiting on it left rows
      // disabled indefinitely with no way to undo them.
      const release = () => releasePendingChains(cacheKey, [slug]);

      const fail = () => {
        console.warn('Toggle network request failed!');
        release();
        toast.show(i18n.notificationMessage.pleaseTryAgain, { type: 'danger' });
      };

      updateChainActiveState(slug, nextActiveState)
        .then(result => (result ? release() : fail()))
        .catch(fail);
    },
    [cacheKey, chainInfoMap, toast],
  );

  return {
    pendingChainMap,
    hasPendingChain: Object.keys(pendingChainMap).length > 0,
    isChainPending,
    getChainActiveState,
    toggleChain,
  };
}
