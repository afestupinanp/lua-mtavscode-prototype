import * as vscode from 'vscode';

import {
    COMMAND_LOAD_MORE_RESOURCES,
    COMMAND_OPEN_COMMUNITY_RESOURCE,
    COMMAND_OPEN_RESOURCE,
    COMMAND_SEARCH_RESOURCES,
    COMMAND_SET_SERVER_PATH,
    CONFIG_MTA_SERVER_PATH,
    MTA_COMMUNITY_BASE_URL,
    MTA_COMMUNITY_CATEGORY_ALL,
    MTA_COMMUNITY_CATEGORY_GAMEMODE,
    MTA_COMMUNITY_CATEGORY_MAP,
    MTA_COMMUNITY_CATEGORY_MISC,
    MTA_COMMUNITY_CATEGORY_SCRIPT,
    RESOURCE_DESCRIPTION_MAX_LENGTH,
    RESOURCE_LONG_NAME_MAX_LENGTH
} from '../constants';
import ResourceNodeKind from '../enums/ResourceNodeKind';
import { CommunityResource, CommunitySearchQuery, LocalResource, LocalResourceGroup, MTAServerPaths } from '../types/Resource';
import { ResourceCategoryOption, ResourceTreeNode } from '../types/ResourceTree';
import Utils from '../Utils';
import { MTACommunityClient } from './MTACommunityClient';
import { MTAServer } from './MTAServer';

/**
 * Provides the activity bar tree view with local resources and MTA Community resources.
 */
export class MTAResourceProvider implements vscode.TreeDataProvider<ResourceTreeNode> {
    /**
     * Listed resource types available on the MTA Community website.
     */
    public static readonly CATEGORY_OPTIONS: Array<ResourceCategoryOption> = [
        {label: 'All types', value: MTA_COMMUNITY_CATEGORY_ALL, description: 'Any resource type'},
        {label: 'Gamemode', value: MTA_COMMUNITY_CATEGORY_GAMEMODE, description: 'Gamemodes'},
        {label: 'Map', value: MTA_COMMUNITY_CATEGORY_MAP, description: 'Maps'},
        {label: 'Script', value: MTA_COMMUNITY_CATEGORY_SCRIPT, description: 'Scripts'},
        {label: 'Misc', value: MTA_COMMUNITY_CATEGORY_MISC, description: 'Miscellaneous resources'}
    ];

    private readonly client: MTACommunityClient;
    private readonly onDidChangeTreeDataEmitter: vscode.EventEmitter<ResourceTreeNode | undefined | null | void> = new vscode.EventEmitter<ResourceTreeNode | undefined | null | void>();
    public readonly onDidChangeTreeData: vscode.Event<ResourceTreeNode | undefined | null | void> = this.onDidChangeTreeDataEmitter.event;

    private serverPaths: MTAServerPaths | undefined;
    private localRoot: LocalResourceGroup | undefined;
    private communityItems: Array<CommunityResource> = [];
    private communityQuery: CommunitySearchQuery | undefined;
    private communityPage: number = 0;
    private communityTotal: number = 0;
    private communityTotalPages: number = 0;
    private communityLoading: boolean = false;

    public constructor(client: MTACommunityClient) {
        this.client = client;
    }

    /**
     * Returns the current valid MTA server paths, if configured.
     */
    public getServerPaths(): MTAServerPaths | undefined {
        return this.serverPaths;
    }

    /**
     * Returns the currently listed community resources.
     */
    public getCommunityResources(): Array<CommunityResource> {
        return this.communityItems;
    }

    /**
     * Reloads the configured server path and rescans local resources.
     */
    public refresh(): void {
        this.reloadLocalResources();
        this.onDidChangeTreeDataEmitter.fire();
    }

    /**
     * Searches the MTA Community website and resets the results list.
     * @param query The search filters.
     */
    public async searchResources(query: CommunitySearchQuery): Promise<void> {
        this.communityLoading = true;
        this.communityQuery = query;
        this.communityItems = [];
        this.communityPage = 0;
        this.communityTotal = 0;
        this.communityTotalPages = 0;
        this.onDidChangeTreeDataEmitter.fire();

        try {
            const page: number = query.page && query.page > 0 ? query.page : 1;
            const result = await this.client.searchResources({...query, page: page});
            this.communityItems = result.items;
            this.communityPage = result.page;
            this.communityTotal = result.total;
            this.communityTotalPages = result.totalPages;
            if (result.items.length === 0 && this.communityQuery && !this.communityQuery.name && !this.communityQuery.description && !this.communityQuery.category) {
                this.communityTotalPages = 0;
            }
        } finally {
            this.communityLoading = false;
            this.onDidChangeTreeDataEmitter.fire();
        }
    }

