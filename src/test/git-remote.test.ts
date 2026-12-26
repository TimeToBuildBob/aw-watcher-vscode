import * as assert from 'assert';
import { sanitizeRemoteUrl } from '../git-remote';

describe('sanitizeRemoteUrl', () => {
    it('normalises scp-style ssh remotes', () => {
        assert.strictEqual(sanitizeRemoteUrl('git@github.com:org/repo.git'), 'github.com/org/repo');
    });

    it('strips tokens from https remotes', () => {
        assert.strictEqual(
            sanitizeRemoteUrl('https://x-access-token:ghp_secret@github.com/org/repo.git'),
            'https://github.com/org/repo.git'
        );
        assert.strictEqual(
            sanitizeRemoteUrl('https://oauth2token@gitlab.com/org/repo.git'),
            'https://gitlab.com/org/repo.git'
        );
    });

    it('keeps plain https remotes unchanged', () => {
        assert.strictEqual(sanitizeRemoteUrl('https://github.com/org/repo.git'), 'https://github.com/org/repo.git');
    });

    it('drops an ssh:// password but keeps the login name', () => {
        assert.strictEqual(
            sanitizeRemoteUrl('ssh://git:secret@example.com:2222/org/repo.git'),
            'ssh://git@example.com:2222/org/repo.git'
        );
    });

    it('does not echo credentials from an unparseable URL', () => {
        assert.strictEqual(sanitizeRemoteUrl('user:tok@en@not a url'), 'not a url');
    });
});
