export const CSRF_HEADER = 'X-CSRF-Token';
export const needsCsrf = (method: string) =>
  !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());
export const sessionExpired = (status: number) =>
  status === 401 || status === 403;
export const offline = (status = 0) =>
  !status || (status >= 500 && status !== 507);

export type RequestOptions = {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  gone?: string;
  notModified?: boolean;
  listing?: boolean;
  silentOffline?: boolean;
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
  keepalive: () => boolean;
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
        keepalive: config.keepalive(),
        ...(signal ? { signal } : {}),
      });
    } catch (error) {
      if ((error as Error).name !== 'AbortError' && !options.silentOffline)
        config.onOffline(true);
      throw error;
    }
    if (sessionExpired(response.status)) {
      config.onLocked();
      throw new Error('Your session expired. Sign in again.');
    }
    if (!response.ok && !(response.status === 304 && options.notModified)) {
      const reply = await response.json().catch(() => ({}));
      if (offline(response.status) && !options.silentOffline)
        config.onOffline(true);
      throw Object.assign(
        new Error(
          (response.status === 404 || response.status === 410) && options.gone
            ? options.gone
            : reply?.error ||
                'The host could not complete that request. Please try again.',
        ),
        { status: response.status, body: reply },
      );
    }
    if (!options.listing) config.onOffline(false);
    return response;
  };
}