    /**
     * Loads the next page of the current community search results.
     */
    public async loadMoreResources(): Promise<void> {
        if (this.communityLoading || !this.communityQuery || this.communityPage >= this.communityTotalPages) {
            return;
        }

        this.communityLoading = true;
        this.onDidChangeTreeDataEmitter.fire();

        try {
            const nextPage: number = this.communityPage + 1;
            const result = await this.client.searchResources({...this.communityQuery, page: nextPage});
            const existingIds: Set<number> = new Set<number>(this.communityItems.map((item: CommunityResource) => item.id));
            for (const item of result.items) {
                if (!existingIds.has(item.id)) {
                    existingIds.add(item.id);
                    this.communityItems.push(item);
                }
            }
            this.communityPage = result.page;
            this.communityTotal = result.total;
            this.communityTotalPages = result.totalPages;
        } finally {
            this.communityLoading = false;
            this.onDidChangeTreeDataEmitter.fire();
        }
    }

    /**
     * Returns the tree item for a node.
     * @param element The resource tree node.
     */
    public getTreeItem(element: ResourceTreeNode): vscode.TreeItem {
        const item: vscode.TreeItem = new vscode.TreeItem(element.label, element.collapsibleState ?? vscode.TreeItemCollapsibleState.None);
        item.description = element.description;
        item.tooltip = element.tooltip;
        item.iconPath = element.iconPath;
        item.command = element.command;
        item.contextValue = element.contextValue;
        item.id = element.id;
        return item;
    }

    /**
     * Returns the children of a resource tree node.
     * @param element The parent node, or undefined for the root.
     */
    public getChildren(element?: ResourceTreeNode): Array<ResourceTreeNode> {
        if (!element) {
            return this.getRootNodes();
        }

        switch (element.kind) {
            case ResourceNodeKind.LOCAL_ROOT:
                return this.getLocalGroupNodes(this.localRoot, 'No resources found in the configured resources folder.');
            case ResourceNodeKind.LOCAL_GROUP:
                return this.getLocalGroupNodes(element.localGroup, 'This group does not contain resources.');
            case ResourceNodeKind.COMMUNITY_ROOT:
                return this.getCommunityNodes();
            default:
                return [];
        }
    }

    /**
     * Builds the root nodes of the resources view.
     */
    private getRootNodes(): Array<ResourceTreeNode> {
        const nodes: Array<ResourceTreeNode> = [];

        if (!this.serverPaths || !this.localRoot) {
            nodes.push({
                kind: ResourceNodeKind.SET_SERVER_PATH,
                label: 'Set MTA server path',
                description: 'Required to list local resources',
                tooltip: 'Configure the MTA:SA server installation directory (the folder containing mods/deathmatch/resources).',
                iconPath: new vscode.ThemeIcon('folder-opened'),
                command: {title: 'Set MTA server path', command: COMMAND_SET_SERVER_PATH},
                contextValue: 'setServerPath'
            });
        } else {
            const totalResources: number = this.countLocalResources(this.localRoot);
            nodes.push({
                kind: ResourceNodeKind.LOCAL_ROOT,
                label: 'Local Resources',
                description: `${totalResources} resource${totalResources === 1 ? '' : 's'}`,
                tooltip: this.serverPaths.resourcesPath,
                iconPath: new vscode.ThemeIcon('server'),
                collapsibleState: vscode.TreeItemCollapsibleState.Expanded,
                contextValue: 'localRoot',
                id: 'localRoot'
            });
        }

        nodes.push({
            kind: ResourceNodeKind.COMMUNITY_ROOT,
            label: 'MTA Community',
            description: this.getCommunityRootDescription(),
            tooltip: 'Browse resources from community.multitheftauto.com',
            iconPath: new vscode.ThemeIcon('cloud'),
            collapsibleState: vscode.TreeItemCollapsibleState.Expanded,
            contextValue: 'communityRoot',
            id: 'communityRoot'
        });

        return nodes;
    }

