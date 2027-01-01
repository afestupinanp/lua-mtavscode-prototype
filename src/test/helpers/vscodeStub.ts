import * as path from 'path';

/**
 * Minimal in-memory implementation of the `vscode` API used by the extension.
 * It allows the extension modules to be loaded and exercised outside of the VS Code extension host.
 */

export class MarkdownString {
    public value: string;
    public isTrusted: boolean = false;

    public constructor(value: string = '', _supportThemeIcons: boolean = false) {
        this.value = value;
    }

    public appendMarkdown(value: string): MarkdownString {
        this.value += value;
        return this;
    }
}

export class SnippetString {
    public constructor(public value: string = '') {}
}

export class CompletionItem {
    public detail?: string;
    public documentation?: any;
    public insertText?: any;
    public tags?: Array<number>;
    public kind?: number;

    public constructor(public label: string, kind?: number) {
        this.kind = kind;
    }
}

export class CompletionList {
    public items: Array<CompletionItem>;

    public constructor(items: Array<CompletionItem> = []) {
        this.items = items;
    }
}

export const CompletionItemKind = {
    Method: 1,
    Event: 2
};

export const CompletionItemTag = {
    Deprecated: 1
};

export class Hover {
    public constructor(public contents: any) {}
}

export class TreeItem {
    public description?: string;
    public tooltip?: any;
    public iconPath?: any;
    public command?: any;
    public contextValue?: string;
    public id?: string;

    public constructor(public label: string, public collapsibleState?: number) {}
}

export class ThemeIcon {
    public constructor(public id: string) {}
}

export class EventEmitter<T> {
    private listeners: Array<(event: T) => void> = [];
    public event = (listener: (event: T) => void) => {
        this.listeners.push(listener);
        return {dispose: () => undefined};
    };

    public fire(event?: T): void {
        for (const listener of this.listeners) {
            listener(event as T);
        }
    }

    public dispose(): void {
        this.listeners = [];
    }
}

export const TreeItemCollapsibleState = {
    None: 0,
    Collapsed: 1,
    Expanded: 2
};

export const ExtensionMode = {
    Production: 1,
    Development: 2,
    Test: 3
};

export const ConfigurationTarget = {
    Global: 1,
    Workspace: 2,
    WorkspaceFolder: 3
};

export const ProgressLocation = {
    SourceControl: 1,
    Window: 10,
    Notification: 15
};

export class Uri {
    public constructor(public fsPath: string, public scheme: string = 'file') {}

    public static file(fsPath: string): Uri {
        return new Uri(fsPath);
    }

    public static parse(value: string): Uri {
        return new Uri(value, 'https');
    }

    public static joinPath(base: Uri, ...segments: Array<string>): Uri {
        return new Uri(path.join(base.fsPath, ...segments));
    }

    public toString(): string {
        return this.fsPath;
    }
}

export interface StubState {
    configuration: Map<string, any>;
    messages: Array<{level: string, message: string}>;
    completionProviders: Array<{language: string, provider: any}>;
    hoverProviders: Array<{language: string, provider: any}>;
    commands: Map<string, (...args: Array<any>) => any>;
    workspaceFolders: Array<{uri: Uri}>;
    activeTextEditor: any;
    activeTextEditorListeners: Array<(editor: any) => void>;
    configurationListeners: Array<(event: any) => void>;
    saveListeners: Array<(document: any) => void>;
    workspaceFolderListeners: Array<() => void>;
    openedExternalUrls: Array<string>;
    appliedEdits: Array<any>;
}

export const state: StubState = {
    configuration: new Map<string, any>(),
    messages: [],
    completionProviders: [],
    hoverProviders: [],
    commands: new Map(),
    workspaceFolders: [],
    activeTextEditor: undefined,
    activeTextEditorListeners: [],
    configurationListeners: [],
    saveListeners: [],
    workspaceFolderListeners: [],
    openedExternalUrls: [],
    appliedEdits: []
};

/**
 * Resets the stub state between tests.
 */
