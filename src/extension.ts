import * as fs from 'fs';
import * as vscode from 'vscode';

import { MTAClass } from './classes/MTAClass';
import { MTASymbol } from './classes/MTASymbol';
import { IncludeInsertion, MetaXmlEditor } from './classes/MetaXmlEditor';
import { ScriptSideResolver } from './classes/ScriptSideResolver';
import Utils from './Utils';
import {
	CLIENT_LUA_FILE,
	COMMAND_DELETE_RESOURCE,
	COMMAND_DOWNLOAD_RESOURCE,
	COMMAND_INCLUDE_RESOURCE,
	COMMAND_LOAD_MORE_RESOURCES,
	COMMAND_OPEN_COMMUNITY_RESOURCE,
	COMMAND_OPEN_RESOURCE,
	COMMAND_REFRESH_RESOURCES,
	COMMAND_REVEAL_RESOURCE,
	COMMAND_SEARCH_RESOURCES,
	COMMAND_SET_SERVER_PATH,
	CONFIG_IGNORED_FOLDERS,
	CONFIG_KEYWORD,
	CONFIG_MTA_SERVER_PATH,
	CONFIG_USE_GITIGNORE,
	GITIGNORE_FILE_NAME,
	META_XML_FILE,
	META_XML_FILE_NAME,
	META_XML_REFRESH_DEBOUNCE_MS,
	MTA_COMMUNITY_BASE_URL,
	SERVER_LUA_FILE,
	VIEW_RESOURCES
} from './constants';
import SymbolType from './enums/SymbolType';
import Scriptside from './enums/Scriptside';
import { MTACommunityClient } from './classes/MTACommunityClient';
import { MTAResourceProvider } from './classes/MTAResourceProvider';
import { MTAServer } from './classes/MTAServer';
import ResourceNodeKind from './enums/ResourceNodeKind';
import { ResourceInstaller } from './classes/ResourceInstaller';
import { CommunityResource, CommunitySearchQuery, DownloadTargetOption, LocalResource, LocalResourceGroup } from './types/Resource';
import { ResourceCategoryOption, ResourceTreeNode } from './types/ResourceTree';

let eventCompletionProvider: vscode.Disposable;
let structuredCompletionProvider: vscode.Disposable;

let scriptSide: string = "";
let currentFilePath: string = "";
let scriptSideResolver: ScriptSideResolver = new ScriptSideResolver();
let metaXmlWatchers: Array<vscode.Disposable> = [];
let metaXmlRefreshTimeout: NodeJS.Timeout | undefined;

let globalSymbolList: Record<string, MTASymbol> = {};
let mtaKeywordList: Record<string, string> = {};

let resourceProvider: MTAResourceProvider;
let resourceTreeView: vscode.TreeView<ResourceTreeNode>;
let resourceClient: MTACommunityClient = new MTACommunityClient();

let isProduction: boolean = false;


/**
 * Method called when the extension has been activated. The extension is only activated when Lua files
 * that have the correct pattern to be used.
 * @param context The extension context.
 */