    /**
     * Builds the children of a local resources group.
     * @param group The local group.
     * @param emptyMessage The message shown when the group has no content.
     */
    private getLocalGroupNodes(group: LocalResourceGroup | undefined, emptyMessage: string): Array<ResourceTreeNode> {
        const nodes: Array<ResourceTreeNode> = [];

        if (!group) {
            return nodes;
        }

        for (const nestedGroup of group.groups) {
            const count: number = this.countLocalResources(nestedGroup);
            nodes.push({
                kind: ResourceNodeKind.LOCAL_GROUP,
                label: nestedGroup.name,
                description: `${count} resource${count === 1 ? '' : 's'}`,
                tooltip: nestedGroup.path,
                iconPath: new vscode.ThemeIcon('folder'),
                collapsibleState: vscode.TreeItemCollapsibleState.Collapsed,
                contextValue: 'localGroup',
                localGroup: nestedGroup,
                id: `localGroup:${nestedGroup.path}`
            });
        }

        for (const resource of group.resources) {
            nodes.push(this.createLocalResourceNode(resource));
        }

        if (nodes.length === 0) {
            nodes.push({
                kind: ResourceNodeKind.LOCAL_MESSAGE,
                label: emptyMessage,
                iconPath: new vscode.ThemeIcon('info')
            });
        }

        return nodes;
    }

    /**
     * Creates a tree node for a local resource.
     * @param resource The local resource.
     */
    private createLocalResourceNode(resource: LocalResource): ResourceTreeNode {
        const infoParts: Array<string> = [];
        if (resource.info.type) {
            infoParts.push(resource.info.type);
        }
        if (resource.info.description) {
            infoParts.push(Utils.truncateText(resource.info.description, RESOURCE_DESCRIPTION_MAX_LENGTH));
        } else if (resource.info.author) {
            infoParts.push(`by ${resource.info.author}`);
        }

        const tooltip: vscode.MarkdownString = new vscode.MarkdownString();
        tooltip.appendMarkdown(`**${resource.name}**`);
        if (resource.info.description) {
            tooltip.appendMarkdown(`\n\n${resource.info.description}`);
        }
        if (resource.info.author) {
            tooltip.appendMarkdown(`\n\n- Author: ${resource.info.author}`);
        }
        if (resource.info.type) {
            tooltip.appendMarkdown(`\n- Type: ${resource.info.type}`);
        }
        if (resource.info.version) {
            tooltip.appendMarkdown(`\n- Version: ${resource.info.version}`);
        }
        tooltip.appendMarkdown(`\n- Path: \`${resource.path}\``);

        return {
            kind: ResourceNodeKind.LOCAL_RESOURCE,
            label: resource.name,
            description: infoParts.join(' - ') || undefined,
            tooltip: tooltip,
            iconPath: new vscode.ThemeIcon('package'),
            command: {title: 'Open meta.xml', command: COMMAND_OPEN_RESOURCE, arguments: [resource.metaPath]},
            contextValue: 'localResource',
            localResource: resource,
            id: `localResource:${resource.path}`
        };
    }

    /**
     * Builds the children of the MTA Community root.
     */
    private getCommunityNodes(): Array<ResourceTreeNode> {
        const nodes: Array<ResourceTreeNode> = [{
            kind: ResourceNodeKind.COMMUNITY_SEARCH,
            label: 'Search resources...',
            description: 'Search by name and type',
            iconPath: new vscode.ThemeIcon('search'),
            command: {title: 'Search MTA Community resources', command: COMMAND_SEARCH_RESOURCES},
            contextValue: 'communitySearch'
        }];

        if (this.communityLoading) {
            nodes.push({
                kind: ResourceNodeKind.COMMUNITY_MESSAGE,
                label: 'Loading resources from MTA Community...',
                iconPath: new vscode.ThemeIcon('loading~spin')
            });
            return nodes;
        }

        if (!this.communityQuery) {
            nodes.push({
                kind: ResourceNodeKind.COMMUNITY_MESSAGE,
                label: 'Search to browse downloadable resources',
                iconPath: new vscode.ThemeIcon('info')
            });
            return nodes;
        }

        if (this.communityItems.length === 0) {
            nodes.push({
                kind: ResourceNodeKind.COMMUNITY_MESSAGE,
                label: 'No resources found',
                iconPath: new vscode.ThemeIcon('info')
            });
            return nodes;
        }

        for (const resource of this.communityItems) {
            nodes.push(this.createCommunityResourceNode(resource));
        }

        if (this.communityPage < this.communityTotalPages) {
            nodes.push({
                kind: ResourceNodeKind.COMMUNITY_MORE,
                label: 'Load more resources',
                description: `Page ${this.communityPage + 1} of ${this.communityTotalPages}`,
                iconPath: new vscode.ThemeIcon('chevron-down'),
                command: {title: 'Load more resources', command: COMMAND_LOAD_MORE_RESOURCES},
                contextValue: 'communityMore'
            });
        }

        return nodes;
    }

