// The dashboard's rules for talking to the server: CSRF, session expiry, offline and error messages.
// tus-js-client makes its own HTTP calls but uses the same three rules below.
export const CSRF_HEADER = 'X-CSRF-Token';
// The server checks the CSRF token on every method that can change something.
export const needsCsrf = (method: string) =>
  !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());
export const sessionExpired = (status: number) =>
  status === 401 || status === 403;
// 0 is no answer at all. 507 is a full shelf, which only uploads can hit, so it is not an outage.
export const offline = (status = 0) =>
  !status || (status >= 500 && status !== 507);

export type RequestOptions = {
  method?: string;
  body?: unknown; // sent as JSON
  headers?: Record<string, string>;
  signal?: AbortSignal;
  gone?: string; // the message for 404/410, when the caller shows one
  notModified?: boolean; // a conditional GET may answer 304
  listing?: boolean; // the shared refresh reports recovery itself, once the body is read too
};
export type Request = (
  path: string,
  options?: RequestOptions,
) => Promise<Response>;

export function createRequest(config: {
  fetch: (path: string, init: RequestInit) => Promise<Response>;
  csrf: () => string;
  onLocked: () => void;
  onOffline: (offline: boolean) => void;
  // Requests sent while the page closes use keepalive so they outlive it.
  keepalive?: () => boolean;
}): Request {
  return async (path, options = {}) => {
    const { method = 'GET', body, headers = {}, signal } = options;
    let response: Response;
    try {
      response = await config.fetch(path, {
        method,
        credentials: 'same-origin',
        headers: {
          ...headers,
          ...(needsCsrf(method) ? { [CSRF_HEADER]: config.csrf() } : {}),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        keepalive: config.keepalive?.() ?? false,
        ...(signal ? { signal } : {}),
      });
    } catch (error) {
      if ((error as Error).name !== 'AbortError') config.onOffline(true);
      throw error;
    }
    if (sessionExpired(response.status)) {
      config.onLocked();
      throw new Error('Your session expired. Sign in again.');
    }
    if (response.status === 304 && options.notModified) return response;
    if (!response.ok) {
      const reply = await response.json().catch(() => ({}));
      if (offline(response.status)) config.onOffline(true);
      throw Object.assign(
        new Error(
          (response.status === 404 || response.status === 410) && options.gone
            ? options.gone
            : reply.error ||
                'The host could not complete that request. Please try again.',
        ),
        { status: response.status, body: reply },
      );
    }
    if (!options.listing) config.onOffline(false);
    return response;
  };
}