export function activate(context: vscode.ExtensionContext) {
	isProduction = context.extensionMode === vscode.ExtensionMode.Production;

	// debug
	if (!isProduction) {
		vscode.window.showInformationMessage("lua-mtavscode is now running.");
	}
	
	// Load generated file of symbols.
	let mtaClass: MTAClass = new MTAClass('generated');
	Object.assign(globalSymbolList, mtaClass.symbolList);

	// Load MTA keywords.
	Object.assign(mtaKeywordList, Utils.loadJsonFile('symbols/mta-keywords.json'));

	// get the current workspace configuration
	let config: vscode.WorkspaceConfiguration = vscode.workspace.getConfiguration();

	// Create the completion items aka the IntelliSense list ONLY for the event symbols.
	eventCompletionProvider = vscode.languages.registerCompletionItemProvider("lua", {
		// provideCompletionItems(document: vscode.TextDocument, position: vscode.Position, token: vscode.CancellationToken, context: vscode.CompletionContext) {
		provideCompletionItems() {
			// Create a completionItems list.
			let completionItems: vscode.CompletionList = new vscode.CompletionList();

			let symbols = Object.entries(globalSymbolList).filter(([_name, symbol]) => symbol.type === SymbolType.EVENT && symbol.scriptSide === scriptSide);
			symbols.forEach(([_name, symbol]) => {
				let completionItem: any = createCompletionItem(symbol as MTASymbol);
				if (completionItem) {
					completionItems.items.push(completionItem);
				}
			});
			return completionItems;
		}
	}, "");
	context.subscriptions.push(eventCompletionProvider);

	registerStructuredProviders(context);
	registerHoverProvider(context);
	registerResourceManager(context);

	// watch for configuration changes
	vscode.workspace.onDidChangeConfiguration(event => {
		// check if the extension's settings were affected.
		let affected = event.affectsConfiguration(CONFIG_KEYWORD);
		if (!affected) {
			return;
		}
		// reload config
		config = vscode.workspace.getConfiguration();
		registerStructuredProviders(context);
		registerHoverProvider(context);

		if (event.affectsConfiguration(CONFIG_MTA_SERVER_PATH) && resourceProvider) {
			resourceProvider.refresh();
		}

		if (event.affectsConfiguration(CONFIG_IGNORED_FOLDERS) || event.affectsConfiguration(CONFIG_USE_GITIGNORE)) {
			scheduleScriptSideRefresh();
		}
	});

	// initial load of the scriptside map from the workspace meta.xml files.
	refreshScriptSides();
	watchMetaXmlFiles(context);

	// watch for switching files.
	vscode.window.onDidChangeActiveTextEditor((textEditor) => {
		if (!textEditor) {
			return;
		}
		let document: vscode.TextDocument = textEditor.document;
		getFileSide(document);
	});

	// watch for file saving.
	vscode.workspace.onDidSaveTextDocument((document) => {
		if (document.uri.fsPath === currentFilePath) {
			return;
		}
		getFileSide(document);
	});

	// get the current text editor and get the current scriptside
	let textEditor: vscode.TextEditor|undefined = vscode.window.activeTextEditor;
	if (textEditor) {
		let document: vscode.TextDocument = textEditor.document;
		getFileSide(document);
	}

	context.subscriptions.push(vscode.commands.registerCommand(`${CONFIG_KEYWORD}.scaffold-project`, handleScaffoldProject));
}

/**
 * Rebuilds the scriptside map from the meta.xml files of the workspace folders.
 */
function refreshScriptSides(): void {
	const roots: Array<string> = (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath);
	const config: vscode.WorkspaceConfiguration = vscode.workspace.getConfiguration();
	scriptSideResolver.refresh(roots, {
		ignoredFolders: config.get(CONFIG_IGNORED_FOLDERS) ?? [],
		useGitignore: config.get(CONFIG_USE_GITIGNORE) ?? false
	});
}

/**
 * Watches the workspace meta.xml files and refreshes the scriptside map when they change.
 * @param context The current extension context.
 */
function watchMetaXmlFiles(context: vscode.ExtensionContext): void {
	disposeMetaXmlWatchers();

	const watcher: vscode.FileSystemWatcher = vscode.workspace.createFileSystemWatcher(`**/${META_XML_FILE_NAME}`);
	const scheduleRefresh = (): void => scheduleScriptSideRefresh();
	watcher.onDidChange(scheduleRefresh);
	watcher.onDidCreate(scheduleRefresh);
	watcher.onDidDelete(scheduleRefresh);
	metaXmlWatchers.push(watcher);

	const gitignoreWatcher: vscode.FileSystemWatcher = vscode.workspace.createFileSystemWatcher(`**/${GITIGNORE_FILE_NAME}`);
	gitignoreWatcher.onDidChange(scheduleRefresh);
	gitignoreWatcher.onDidCreate(scheduleRefresh);
	gitignoreWatcher.onDidDelete(scheduleRefresh);
	metaXmlWatchers.push(gitignoreWatcher);

	const workspaceWatcher: vscode.Disposable = vscode.workspace.onDidChangeWorkspaceFolders(() => {
		scheduleScriptSideRefresh();
	});
	metaXmlWatchers.push(workspaceWatcher);

	context.subscriptions.push({
		dispose: () => disposeMetaXmlWatchers()
	});
}

