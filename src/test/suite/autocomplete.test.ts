import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';

import type { MTAClass } from '../../classes/MTAClass';
import type { MTASymbol } from '../../classes/MTASymbol';
import { buildMetaXml, createTempDirectory, writeFile } from '../helpers/fixtures';
import { installVscodeStub, resetVscodeStub, state } from '../helpers/vscodeStub';
import Scriptside from '../../enums/Scriptside';

installVscodeStub();

const { MTAClass: MTAClassRuntime } = require('../../classes/MTAClass');
const { MTASymbol: MTASymbolRuntime } = require('../../classes/MTASymbol');
const extension: any = require('../../extension');

const createDocument = (fsPath: string): any => {
    return {
        uri: {fsPath: fsPath, scheme: 'file'},
        isUntitled: false,
        getText: () => '',
        getWordRangeAtPosition: () => undefined
    };
};

const activateWithWorkspace = (root: string): void => {
    resetVscodeStub();
    state.workspaceFolders = [{uri: {fsPath: root} as any}];
    extension.activate({subscriptions: [], extensionMode: 3});
};

const getCompletionItems = (providerIndex: number = 1): Array<any> => {
    const provider: any = state.completionProviders[providerIndex];
    assert.ok(provider, 'expected a completion provider to be registered');
    return provider.provider.provideCompletionItems().items;
};

const getHoverProvider = (): any => {
    const provider: any = state.hoverProviders[0];
    assert.ok(provider, 'expected a hover provider to be registered');
    return provider.provider;
};

