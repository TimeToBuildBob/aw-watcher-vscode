import * as assert from 'assert';
import * as http from 'http';
import { AddressInfo } from 'net';
import { AWClient } from '../../aw-client-js/src/aw-client';
import { DEFAULT_SERVER_URL, applyAuthorization, resolveServer } from '../server';

const basic = (user: string, pass: string) => `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;

describe('server target', () => {
    it('uses the default when unset', () => {
        assert.deepStrictEqual(resolveServer('', '', ''), { baseURL: DEFAULT_SERVER_URL });
        assert.deepStrictEqual(resolveServer(undefined, undefined, undefined), { baseURL: DEFAULT_SERVER_URL });
    });

    it('trims and strips trailing slashes', () => {
        assert.strictEqual(resolveServer('  http://example.com:5601/// ', '', '').baseURL, 'http://example.com:5601');
    });

    it('sends Basic Auth as a header and keeps credentials out of the URL', () => {
        assert.deepStrictEqual(resolveServer('http://example.com:5601', 'user', 'pass'), {
            baseURL: 'http://example.com:5601',
            authorization: basic('user', 'pass'),
        });
    });

    it('encodes special characters in the header without percent-escaping', () => {
        assert.strictEqual(
            resolveServer('http://example.com', 'user@x', 'p:ss/word').authorization,
            basic('user@x', 'p:ss/word')
        );
    });

    it('ignores incomplete credentials', () => {
        assert.deepStrictEqual(resolveServer('http://example.com', 'user', ''), { baseURL: 'http://example.com' });
        assert.deepStrictEqual(resolveServer('http://example.com', '', 'pass'), { baseURL: 'http://example.com' });
    });

    it('moves credentials typed into serverUrl into the header', () => {
        assert.deepStrictEqual(resolveServer('http://u%40x:p%3Ass@example.com:5601/', '', ''), {
            baseURL: 'http://example.com:5601',
            authorization: basic('u@x', 'p:ss'),
        });
    });

    it('keeps malformed percent escapes out of the request URL', () => {
        assert.deepStrictEqual(resolveServer('http://u%zz:p%zz@example.com', '', ''), {
            baseURL: 'http://example.com',
            authorization: basic('u%zz', 'p%zz'),
        });
    });

    it('prefers the dedicated settings over serverUrl userinfo', () => {
        const target = resolveServer('http://old:old@example.com', 'user', 'pass');
        assert.strictEqual(target.baseURL, 'http://example.com');
        assert.strictEqual(target.authorization, basic('user', 'pass'));
    });

    it('falls back to the base string for invalid URLs', () => {
        assert.deepStrictEqual(resolveServer('not a url', 'user', 'pass'), { baseURL: 'not a url' });
    });
});

describe('Basic Auth on the wire', () => {
    let server: http.Server;
    let seen: Array<string | undefined>;

    beforeEach(async () => {
        seen = [];
        server = http.createServer((req, res) => {
            seen.push(req.headers.authorization);
            res.setHeader('Content-Type', 'application/json');
            res.end('{"hostname":"h","version":"v","testing":false,"device_id":"d"}');
        });
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    });

    afterEach(async () => {
        await new Promise((resolve) => server.close(resolve));
    });

    it('real AWClient requests carry the Authorization header', async () => {
        const port = (server.address() as AddressInfo).port;
        const target = resolveServer(`http://127.0.0.1:${port}`, 'user', 'pass');
        const client = new AWClient('test', { baseURL: target.baseURL });
        applyAuthorization(client, target.authorization);
        await client.getInfo();
        assert.deepStrictEqual(seen, [basic('user', 'pass')]);
    });

    it('malformed percent escapes still authenticate without leaking into fetch URLs', async () => {
        const port = (server.address() as AddressInfo).port;
        const target = resolveServer(`http://user:p%zz@127.0.0.1:${port}`, '', '');
        const client = new AWClient('test', { baseURL: target.baseURL });
        applyAuthorization(client, target.authorization);
        await client.getInfo();
        assert.deepStrictEqual(seen, [basic('user', 'p%zz')]);
    });

    it('credentials in serverUrl no longer make fetch throw', async () => {
        const port = (server.address() as AddressInfo).port;
        const target = resolveServer(`http://user:pass@127.0.0.1:${port}`, '', '');
        const client = new AWClient('test', { baseURL: target.baseURL });
        applyAuthorization(client, target.authorization);
        await client.getInfo();
        assert.deepStrictEqual(seen, [basic('user', 'pass')]);
    });
});