/**
 * Disposes the current meta.xml watchers and pending refresh.
 */
function disposeMetaXmlWatchers(): void {
	if (metaXmlRefreshTimeout) {
		clearTimeout(metaXmlRefreshTimeout);
		metaXmlRefreshTimeout = undefined;
	}
	metaXmlWatchers.forEach((watcher) => watcher.dispose());
	metaXmlWatchers = [];
}

/**
 * Schedules a debounced refresh of the scriptside map.
 */
function scheduleScriptSideRefresh(): void {
	if (metaXmlRefreshTimeout) {
		clearTimeout(metaXmlRefreshTimeout);
	}
	metaXmlRefreshTimeout = setTimeout(() => {
		metaXmlRefreshTimeout = undefined;
		refreshScriptSides();
		if (currentFilePath) {
			scriptSide = scriptSideResolver.getScriptSide(currentFilePath);
		}
	}, META_XML_REFRESH_DEBOUNCE_MS);
}

/**
 * Registers the resources activity bar view and its commands.
 * @param context The current extension context.
 */
function registerResourceManager(context: vscode.ExtensionContext): void {
	resourceProvider = new MTAResourceProvider(resourceClient);
	resourceTreeView = vscode.window.createTreeView(VIEW_RESOURCES, {treeDataProvider: resourceProvider});
	resourceProvider.refresh();
	context.subscriptions.push(resourceTreeView);

	context.subscriptions.push(vscode.commands.registerCommand(COMMAND_SET_SERVER_PATH, handleSetServerPath));
	context.subscriptions.push(vscode.commands.registerCommand(COMMAND_REFRESH_RESOURCES, () => {
		resourceProvider.refresh();
	}));
	context.subscriptions.push(vscode.commands.registerCommand(COMMAND_SEARCH_RESOURCES, (node?: ResourceTreeNode) => {
		if (node && node.communityResource) {
			return;
		}
		return handleSearchResources();
	}));
	context.subscriptions.push(vscode.commands.registerCommand(COMMAND_LOAD_MORE_RESOURCES, () => {
		return handleLoadMoreResources();
	}));
	context.subscriptions.push(vscode.commands.registerCommand(COMMAND_DOWNLOAD_RESOURCE, (node?: ResourceTreeNode, resource?: CommunityResource) => {
		const target: CommunityResource | undefined = resource ?? node?.communityResource;
		if (target) {
			return handleDownloadResource(target);
		}
	}));
	context.subscriptions.push(vscode.commands.registerCommand(COMMAND_OPEN_RESOURCE, (metaPath?: string) => {
		if (metaPath) {
			vscode.window.showTextDocument(vscode.Uri.file(metaPath), {preview: false});
		}
	}));
	context.subscriptions.push(vscode.commands.registerCommand(COMMAND_REVEAL_RESOURCE, (node?: ResourceTreeNode) => {
		const localResource: LocalResource | undefined = node?.localResource;
		const targetPath: string | undefined = localResource ? localResource.path : (node?.localGroup ? node.localGroup.path : undefined);
		if (targetPath) {
			vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(targetPath));
		}
	}));
	context.subscriptions.push(vscode.commands.registerCommand(COMMAND_DELETE_RESOURCE, (node?: ResourceTreeNode) => {
		if (node?.localResource) {
			return handleDeleteResource(node.localResource);
		}
	}));
	context.subscriptions.push(vscode.commands.registerCommand(COMMAND_INCLUDE_RESOURCE, (node?: ResourceTreeNode) => {
		if (node?.localResource) {
			return handleIncludeResource(node.localResource);
		}
	}));
	context.subscriptions.push(vscode.commands.registerCommand(COMMAND_OPEN_COMMUNITY_RESOURCE, (resourceId?: number) => {
		if (resourceId) {
			const url: string = Utils.buildUrl(MTA_COMMUNITY_BASE_URL, '/index.php', new URLSearchParams({
				p: 'resources',
				s: 'details',
				id: String(resourceId)
			}));
			vscode.env.openExternal(vscode.Uri.parse(url));
		}
	}));
}

