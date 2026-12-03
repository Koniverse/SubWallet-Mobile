package app.subwallet.mobile.nativeModules;

import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;

import java.io.File;

import fi.iki.elonen.NanoHTTPD;

/**
 * Fallback for the web runner's static server, for devices where lighttpd will not start.
 *
 * The runner is normally served by lighttpd (@dr.pogodin/react-native-static-server). When that
 * fails, the app used to sit on the splash for good. This serves the same directory on the same
 * loopback port from plain Java - as the app did before lighttpd - so the runner keeps its origin,
 * and with it the localStorage and IndexedDB that hold the user's accounts.
 */
public class RCTLocalWebServer extends ReactContextBaseJavaModule {
  // One per process, like the native server it stands in for: a JS reload has to find and replace
  // it rather than leave a second one holding the port.
  private static StaticFileServer server;

  RCTLocalWebServer(ReactApplicationContext context) {
    super(context);
  }

  @Override
  public String getName() {
    return "LocalWebServer";
  }

  @ReactMethod
  public void start(double port, String root, Promise promise) {
    synchronized (RCTLocalWebServer.class) {
      stopServer();

      StaticFileServer next = null;

      try {
        next = new StaticFileServer((int) port, new File(root));

        // Returns once the socket is bound, and throws if it cannot be.
        next.start(NanoHTTPD.SOCKET_READ_TIMEOUT, true);
        server = next;
        promise.resolve(null);
      } catch (Exception e) {
        // NanoHTTPD creates its ServerSocket before binding it and does not close it when the bind
        // fails, so every failed start would leak a descriptor - and a busy port is retried for as
        // long as the app is stuck on the splash.
        if (next != null) {
          next.stop();
        }

        promise.reject("E_LOCAL_WEB_SERVER_START", e.getMessage(), e);
      }
    }
  }

  @ReactMethod
  public void stop(Promise promise) {
    synchronized (RCTLocalWebServer.class) {
      stopServer();
    }

    promise.resolve(null);
  }

  private static void stopServer() {
    if (server != null) {
      server.stop();
      server = null;
    }
  }
}
