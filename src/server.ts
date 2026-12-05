// Server URL and auth resolution, kept free of `vscode` imports so it can be unit tested.

export const DEFAULT_SERVER_URL = 'http://127.0.0.1:5600';

export interface ServerTarget {
    /** Base URL with any userinfo removed: fetch() rejects URLs that carry credentials. */
    baseURL: string;
    /** `Authorization` header value when Basic Auth credentials are configured. */
    authorization?: string;
}

function basicAuthorization(user: string, password: string): string {
    return `Basic ${Buffer.from(`${user}:${password}`, 'utf-8').toString('base64')}`;
}

function decodeUserinfo(value: string): string {
    try {
        return decodeURIComponent(value);
    } catch {
        // A literal percent is valid URL userinfo, even when it is not an escape.
        return value;
    }
}

/**
 * Resolve the AW server target from the `serverUrl` / `authUser` /
 * `authPassword` settings.
 *
 * Custom host/port setups are covered by `serverUrl` directly. Basic Auth
 * (nginx `auth_basic`) is sent as an `Authorization` header: Node's `fetch`
 * (undici) throws on a URL that embeds credentials and does not turn them
 * into a header. Credentials typed into `serverUrl` itself (`http://u:p@host`)
 * are moved into the header too, used only when the dedicated settings are
 * empty. Invalid URLs fall back to the unmodified base string (the fetch will
 * then fail with a clear error).
 */
export function resolveServer(serverUrl: unknown, authUser: unknown, authPassword: unknown): ServerTarget {
    let base =
        typeof serverUrl === 'string' && serverUrl.trim() ? serverUrl.trim().replace(/\/+$/, '') : DEFAULT_SERVER_URL;
    let user = typeof authUser === 'string' ? authUser : '';
    let password = typeof authPassword === 'string' ? authPassword : '';

    try {
        const parsed = new URL(base);
        if (parsed.username || parsed.password) {
            if (!user || !password) {
                user = decodeUserinfo(parsed.username);
                password = decodeUserinfo(parsed.password);
            }
            parsed.username = '';
            parsed.password = '';
            base = parsed.toString().replace(/\/+$/, '');
        }
    } catch {
        return { baseURL: base };
    }

    return user && password ? { baseURL: base, authorization: basicAuthorization(user, password) } : { baseURL: base };
}

/**
 * aw-client-js only supports Bearer tokens (`token` option); its header hook
 * `_authHeaders` is private. Replace it on the instance so every request
 * carries the Basic Auth header. Covered by a test that runs the real client
 * against a local HTTP server, so a rename in aw-client-js fails loudly.
 */
export function applyAuthorization(client: object, authorization: string | undefined): void {
    if (!authorization) {
        return;
    }
    (client as { _authHeaders: () => Record<string, string> })._authHeaders = () => ({ Authorization: authorization });
}