suite('Autocomplete', () => {
    teardown(() => {
        extension.deactivate();
    });

    test('MTASymbol builds signatures, documentation and insert text for methods', () => {
        const symbol: MTASymbol = new MTASymbolRuntime({
            type: 'method',
            available: Scriptside.SERVER,
            deprecated: false,
            description: 'Adds an account.',
            parameters: [
                {name: 'name', type: 'string'},
                {name: 'pass', type: 'string'},
                {name: 'allowCaseVariations', type: 'bool', value: 'false'}
            ]
        }, 'addAccount', 'account');

        assert.strictEqual(symbol.methodSignature, '```addAccount(string name, string pass, bool allowCaseVariations = false)```');
        assert.strictEqual(symbol.insertText, 'addAccount(${1:string name}, ${2:string pass}, ${0:bool allowCaseVariations = false})');
        assert.strictEqual(symbol.mtaWiki, 'https://wiki.multitheftauto.com/wiki/addAccount');
        assert.ok(symbol.docString.includes('**Cancellable:**') === false);
        assert.ok(symbol.docString.includes('Adds an account.'));
        assert.ok(symbol.mdString);
        assert.strictEqual(symbol.mdString?.isTrusted, true);
    });

    test('MTASymbol builds OOP signatures and skips the instance parameter', () => {
        const symbol: MTASymbol = new MTASymbolRuntime({
            type: 'method',
            available: Scriptside.SERVER,
            deprecated: false,
            description: 'Returns the player of an account.',
            oop: {static: false, method: 'getPlayer'},
            parameters: [
                {name: 'account', type: 'account'},
                {name: 'force', type: 'bool', value: 'false'}
            ]
        }, 'getAccountPlayer', 'account');

        assert.strictEqual(symbol.hasOOPConfiguration, true);
        assert.strictEqual(symbol.isOOPStatic, false);
        assert.strictEqual(symbol.oopName, 'getPlayer');
        assert.strictEqual(symbol.oopParameters.length, 1);
        assert.strictEqual(symbol.oopMethodSignature, '```account:getPlayer(bool force = false)```');
        assert.strictEqual(symbol.insertTextOOP, 'getPlayer(${0:bool force = false})');
        assert.ok(symbol.docString.includes('**OOP (non-static method):**'));
    });

    test('MTASymbol builds event signatures and insert text', () => {
        const symbol: MTASymbol = new MTASymbolRuntime({
            type: 'event',
            available: 'client',
            sourceElement: 'root',
            cancellable: true,
            deprecated: false,
            description: 'Triggered when something happens.',
            parameters: [
                {name: 'thePlayer', type: 'player'}
            ]
        }, 'onSomething', 'root');

        assert.ok(symbol.methodSignature.includes('addEventHandler("onSomething", root, function(player thePlayer))'));
        assert.ok(symbol.methodSignature.includes('**Event source:** root element.'));
        assert.strictEqual(symbol.insertText, 'addEventHandler("onSomething", root, function(thePlayer)\n\t$0\n)');
        assert.ok(symbol.docString.includes('**Cancellable:** Yes.'));
    });

    test('MTASymbol marks deprecated symbols in the documentation', () => {
        const symbol: MTASymbol = new MTASymbolRuntime({
            type: 'method',
            available: 'client',
            deprecated: true,
            description: 'Old method.',
            parameters: []
        }, 'oldMethod', 'element');

        assert.strictEqual(symbol.isDeprecated, true);
        assert.ok(symbol.docString.startsWith('**This symbol is deprecated'));
        assert.strictEqual(symbol.methodSignature, '```oldMethod(No parameters.)```');
    });

    test('MTAClass loads the generated symbol database', () => {
        const generatedJsonPath: string = path.resolve(__dirname, '../../../src/symbols/generated.json');
        const generatedSymbols: Record<string, any> = JSON.parse(fs.readFileSync(generatedJsonPath, 'utf8'));
        const mtaClass: MTAClass = new MTAClassRuntime('generated');

        assert.deepStrictEqual(Object.keys(mtaClass.symbolList).sort(), Object.keys(generatedSymbols).sort());
        const addAccount: MTASymbol = (mtaClass.symbolList as any)['addAccount'];
        assert.ok(addAccount);
        assert.strictEqual(addAccount.name, 'addAccount');
        assert.strictEqual(addAccount.scriptSide, generatedSymbols['addAccount'].available);
        assert.strictEqual(addAccount.type, generatedSymbols['addAccount'].type);
    });

    test('completion provider only offers symbols available for the current scriptside', () => {
        const root: string = createTempDirectory();
        const resourcePath: string = path.join(root, 'resource');
        writeFile(path.join(resourcePath, 'meta.xml'), buildMetaXml([
            {src: 'server.lua', type: Scriptside.SERVER},
            {src: 'client.lua', type: Scriptside.CLIENT}
        ]));
        const serverFile: string = writeFile(path.join(resourcePath, 'server.lua'), '');
        const clientFile: string = writeFile(path.join(resourcePath, 'client.lua'), '');

        activateWithWorkspace(root);

        state.activeTextEditor = {document: createDocument(serverFile)};
        state.activeTextEditorListeners.forEach((listener) => listener(state.activeTextEditor));
        const serverItems: Array<any> = getCompletionItems();
        const serverLabels: Set<string> = new Set(serverItems.map((item) => item.label));
        assert.ok(serverLabels.has('addAccount'), 'server completion should include server methods');
        assert.ok(serverLabels.has('getElementSyncer'), 'server completion should include shared methods');
        assert.ok(!serverLabels.has('createBlip'), 'server completion should not include client methods');

        state.activeTextEditor = {document: createDocument(clientFile)};
        state.activeTextEditorListeners.forEach((listener) => listener(state.activeTextEditor));
        const clientItems: Array<any> = getCompletionItems();
        const clientLabels: Set<string> = new Set(clientItems.map((item) => item.label));
        assert.ok(clientLabels.has('createBlip'), 'client completion should include client methods');
        assert.ok(clientLabels.has('getElementSyncer'), 'client completion should include shared methods');
        assert.ok(!clientLabels.has('addAccount'), 'client completion should not include server methods');
    });

    test('completion items include documentation, detail and snippet insert text', () => {
        const root: string = createTempDirectory();
        const resourcePath: string = path.join(root, 'resource');
        writeFile(path.join(resourcePath, 'meta.xml'), buildMetaXml([{src: 'server.lua', type: Scriptside.SERVER}]));
        const serverFile: string = writeFile(path.join(resourcePath, 'server.lua'), '');

        activateWithWorkspace(root);
        state.activeTextEditor = {document: createDocument(serverFile)};
        state.activeTextEditorListeners.forEach((listener) => listener(state.activeTextEditor));

        const items: Array<any> = getCompletionItems();
        const addAccount: any = items.find((item) => item.label === 'addAccount');
        assert.ok(addAccount);
        assert.strictEqual(addAccount.detail, 'Server method');
        assert.ok(addAccount.documentation);
        assert.strictEqual(addAccount.insertText.value, 'addAccount(${1:string name}, ${2:string pass}, ${0:bool allowCaseVariations = false})');

        const deprecated: any = items.find((item) => item.label === 'getResourceLoadTime');
        assert.ok(deprecated);
        assert.deepStrictEqual(deprecated.tags, [1]);
    });

    test('completion provider defaults to shared for untitled documents', () => {
        const root: string = createTempDirectory();
        activateWithWorkspace(root);

        state.activeTextEditor = {document: {uri: {fsPath: ''}, isUntitled: true}};
        state.activeTextEditorListeners.forEach((listener) => listener(state.activeTextEditor));

        const labels: Set<string> = new Set(getCompletionItems().map((item) => item.label));
        assert.ok(labels.has('getElementSyncer'), 'shared methods should be available');
        assert.ok(!labels.has('addAccount'), 'server methods should not be available');
        assert.ok(!labels.has('createBlip'), 'client methods should not be available');
    });

    test('hover provider returns documentation for symbols and keywords', () => {
        const root: string = createTempDirectory();
        activateWithWorkspace(root);
        const hoverProvider: any = getHoverProvider();

        const symbolHover: any = hoverProvider.provideHover({
            getWordRangeAtPosition: () => ({}),
            getText: () => 'addAccount'
        }, {});
        assert.ok(symbolHover);
        assert.ok(symbolHover.contents.value.includes('addAccount'));

        const keywordHover: any = hoverProvider.provideHover({
            getWordRangeAtPosition: () => ({}),
            getText: () => 'localPlayer'
        }, {});
        assert.ok(keywordHover);
        assert.ok(keywordHover.contents.includes('Available: client'));

        const unknownHover: any = hoverProvider.provideHover({
            getWordRangeAtPosition: () => ({}),
            getText: () => 'notASymbol'
        }, {});
        assert.strictEqual(unknownHover, undefined);
    });
});
