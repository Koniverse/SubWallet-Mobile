import { ErrorCode, SubWalletMobileError } from './SubWalletMobileError';

export class WebviewError extends SubWalletMobileError {
  constructor(message: string) {
    super(ErrorCode.WEBVIEW_ERROR, message);
  }
}

export class WebviewNotReadyError extends SubWalletMobileError {
  constructor(message: string) {
    super(ErrorCode.WEBVIEW_NOT_READY_ERROR, message);
  }
}

export class WebviewResponseError extends SubWalletMobileError {
  /** The background's error code, e.g. a `TransactionError`'s */
  code?: number;
  /** The background's error data, e.g. `{ errorType }`, so a caller can tell errors apart without reading the text */
  data?: unknown;

  constructor(message: string, code?: number, data?: unknown) {
    super(ErrorCode.WEBVIEW_RESPONSE_ERROR, message);
    this.code = code;
    this.data = data;
  }
}
