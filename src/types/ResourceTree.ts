import * as vscode from 'vscode';

import ResourceNodeKind from '../enums/ResourceNodeKind';
import { CommunityResource, LocalResource, LocalResourceGroup } from './Resource';

/**
 * A node rendered in the resources tree view.
 */
export interface ResourceTreeNode {
    kind: ResourceNodeKind;
    label: string;
    description?: string;
    tooltip?: string | vscode.MarkdownString;
    iconPath?: vscode.ThemeIcon;
    command?: vscode.Command;
    collapsibleState?: vscode.TreeItemCollapsibleState;
    contextValue?: string;
    id?: string;
    localGroup?: LocalResourceGroup;
    localResource?: LocalResource;
    communityResource?: CommunityResource;
}

/**
 * A selectable resource type on the MTA Community website.
 */
export interface ResourceCategoryOption {
    label: string;
    value: string;
    description?: string;
}