/**
 * Prompts the user for the MTA:SA server directory and validates it.
 */
async function handleSetServerPath(): Promise<void> {
	const config: vscode.WorkspaceConfiguration = vscode.workspace.getConfiguration();
	const currentPath: string = config.get<string>(CONFIG_MTA_SERVER_PATH) ?? '';

	const selectionAction: string = 'Enter path manually...';
	const browseAction: string = 'Browse...';
	const quickPickItems: Array<vscode.QuickPickItem & {action: string}> = [
		{label: 'Enter path manually...', description: currentPath || 'No path configured', action: selectionAction},
		{label: 'Browse for MTA server folder...', action: browseAction}
	];
	const selected: (vscode.QuickPickItem & {action: string}) | undefined = await vscode.window.showQuickPick(quickPickItems, {
		title: 'MTA:SA server path',
		placeHolder: 'Select how to provide the MTA:SA server installation directory'
	});
	if (!selected) {
		return;
	}

	let serverPath: string | undefined;
	if (selected.action === browseAction) {
		const picked: vscode.Uri[] | undefined = await vscode.window.showOpenDialog({
			canSelectFiles: false,
			canSelectFolders: true,
			canSelectMany: false,
			openLabel: 'Select MTA server folder',
			title: 'Select the MTA San Andreas server folder (contains mods/deathmatch/resources)'
		});
		serverPath = picked && picked.length > 0 ? picked[0].fsPath : undefined;
	} else {
		serverPath = await vscode.window.showInputBox({
			title: 'MTA San Andreas server path',
			prompt: 'Path to the MTA:SA server directory (contains mods/deathmatch/resources)',
			value: currentPath,
			ignoreFocusOut: true,
			validateInput: (value: string) => {
				if (!value || !value.trim()) {
					return 'A server path is required.';
				}
				return MTAServer.getServerPaths(value) ? undefined : 'The mods/deathmatch/resources folder was not found under this path.';
			}
		});
	}

	if (!serverPath) {
		return;
	}

	const serverPaths = MTAServer.getServerPaths(serverPath);
	if (!serverPaths) {
		vscode.window.showErrorMessage(`Invalid MTA server path: ${serverPath}. Expected mods/deathmatch/resources inside it.`);
		return;
	}

	await config.update(CONFIG_MTA_SERVER_PATH, serverPaths.serverPath, vscode.ConfigurationTarget.Global);
	resourceProvider.refresh();
	vscode.window.showInformationMessage(`MTA server path saved. Resources are loaded from ${serverPaths.resourcesPath}`);
}

/**
 * Searches MTA Community resources with interactive prompts.
 */
