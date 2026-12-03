package app.subwallet.mobile.nativeModules;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

import fi.iki.elonen.NanoHTTPD;

/**
 * Serves one directory over HTTP on the loopback interface, GET and HEAD only.
 *
 * Kept free of Android and React Native classes so it can be exercised on a plain JVM.
 */
final class StaticFileServer extends NanoHTTPD {
  private static final String LOOPBACK_ADDRESS = "127.0.0.1";
  private static final String INDEX_FILE = "index.html";
  private static final String DEFAULT_MIME_TYPE = "application/octet-stream";
  private static final Map<String, String> MIME_TYPES = new HashMap<>();

  static {
    MIME_TYPES.put("html", "text/html; charset=utf-8");
    MIME_TYPES.put("htm", "text/html; charset=utf-8");
    MIME_TYPES.put("js", "application/javascript; charset=utf-8");
    MIME_TYPES.put("mjs", "application/javascript; charset=utf-8");
    MIME_TYPES.put("json", "application/json; charset=utf-8");
    MIME_TYPES.put("map", "application/json; charset=utf-8");
    // WebAssembly.instantiateStreaming() refuses anything else.
    MIME_TYPES.put("wasm", "application/wasm");
    MIME_TYPES.put("css", "text/css; charset=utf-8");
    MIME_TYPES.put("txt", "text/plain; charset=utf-8");
    MIME_TYPES.put("svg", "image/svg+xml");
    MIME_TYPES.put("png", "image/png");
    MIME_TYPES.put("jpg", "image/jpeg");
    MIME_TYPES.put("jpeg", "image/jpeg");
    MIME_TYPES.put("gif", "image/gif");
    MIME_TYPES.put("webp", "image/webp");
    MIME_TYPES.put("ico", "image/x-icon");
    MIME_TYPES.put("woff", "font/woff");
    MIME_TYPES.put("woff2", "font/woff2");
    MIME_TYPES.put("ttf", "font/ttf");
  }

  private final File root;

  StaticFileServer(int port, File root) throws IOException {
    super(LOOPBACK_ADDRESS, port);
    this.root = root.getCanonicalFile();
  }

  @Override
  public Response serve(IHTTPSession session) {
    Method method = session.getMethod();

    if (method != Method.GET && method != Method.HEAD) {
      return newFixedLengthResponse(Response.Status.METHOD_NOT_ALLOWED, MIME_PLAINTEXT, "Method not allowed");
    }

    // Already percent-decoded, with the query string stripped.
    String path = session.getUri();

    if (path == null || path.isEmpty()) {
      path = "/";
    }

    if (path.endsWith("/")) {
      path = path + INDEX_FILE;
    }

    try {
      File file = new File(root, path).getCanonicalFile();

      // Every app on the device can reach a loopback port, so nothing outside the bundle - the
      // rest of the app's private storage included - may be reachable through `..` or a symlink.
      if (!file.getPath().startsWith(root.getPath() + File.separator) || !file.isFile()) {
        return newFixedLengthResponse(Response.Status.NOT_FOUND, MIME_PLAINTEXT, "Not found");
      }

      Response response =
          newFixedLengthResponse(Response.Status.OK, mimeTypeOf(file.getName()), new FileInputStream(file), file.length());

      response.addHeader("Cache-Control", "no-cache");

      return response;
    } catch (IOException e) {
      return newFixedLengthResponse(Response.Status.INTERNAL_ERROR, MIME_PLAINTEXT, "Internal error");
    }
  }

  private static String mimeTypeOf(String fileName) {
    int dot = fileName.lastIndexOf('.');

    if (dot < 0) {
      return DEFAULT_MIME_TYPE;
    }

    String mimeType = MIME_TYPES.get(fileName.substring(dot + 1).toLowerCase(Locale.ROOT));

    return mimeType != null ? mimeType : DEFAULT_MIME_TYPE;
  }
}