export const resetVscodeStub = (): void => {
    state.configuration.clear();
    state.messages = [];
    state.completionProviders = [];
    state.hoverProviders = [];
    state.commands.clear();
    state.workspaceFolders = [];
    state.activeTextEditor = undefined;
    state.activeTextEditorListeners = [];
    state.configurationListeners = [];
    state.saveListeners = [];
    state.workspaceFolderListeners = [];
    state.openedExternalUrls = [];
    state.appliedEdits = [];
};

const createDisposable = (): {dispose: () => void} => {
    return {dispose: () => undefined};
};

const createConfiguration = (): any => {
    return {
        get: (key: string, defaultValue?: any) => state.configuration.has(key) ? state.configuration.get(key) : defaultValue,
        update: async (key: string, value: any) => {
            state.configuration.set(key, value);
        }
    };
};

export const window = {
    get activeTextEditor(): any {
        return state.activeTextEditor;
    },
    showInformationMessage: async (message: string) => {
        state.messages.push({level: 'info', message: message});
        return undefined;
    },
    showWarningMessage: async (message: string) => {
        state.messages.push({level: 'warning', message: message});
        return undefined;
    },
    showErrorMessage: async (message: string) => {
        state.messages.push({level: 'error', message: message});
        return undefined;
    },
    showInputBox: async () => undefined,
    showQuickPick: async () => undefined,
    showOpenDialog: async () => undefined,
    showWorkspaceFolderPick: async () => undefined,
    showTextDocument: async () => undefined,
    createTreeView: () => ({dispose: () => undefined}),
    onDidChangeActiveTextEditor: (listener: (editor: any) => void) => {
        state.activeTextEditorListeners.push(listener);
        return createDisposable();
    },
    withProgress: async (_options: any, task: any) => task({report: () => undefined})
};

export const workspace = {
    get workspaceFolders(): Array<{uri: Uri}> {
        return state.workspaceFolders;
    },
    getConfiguration: () => createConfiguration(),
    onDidChangeConfiguration: (listener: (event: any) => void) => {
        state.configurationListeners.push(listener);
        return createDisposable();
    },
    onDidSaveTextDocument: (listener: (document: any) => void) => {
        state.saveListeners.push(listener);
        return createDisposable();
    },
    onDidChangeWorkspaceFolders: (listener: () => void) => {
        state.workspaceFolderListeners.push(listener);
        return createDisposable();
    },
    createFileSystemWatcher: () => ({
        onDidChange: () => createDisposable(),
        onDidCreate: () => createDisposable(),
        onDidDelete: () => createDisposable(),
        dispose: () => undefined
    }),
    applyEdit: async (edit: any) => {
        state.appliedEdits.push(edit);
        return true;
    },
    fs: {
        writeFile: async () => undefined
    }
};

export const languages = {
    registerCompletionItemProvider: (language: string, provider: any) => {
        state.completionProviders.push({language: language, provider: provider});
        return createDisposable();
    },
    registerHoverProvider: (language: string, provider: any) => {
        state.hoverProviders.push({language: language, provider: provider});
        return createDisposable();
    }
};

export const commands = {
    registerCommand: (command: string, handler: (...args: Array<any>) => any) => {
        state.commands.set(command, handler);
        return createDisposable();
    },
    executeCommand: async (command: string, ...args: Array<any>) => {
        const handler = state.commands.get(command);
        return handler ? handler(...args) : undefined;
    }
};

export const env = {
    openExternal: async (uri: Uri) => {
        state.openedExternalUrls.push(uri.fsPath);
        return true;
    }
};

export const extensions = {
    getExtension: () => undefined
};

let installed: boolean = false;

/**
 * Patches Node's module resolution so `require('vscode')` returns this stub.
 */
export const installVscodeStub = (): void => {
    if (installed) {
        return;
    }
    installed = true;

    const ModuleAny: any = require('module');
    const originalResolve: (...args: Array<any>) => string = ModuleAny._resolveFilename;
    ModuleAny._resolveFilename = (request: string, ...rest: Array<any>): string => {
        if (request === 'vscode') {
            return __filename;
        }
        return originalResolve.call(ModuleAny, request, ...rest);
    };
};