async function handleSearchResources(): Promise<void> {
	const name: string | undefined = await vscode.window.showInputBox({
		title: 'Search MTA Community resources',
		prompt: 'Resource name to search for (leave empty to list all)',
		ignoreFocusOut: true
	});
	if (name === undefined) {
		return;
	}

	const categoryOptions: Array<vscode.QuickPickItem & ResourceCategoryOption> = MTAResourceProvider.CATEGORY_OPTIONS.map((option: ResourceCategoryOption) => ({
		label: option.label,
		description: option.description,
		value: option.value
	}));
	const category: (vscode.QuickPickItem & ResourceCategoryOption) | undefined = await vscode.window.showQuickPick(categoryOptions, {
		title: 'MTA Community resource type',
		placeHolder: 'Select a resource type',
		ignoreFocusOut: true
	});
	if (!category) {
		return;
	}

	const query: CommunitySearchQuery = {
		name: name.trim() || undefined,
		category: category.value || undefined,
		page: 1
	};

	try {
		await vscode.window.withProgress({
			location: vscode.ProgressLocation.Notification,
			title: 'Searching MTA Community resources...',
			cancellable: false
		}, () => resourceProvider.searchResources(query));
		if (resourceProvider.getCommunityResources().length === 0) {
			vscode.window.showInformationMessage('No resources were found on MTA Community.');
		}
	} catch (error) {
		vscode.window.showErrorMessage(`Failed to search MTA Community resources: ${error instanceof Error ? error.message : String(error)}`);
	}
}

/**
 * Loads more results for the current MTA Community search.
 */
async function handleLoadMoreResources(): Promise<void> {
	try {
		await vscode.window.withProgress({
			location: vscode.ProgressLocation.Window,
			title: 'Loading more resources...'
		}, () => resourceProvider.loadMoreResources());
	} catch (error) {
		vscode.window.showErrorMessage(`Failed to load more resources: ${error instanceof Error ? error.message : String(error)}`);
	}
}

/**
 * Downloads and installs a resource from MTA Community.
 * @param resource The community resource to download.
 */
async function handleDownloadResource(resource: CommunityResource): Promise<void> {
	const serverPaths = resourceProvider.getServerPaths();
	if (!serverPaths) {
		const configure: string | undefined = await vscode.window.showWarningMessage(
			'Set the MTA:SA server path before downloading resources.',
			'Set path'
		);
		if (configure) {
			await handleSetServerPath();
		}
		return;
	}

	let enrichedResource: CommunityResource;
	try {
		enrichedResource = await vscode.window.withProgress({
			location: vscode.ProgressLocation.Notification,
			title: `Fetching ${resource.name} details...`
		}, () => resourceClient.getResourceDetails({...resource}));
	} catch (error) {
		enrichedResource = resource;
	}

	const targetOptions: Array<DownloadTargetOption> = buildDownloadTargetOptions(serverPaths.resourcesPath, enrichedResource);
	let selectedTarget: DownloadTargetOption | undefined;
	if (targetOptions.length === 1) {
		selectedTarget = targetOptions[0];
	} else {
		const options: Array<vscode.QuickPickItem & {option?: DownloadTargetOption}> = targetOptions.map((option: DownloadTargetOption) => ({
			label: option.label,
			description: option.description,
			option: option
		}));
		const choice = await vscode.window.showQuickPick(options, {
			title: `Install ${enrichedResource.name}`,
			placeHolder: 'Select the destination folder',
			ignoreFocusOut: true
		});
		if (!choice) {
			return;
		}
		selectedTarget = choice.option;
		if (!selectedTarget) {
			const folder: vscode.Uri[] | undefined = await vscode.window.showOpenDialog({
				canSelectFiles: false,
				canSelectFolders: true,
				canSelectMany: false,
				defaultUri: vscode.Uri.file(serverPaths.resourcesPath),
				openLabel: 'Select destination folder',
				title: `Choose a folder inside ${serverPaths.resourcesPath}`
			});
			if (!folder || folder.length === 0) {
				return;
			}
			selectedTarget = {
				label: folder[0].fsPath,
				path: `${folder[0].fsPath}/${enrichedResource.name}`
			};
		}
	}

	const destinationPath: string = selectedTarget.path;
	if (fs.existsSync(destinationPath)) {
		const overwrite: string | undefined = await vscode.window.showWarningMessage(
			`A resource named "${enrichedResource.name}" already exists at ${destinationPath}. Overwrite it?`,
			{modal: true},
			'Overwrite'
		);
		if (overwrite !== 'Overwrite') {
			return;
		}
	}

	try {
		await vscode.window.withProgress({
			location: vscode.ProgressLocation.Notification,
			title: `Downloading ${enrichedResource.name}...`
		}, async (progress: vscode.Progress<{message?: string, increment?: number}>) => {
			progress.report({message: 'Connecting to MTA Community...'});
			const archive: Buffer = await resourceClient.downloadResource(enrichedResource);
			progress.report({message: 'Extracting resource...'});
			ResourceInstaller.install(archive, destinationPath);
		});

		resourceProvider.refresh();
		vscode.window.showInformationMessage(`${enrichedResource.name} was installed in ${destinationPath}.`);
	} catch (error) {
		vscode.window.showErrorMessage(`Failed to download ${enrichedResource.name}: ${error instanceof Error ? error.message : String(error)}`);
	}
}