    /**
     * Creates a tree node for a resource listed on the MTA Community website.
     * @param resource The community resource.
     */
    private createCommunityResourceNode(resource: CommunityResource): ResourceTreeNode {
        const tooltip: vscode.MarkdownString = new vscode.MarkdownString();
        tooltip.appendMarkdown(`**${resource.longName || resource.name}** (${resource.name})`);
        if (resource.description) {
            tooltip.appendMarkdown(`\n\n${resource.description}`);
        }
        if (resource.category) {
            tooltip.appendMarkdown(`\n\n- Type: ${resource.category}`);
        }
        tooltip.appendMarkdown(`\n- [View on MTA Community](${Utils.buildUrl(MTA_COMMUNITY_BASE_URL, '/index.php', new URLSearchParams({p: 'resources', s: 'details', id: String(resource.id)}))})`);

        const descriptionParts: Array<string> = [];
        if (resource.longName && resource.longName !== resource.name) {
            descriptionParts.push(Utils.truncateText(resource.longName, RESOURCE_LONG_NAME_MAX_LENGTH));
        }
        if (resource.category) {
            descriptionParts.push(resource.category);
        }

        return {
            kind: ResourceNodeKind.COMMUNITY_RESOURCE,
            label: resource.name,
            description: descriptionParts.join(' - ') || undefined,
            tooltip: tooltip,
            iconPath: new vscode.ThemeIcon('cloud-download'),
            command: {title: 'Open on MTA Community', command: COMMAND_OPEN_COMMUNITY_RESOURCE, arguments: [resource.id]},
            contextValue: 'communityResource',
            communityResource: resource,
            id: `communityResource:${resource.id}`
        };
    }

    /**
     * Reloads the configured MTA server path and local resources.
     */
    private reloadLocalResources(): void {
        const config: vscode.WorkspaceConfiguration = vscode.workspace.getConfiguration();
        const configuredPath: string = config.get<string>(CONFIG_MTA_SERVER_PATH) ?? '';
        this.serverPaths = MTAServer.getServerPaths(configuredPath);
        this.localRoot = this.serverPaths ? MTAServer.scanResources(this.serverPaths.resourcesPath) : undefined;
    }

    /**
     * Counts the resources contained in a local group, including nested groups.
     * @param group The local group.
     */
    private countLocalResources(group: LocalResourceGroup): number {
        let count: number = group.resources.length;
        for (const nestedGroup of group.groups) {
            count += this.countLocalResources(nestedGroup);
        }
        return count;
    }

    /**
     * Builds a short description for the MTA Community root node.
     */
    private getCommunityRootDescription(): string {
        if (this.communityLoading) {
            return 'Loading...';
        }
        if (!this.communityQuery) {
            return 'Search resources';
        }
        const terms: Array<string> = [];
        if (this.communityQuery.name) {
            terms.push(`"${this.communityQuery.name}"`);
        }
        if (this.communityQuery.description) {
            terms.push(`description "${this.communityQuery.description}"`);
        }
        if (this.communityQuery.category) {
            const category: ResourceCategoryOption | undefined = MTAResourceProvider.CATEGORY_OPTIONS.find((option: ResourceCategoryOption) => option.value === this.communityQuery?.category);
            if (category) {
                terms.push(category.label);
            }
        }
        return terms.length > 0 ? `${this.communityTotal} result${this.communityTotal === 1 ? '' : 's'} for ${terms.join(', ')}` : `${this.communityTotal} results`;
    }
}