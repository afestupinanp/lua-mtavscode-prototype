import * as assert from 'assert';
import * as path from 'path';

import { ScriptSideResolver } from '../../classes/ScriptSideResolver';
import Scriptside from '../../enums/Scriptside';
import { buildMetaXml, createTempDirectory, writeFile } from '../helpers/fixtures';
import { resetVscodeStub, state } from '../helpers/vscodeStub';

suite('ScriptSideResolver', () => {
    setup(() => {
        resetVscodeStub();
    });

    test('resolves client, server and shared scripts declared in meta.xml', () => {
        const root: string = createTempDirectory();
        const resourcePath: string = path.join(root, 'my-resource');
        writeFile(path.join(resourcePath, 'meta.xml'), buildMetaXml([
            {src: 'client.lua', type: Scriptside.CLIENT},
            {src: 'server.lua', type: Scriptside.SERVER},
            {src: 'shared.lua', type: Scriptside.SHARED}
        ]));
        const clientFile: string = writeFile(path.join(resourcePath, 'client.lua'), '');
        const serverFile: string = writeFile(path.join(resourcePath, 'server.lua'), '');
        const sharedFile: string = writeFile(path.join(resourcePath, 'shared.lua'), '');

        const resolver: ScriptSideResolver = new ScriptSideResolver();
        resolver.refresh([root]);

        assert.strictEqual(resolver.getScriptSide(clientFile), Scriptside.CLIENT);
        assert.strictEqual(resolver.getScriptSide(serverFile), Scriptside.SERVER);
        assert.strictEqual(resolver.getScriptSide(sharedFile), Scriptside.SHARED);
    });

    test('resolves scripts declared in nested folders', () => {
        const root: string = createTempDirectory();
        const resourcePath: string = path.join(root, 'resource');
        writeFile(path.join(resourcePath, 'meta.xml'), buildMetaXml([
            {src: 'src/server/main.lua', type: Scriptside.SERVER}
        ]));
        const serverFile: string = writeFile(path.join(resourcePath, 'src', Scriptside.SERVER, 'main.lua'), '');

        const resolver: ScriptSideResolver = new ScriptSideResolver();
        resolver.refresh([root]);

        assert.strictEqual(resolver.getScriptSide(serverFile), Scriptside.SERVER);
    });

    test('defaults to shared for files not declared in any meta.xml', () => {
        const root: string = createTempDirectory();
        const resourcePath: string = path.join(root, 'resource');
        writeFile(path.join(resourcePath, 'meta.xml'), buildMetaXml([
            {src: 'server.lua', type: Scriptside.SERVER}
        ]));
        const undeclaredFile: string = writeFile(path.join(resourcePath, 'other.lua'), '');

        const resolver: ScriptSideResolver = new ScriptSideResolver();
        resolver.refresh([root]);

        assert.strictEqual(resolver.getScriptSide(undeclaredFile), Scriptside.SHARED);
        assert.strictEqual(resolver.getScriptSide(''), Scriptside.SHARED);
    });

    test('accepts a meta.xml file path as a scan root', () => {
        const root: string = createTempDirectory();
        const resourcePath: string = path.join(root, 'resource');
        const metaPath: string = writeFile(path.join(resourcePath, 'meta.xml'), buildMetaXml([
            {src: 'client.lua', type: Scriptside.CLIENT}
        ]));
        const clientFile: string = writeFile(path.join(resourcePath, 'client.lua'), '');

        const resolver: ScriptSideResolver = new ScriptSideResolver();
        resolver.refresh([metaPath]);

        assert.strictEqual(resolver.getScriptSide(clientFile), Scriptside.CLIENT);
    });

    test('ignores node_modules and .git folders by default', () => {
        const root: string = createTempDirectory();
        const ignoredMeta: string = buildMetaXml([{src: 'client.lua', type: Scriptside.CLIENT}]);
        writeFile(path.join(root, 'node_modules', 'dep', 'meta.xml'), ignoredMeta);
        writeFile(path.join(root, '.git', 'resource', 'meta.xml'), ignoredMeta);
        const nodeModulesFile: string = writeFile(path.join(root, 'node_modules', 'dep', 'client.lua'), '');
        const gitFile: string = writeFile(path.join(root, '.git', 'resource', 'client.lua'), '');

        const resolver: ScriptSideResolver = new ScriptSideResolver();
        resolver.refresh([root]);

        assert.strictEqual(resolver.getScriptSide(nodeModulesFile), Scriptside.SHARED);
        assert.strictEqual(resolver.getScriptSide(gitFile), Scriptside.SHARED);
    });

    test('honors configured ignored folders by name and relative path', () => {
        const root: string = createTempDirectory();
        const meta: string = buildMetaXml([{src: 'client.lua', type: Scriptside.CLIENT}]);
        writeFile(path.join(root, 'vendor', 'resource', 'meta.xml'), meta);
        writeFile(path.join(root, 'resources', 'disabled', 'resource', 'meta.xml'), meta);
        const vendorFile: string = writeFile(path.join(root, 'vendor', 'resource', 'client.lua'), '');
        const disabledFile: string = writeFile(path.join(root, 'resources', 'disabled', 'resource', 'client.lua'), '');
        const activeFile: string = writeFile(path.join(root, 'resources', 'active', 'client.lua'), '');
        writeFile(path.join(root, 'resources', 'active', 'meta.xml'), meta);

        const resolver: ScriptSideResolver = new ScriptSideResolver();
        resolver.refresh([root], {
            ignoredFolders: ['vendor', 'resources/disabled'],
            useGitignore: false
        });

        assert.strictEqual(resolver.getScriptSide(vendorFile), Scriptside.SHARED);
        assert.strictEqual(resolver.getScriptSide(disabledFile), Scriptside.SHARED);
        assert.strictEqual(resolver.getScriptSide(activeFile), Scriptside.CLIENT);
    });

    test('honors .gitignore rules when useGitignore is enabled', () => {
        const root: string = createTempDirectory();
        const meta: string = buildMetaXml([{src: 'client.lua', type: Scriptside.CLIENT}]);
        writeFile(path.join(root, '.gitignore'), 'ignored-resource/\n');
        writeFile(path.join(root, 'ignored-resource', 'meta.xml'), meta);
        writeFile(path.join(root, 'kept-resource', 'meta.xml'), meta);
        const ignoredFile: string = writeFile(path.join(root, 'ignored-resource', 'client.lua'), '');
        const keptFile: string = writeFile(path.join(root, 'kept-resource', 'client.lua'), '');

        const resolver: ScriptSideResolver = new ScriptSideResolver();
        resolver.refresh([root], {ignoredFolders: [], useGitignore: true});

        assert.strictEqual(resolver.getScriptSide(ignoredFile), Scriptside.SHARED);
        assert.strictEqual(resolver.getScriptSide(keptFile), Scriptside.CLIENT);
    });

    test('does not honor .gitignore rules when useGitignore is disabled', () => {
        const root: string = createTempDirectory();
        const meta: string = buildMetaXml([{src: 'client.lua', type: Scriptside.CLIENT}]);
        writeFile(path.join(root, '.gitignore'), 'ignored-resource/\n');
        writeFile(path.join(root, 'ignored-resource', 'meta.xml'), meta);
        const ignoredFile: string = writeFile(path.join(root, 'ignored-resource', 'client.lua'), '');

        const resolver: ScriptSideResolver = new ScriptSideResolver();
        resolver.refresh([root], {ignoredFolders: [], useGitignore: false});

        assert.strictEqual(resolver.getScriptSide(ignoredFile), Scriptside.CLIENT);
    });

    test('reports issues for script tags with missing src or invalid type', () => {
        const root: string = createTempDirectory();
        const resourcePath: string = path.join(root, 'resource');
        writeFile(path.join(resourcePath, 'meta.xml'), [
            '<meta>',
            '    <script type="client" />',
            '    <script src="bad.lua" type="invalid" />',
            '    <script src="good.lua" type="server" />',
            '</meta>'
        ].join('\n'));
        const goodFile: string = writeFile(path.join(resourcePath, 'good.lua'), '');

        const resolver: ScriptSideResolver = new ScriptSideResolver();
        resolver.refresh([root]);

        assert.strictEqual(resolver.getScriptSide(goodFile), Scriptside.SERVER);
        const warnings: Array<string> = state.messages
            .filter((entry) => entry.level === 'warning')
            .map((entry) => entry.message);
        assert.ok(warnings.some((message) => message.includes('missing "src" attribute')), 'expected missing src warning');
        assert.ok(warnings.some((message) => message.includes('invalid "type" value "invalid"')), 'expected invalid type warning');
    });

    test('refresh clears entries from previous scans', () => {
        const firstRoot: string = createTempDirectory();
        const firstResource: string = path.join(firstRoot, 'resource');
        writeFile(path.join(firstResource, 'meta.xml'), buildMetaXml([{src: 'client.lua', type: Scriptside.CLIENT}]));
        const firstFile: string = writeFile(path.join(firstResource, 'client.lua'), '');

        const secondRoot: string = createTempDirectory();
        const secondResource: string = path.join(secondRoot, 'resource');
        writeFile(path.join(secondResource, 'meta.xml'), buildMetaXml([{src: 'server.lua', type: Scriptside.SERVER}]));
        const secondFile: string = writeFile(path.join(secondResource, 'server.lua'), '');

        const resolver: ScriptSideResolver = new ScriptSideResolver();
        resolver.refresh([firstRoot]);
        assert.strictEqual(resolver.getScriptSide(firstFile), Scriptside.CLIENT);

        resolver.refresh([secondRoot]);
        assert.strictEqual(resolver.getScriptSide(firstFile), Scriptside.SHARED);
        assert.strictEqual(resolver.getScriptSide(secondFile), Scriptside.SERVER);
    });

    test('clear removes every registered scriptside', () => {
        const root: string = createTempDirectory();
        const resourcePath: string = path.join(root, 'resource');
        writeFile(path.join(resourcePath, 'meta.xml'), buildMetaXml([{src: 'client.lua', type: Scriptside.CLIENT}]));
        const clientFile: string = writeFile(path.join(resourcePath, 'client.lua'), '');

        const resolver: ScriptSideResolver = new ScriptSideResolver();
        resolver.refresh([root]);
        resolver.clear();

        assert.strictEqual(resolver.getScriptSide(clientFile), Scriptside.SHARED);
    });
});