/**
 * Builds the possible installation folders for a resource.
 * @param resourcesPath The configured MTA resources root.
 * @param resource The resource being installed.
 */
function buildDownloadTargetOptions(resourcesPath: string, resource: CommunityResource): Array<DownloadTargetOption> {
	const categoryFolders: Record<string, string> = {
		gamemode: '[gamemodes]',
		map: '[maps]',
		script: '[gameplay]',
		misc: '[misc]'
	};
	const preferredFolder: string | undefined = resource.category ? categoryFolders[resource.category.toLowerCase()] : undefined;
	const options: Array<DownloadTargetOption> = [];

	if (preferredFolder) {
		options.push({
			label: `Install in ${preferredFolder} (recommended)`,
			description: `${resourcesPath}/${preferredFolder}/${resource.name}`,
			path: `${resourcesPath}/${preferredFolder}/${resource.name}`
		});
	}
	options.push({
		label: 'Install in resources root',
		description: `${resourcesPath}/${resource.name}`,
		path: `${resourcesPath}/${resource.name}`
	});
	options.push({
		label: 'Choose another folder...',
		description: 'Browse for a folder inside the resources directory',
		path: ''
	});
	return options;
}

/**
 * Deletes a local resource after confirmation.
 * @param resource The local resource to delete.
 */
async function handleDeleteResource(resource: LocalResource): Promise<void> {
	const confirm: string | undefined = await vscode.window.showWarningMessage(
		`Delete the resource "${resource.name}"? This removes the folder and all of its files.`,
		{modal: true},
		'Delete'
	);
	if (confirm !== 'Delete') {
		return;
	}

	ResourceInstaller.remove(resource);
	resourceProvider.refresh();
	vscode.window.showInformationMessage(`Resource "${resource.name}" was deleted.`);
}

/**
 * Adds an include tag for the selected resource to the current meta.xml document.
 * @param resource The local resource to include.
 */
async function handleIncludeResource(resource: LocalResource): Promise<void> {
	const editor: vscode.TextEditor | undefined = vscode.window.activeTextEditor;
	const document: vscode.TextDocument | undefined = editor?.document;
	if (!document || document.uri.scheme !== 'file' || !MetaXmlEditor.isMetaXmlFile(document.uri.fsPath)) {
		vscode.window.showWarningMessage('Open the target meta.xml in the editor before including a resource.');
		return;
	}

	const content: string = document.getText();
	if (MetaXmlEditor.isResourceIncluded(content, resource.name)) {
		vscode.window.showInformationMessage(`Resource "${resource.name}" is already included in ${document.uri.fsPath}.`);
		return;
	}

	const insertion: IncludeInsertion | undefined = MetaXmlEditor.getIncludeInsertion(content, resource.name);
	if (!insertion) {
		vscode.window.showErrorMessage(`The file ${document.uri.fsPath} does not contain a <meta> block.`);
		return;
	}

	const position: vscode.Position = document.positionAt(insertion.offset);
	const edit: vscode.WorkspaceEdit = new vscode.WorkspaceEdit();
	edit.insert(document.uri, position, insertion.text);
	const applied: boolean = await vscode.workspace.applyEdit(edit);
	if (!applied) {
		vscode.window.showErrorMessage(`Could not add "${resource.name}" to ${document.uri.fsPath}.`);
		return;
	}

	vscode.window.showInformationMessage(`Included "${resource.name}" in ${document.uri.fsPath}.`);
}

