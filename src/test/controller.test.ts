import * as assert from 'assert';
import { readFileSync } from 'fs';
import { join } from 'path';
import { createRequire } from 'module';
import { runInNewContext } from 'vm';

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<T>((yes, no) => {
        resolve = yes;
        reject = no;
    });
    return { promise, resolve, reject };
}

interface Controller {
    init(): void;
    dispose(): void;
    _bucketCreated: boolean;
    _createHeartbeat(): Promise<{ timestamp: Date; data: Record<string, string> }>;
}

// Load the real compiled controller with only its host/network boundaries stubbed.
// This also checks the activate export rather than just the compiled file's existence.
function harness() {
    const requests: ReturnType<typeof deferred<{ alreadyExist: boolean }>>[] = [];
    const noop = () => ({ dispose() {} });
    const hostWindow = {
        createOutputChannel: () => ({ appendLine() {}, dispose() {} }),
        onDidChangeTextEditorSelection: noop,
        onDidChangeActiveTextEditor: noop,
        showErrorMessage: noop,
        activeTerminal: undefined as
            { name: string; processId?: Promise<number | undefined>; shellIntegration?: { cwd: string } } | undefined,
        terminals: [] as { name: string; shellIntegration: { cwd: string } }[],
    };
    let enabled = true;
    const host = {
        window: hostWindow,
        workspace: { getConfiguration: () => ({ get: (key: string) => (key === 'enabled' ? enabled : undefined) }) },
        env: { appName: 'Visual Studio Code' },
        debug: { onDidStartDebugSession: noop, onDidTerminateDebugSession: noop },
        extensions: { getExtension: () => undefined },
        commands: { registerCommand: noop },
        Disposable: { from: noop },
    };
    class Client {
        ensureBucket() {
            const request = deferred<{ alreadyExist: boolean }>();
            requests.push(request);
            return request.promise;
        }
    }
    const extensionPath = join(__dirname, '..', 'extension.js');
    const exported: { activate?: (context: { subscriptions: unknown[] }) => void } = {};
    const loadModule = createRequire(extensionPath);
    runInNewContext(readFileSync(extensionPath, 'utf8'), {
        exports: exported,
        require: (id: string) => {
            if (id === 'vscode') {
                return host;
            }
            if (id.includes('aw-client')) {
                return { AWClient: Client };
            }
            return loadModule(id);
        },
        setInterval: () => 1,
        clearInterval() {},
        setTimeout,
        Buffer,
        URL,
    });
    assert.strictEqual(typeof exported.activate, 'function');
    const context = { subscriptions: [] as unknown[] };
    exported.activate!(context);
    const controller = context.subscriptions[1] as Controller;
    return {
        controller,
        requests,
        hostWindow,
        disable: () => {
            enabled = false;
        },
    };
}

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('controller reload and heartbeat capture', () => {
    it('ignores a stale bucket success while the new request is pending', async () => {
        const { controller, requests } = harness();
        controller.init();
        requests[0].resolve({ alreadyExist: true });
        await settle();
        assert.strictEqual(controller._bucketCreated, false);
        requests[1].resolve({ alreadyExist: false });
        await settle();
        assert.strictEqual(controller._bucketCreated, true);
        controller.dispose();
    });

    it('ignores a stale failure after the new bucket succeeds', async () => {
        const { controller, requests } = harness();
        controller.init();
        requests[1].resolve({ alreadyExist: true });
        await settle();
        requests[0].reject(new Error('old server failed'));
        await settle();
        assert.strictEqual(controller._bucketCreated, true);
        controller.dispose();
    });

    it('does not re-enable bucket readiness after disabling on reload', async () => {
        const { controller, requests, disable } = harness();
        disable();
        controller.init();
        requests[0].resolve({ alreadyExist: true });
        await settle();
        assert.strictEqual(controller._bucketCreated, false);
        controller.dispose();
    });

    it('timestamps activity before waiting for terminal metadata', async () => {
        const { controller, hostWindow } = harness();
        const pid = deferred<number | undefined>();
        hostWindow.activeTerminal = { name: 'shell', processId: pid.promise };
        const heartbeat = controller._createHeartbeat();
        const captureCompleted = Date.now();
        await new Promise((resolve) => setTimeout(resolve, 25));
        pid.resolve(undefined);
        assert.ok((await heartbeat).timestamp.getTime() <= captureCompleted);
        controller.dispose();
    });

    for (const cwd of ['C:\\Users\\me\\proj', '/home/me/proj/', 'C:\\Users\\me\\proj\\']) {
        it(`uses a short terminal label for ${cwd}`, async () => {
            const { controller, hostWindow } = harness();
            const terminal = { name: 'shell', shellIntegration: { cwd } };
            hostWindow.activeTerminal = terminal;
            hostWindow.terminals = [terminal];
            const { data } = await controller._createHeartbeat();
            assert.strictEqual(data.terminal_description, 'proj');
            assert.strictEqual(data.active_terminal_label, 'shell proj');
            assert.strictEqual(data.terminal_names, 'shell proj');
            controller.dispose();
        });
    }
});
