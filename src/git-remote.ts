// Remote URL sanitising for heartbeats, kept free of `vscode` imports so it can be unit tested.

/**
 * Normalise a git remote URL for storage in a heartbeat.
 *
 * Clones in CI and devcontainers often embed a token
 * (`https://x-access-token:ghp_…@github.com/org/repo.git`); heartbeats are
 * persisted, exported and sent to the configured server, so credentials must
 * never reach them. scp-style `git@host:path` is rewritten to `host/path`.
 */
export function sanitizeRemoteUrl(url: string): string {
    const sshMatch = url.match(/^[^@/\s]+@([^:/\s]+):(.+?)(?:\.git)?$/);
    if (sshMatch) {
        return `${sshMatch[1]}/${sshMatch[2]}`;
    }
    try {
        const parsed = new URL(url);
        if (!parsed.host) {
            throw new Error('opaque URL');
        }
        // Usernames in http(s) URLs are usually the token itself; for ssh://
        // the username is a login name (`git`), only a password is secret.
        parsed.password = '';
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
            parsed.username = '';
        }
        return parsed.toString();
    } catch {
        // Not a parseable URL: drop anything that looks like `user[:pass]@`, up to the
        // last `@` before the host (a password may contain `@`).
        return url.replace(/^([a-z][a-z0-9+.-]*:\/\/)?[^/\s]*@/i, '$1');
    }
}