/**
 * This method handles the project creation.
 * @returns 
 */
function handleScaffoldProject(): void {
	const workspaces: readonly vscode.WorkspaceFolder[]|undefined = vscode.workspace.workspaceFolders ?? [];
	if (!workspaces.length) {
		vscode.window.showErrorMessage("Creating a new project requires that you at least have one workspace/folder open.");
		return;
	}

	vscode.window.showWorkspaceFolderPick({ignoreFocusOut: true}).then((selectedWorkspace: vscode.WorkspaceFolder|undefined) => {
		let realWorkspace: vscode.WorkspaceFolder;
		if (!selectedWorkspace) {
			realWorkspace = workspaces[0];
		} else {
			realWorkspace = selectedWorkspace;
		}
		vscode.window.showInputBox({title: "Type the new name of the resource you want to create."}).then((name: string|undefined) => {
			vscode.window.showInputBox({title: "Type the description of the resource"}).then((description: string|undefined) => {
				vscode.window.showInputBox({title: "Type the author of the resource"}).then((author: string|undefined) => {
					vscode.window.showQuickPick(['gamemode', 'script', 'map', 'misc'], {title: "Select the resource type", canPickMany: false}).then((resourceType: string|undefined) => {
						vscode.window.showQuickPick(['Yes', 'No'], {title: "Do you want to create a git repo for this?", canPickMany: false}).then((createRepo: string|undefined) => {
							const createGitRepo: boolean = createRepo === 'No' || !createRepo ? false : true;
							let metaFile: string = META_XML_FILE;
							metaFile = metaFile.replace('{author}', author ?? '');
							metaFile = metaFile.replace('{description}', description ?? '');
							metaFile = metaFile.replace('{name}', name ?? '');
							metaFile = metaFile.replace('{resourceType}', resourceType ?? '');
							
							const serverFile: string = SERVER_LUA_FILE;
							const clientFile: string = CLIENT_LUA_FILE;

							const textEncoder = new TextEncoder();

							if (selectedWorkspace) {
								vscode.workspace.fs.writeFile(vscode.Uri.joinPath(selectedWorkspace.uri, 'meta.xml'), textEncoder.encode(metaFile));
								vscode.workspace.fs.writeFile(vscode.Uri.joinPath(selectedWorkspace.uri, 'server.lua'), textEncoder.encode(serverFile));
								vscode.workspace.fs.writeFile(vscode.Uri.joinPath(selectedWorkspace.uri, 'client.lua'), textEncoder.encode(clientFile));
							}

							if (createGitRepo) {
								const extensionContext = vscode.extensions.getExtension('vscode.git');
								if (!extensionContext) {
									vscode.window.showErrorMessage("Cannot initialize git repo: extension not available. (is git installed in your system?)");
									return;
								}
								if (selectedWorkspace) {
									extensionContext.exports.getAPI(1).init(selectedWorkspace.uri);
								}
							}
						});
						
					});
				});
			});
	
		});
	});
}

/**
 * This method allows to get the current scriptside, based on the meta.xml files
 * of the workspace.
 * @param document The current document, aka file.
 * @returns The current scriptside.
 */
