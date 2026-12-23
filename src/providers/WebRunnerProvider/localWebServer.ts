import { NativeModules, Platform } from 'react-native';

type LocalWebServerModule = {
  start: (port: number, root: string) => Promise<void>;
  stop: () => Promise<void>;
};

/**
 * The Java static server that stands in for lighttpd where lighttpd will not start (see
 * android/.../nativeModules/RCTLocalWebServer.java). Android only; undefined everywhere else.
 */
export const localWebServer =
  Platform.OS === 'android' ? (NativeModules.LocalWebServer as LocalWebServerModule | undefined) : undefined;