function getFileSide(document: vscode.TextDocument): string {
	if (document && !document.isUntitled) {
		currentFilePath = document.uri.fsPath;
		scriptSide = scriptSideResolver.getScriptSide(currentFilePath);
	} else {
		// we don't know the scriptside, so we assume it's shared.
		scriptSide = Scriptside.SHARED;
	}

	if (!isProduction) {
		vscode.window.showInformationMessage("Scriptside: " + scriptSide);
	}
	
	return scriptSide;
}

/**
 * This method allows to register the structured symbols to the completion list.
 * @param context The current extension context.
 * @param config The current workspace configuration.
 */
function registerStructuredProviders(context: vscode.ExtensionContext) {
	// dispose of the current provider, to not allow duplicates.
	if (structuredCompletionProvider) {
		structuredCompletionProvider.dispose();
	}

	// Create the completion items aka the IntelliSense list.
	structuredCompletionProvider = vscode.languages.registerCompletionItemProvider("lua", {
		provideCompletionItems() {
			// Create a completionItems list.
			let completionItems: vscode.CompletionList = new vscode.CompletionList();

			let symbols = Object.entries(globalSymbolList).filter(([_name, symbol]) => symbol.type === SymbolType.METHOD && symbol.scriptSide === scriptSide || symbol.scriptSide === Scriptside.SHARED);
			symbols.forEach(([_name, symbol]) => {
				let completionItem: any = createCompletionItem(symbol as MTASymbol);
				if (completionItem) {
					completionItems.items.push(completionItem);
				}
			});
			return completionItems;
		}
	}, "");
	context.subscriptions.push(structuredCompletionProvider);
}

/**
 * This method registers a new hover provider.
 * @param context Current extension context.
 */
function registerHoverProvider(context: vscode.ExtensionContext) {
	let provider: vscode.Disposable = vscode.languages.registerHoverProvider("lua", {
		provideHover(document: vscode.TextDocument, position: vscode.Position) {
			// get word on range.
			let symbolRange = document.getWordRangeAtPosition(position, /[\w\.]+/);
			let symbolName = document.getText(symbolRange);
			
			// check if there are symbols.
			if (!symbolName) {
				return;
			}

			const mtaSymbol: MTASymbol|undefined = globalSymbolList[symbolName] ?? null;
			if (!mtaSymbol) {
				const mtaKeywordDescription: string = mtaKeywordList[symbolName] ?? null;
				if (mtaKeywordDescription) {
					return new vscode.Hover(mtaKeywordDescription);
				}

				return;
			}

			return new vscode.Hover(mtaSymbol?.mdString ?? '');

		}
	});

	context.subscriptions.push(provider);
}

/**
 * This method creates a new completion item for the completion item list.
 * @param mtaSymbol The MTA symbol.
 * @param oopOnly The boolean
 * @returns the completion item, or returns undefined
 */
function createCompletionItem(mtaSymbol: MTASymbol): vscode.CompletionItem|undefined {
	let itemKind: vscode.CompletionItemKind;
	let symbolName: string = mtaSymbol.name;
	let symbolType: string = "";
	let insertText: string = mtaSymbol.insertText;

	if (mtaSymbol.type === SymbolType.METHOD) {
		itemKind = vscode.CompletionItemKind.Method;
		symbolType = SymbolType.METHOD;

	} else {
		itemKind = vscode.CompletionItemKind.Event;
		symbolType = SymbolType.EVENT;
	}

	let completionItem: vscode.CompletionItem = new vscode.CompletionItem(symbolName, itemKind);
	completionItem.documentation = mtaSymbol.mdString;
	completionItem.insertText = new vscode.SnippetString(insertText);
	completionItem.detail = `${Utils.firstLetterUpper(mtaSymbol?.scriptSide)} ${symbolType}`;

	if (mtaSymbol.isDeprecated) {
		let tags: ReadonlyArray<vscode.CompletionItemTag> = [vscode.CompletionItemTag.Deprecated];
		completionItem.tags = tags;
	}
	return completionItem;
}



/**
 * Method called when the extension deactivates.
 */
export function deactivate() {}