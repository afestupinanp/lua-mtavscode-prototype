import * as fs from 'fs';
import * as path from 'path';

import { MTA_RESOURCES_PATH_SEGMENTS, TILDE_PREFIX_LENGTH } from '../constants';
import { LocalResource, LocalResourceGroup, LocalResourceInfo, MTAServerPaths } from '../types/Resource';

/**
 * Resolves and scans a local MTA:SA server installation.
 */
export class MTAServer {
    /**
     * Expands a leading tilde to the current user's home directory.
     * @param value The raw path configured by the user.
     */
    public static expandHome(value: string): string {
        if (!value) {
            return value;
        }

        const homeDir: string = process.env.HOME || process.env.USERPROFILE || '';
        if (!homeDir) {
            return value;
        }

        if (value === '~') {
            return homeDir;
        }

        if (value.startsWith('~/') || value.startsWith('~\\')) {
            return path.join(homeDir, value.substring(TILDE_PREFIX_LENGTH));
        }

        return value;
    }

    /**
     * Checks whether the given path looks like a valid MTA:SA server directory.
     * @param serverPath The configured server path.
     */
    public static getServerPaths(serverPath: string): MTAServerPaths | undefined {
        if (!serverPath || !serverPath.trim()) {
            return undefined;
        }

        const resolvedServerPath: string = path.resolve(MTAServer.expandHome(serverPath.trim()));
        const resourcesPath: string = path.join(resolvedServerPath, ...MTA_RESOURCES_PATH_SEGMENTS);
        if (!MTAServer.isDirectory(resourcesPath)) {
            return undefined;
        }

        return {serverPath: resolvedServerPath, resourcesPath};
    }

    /**
     * Checks whether a path exists and is a directory.
     * @param value The path to inspect.
     */
    public static isDirectory(value: string): boolean {
        try {
            return fs.statSync(value).isDirectory();
        } catch {
            return false;
        }
    }

    /**
     * Reads the meta.xml of a resource and extracts its basic info.
     * @param resourcePath The resource directory.
     * @param metaPath The meta.xml path.
     */
    public static readResourceInfo(resourcePath: string, metaPath: string): LocalResourceInfo {
        try {
            const content: string = fs.readFileSync(metaPath, 'utf8');
            const node: any = MTAServer.parseMetaXml(content);
            const metaNode: any = node.$children && node.$children.meta && node.$children.meta.length > 0
                ? node.$children.meta[0]
                : node;
            const infoNodes: Array<any> = metaNode.$children && metaNode.$children.info ? metaNode.$children.info : [];
            const attributes: Record<string, string> = infoNodes.length > 0 && infoNodes[0].$ ? infoNodes[0].$ : {};
            const info: LocalResourceInfo = {
                name: attributes.name || path.basename(resourcePath),
                description: attributes.description,
                author: attributes.author,
                type: attributes.type,
                version: attributes.version
            };

            return info;
        } catch {
            return {name: path.basename(resourcePath)};
        }
    }

    /**
     * Scans the local resources folder and builds a hierarchy of groups and resources.
     * Directories containing a meta.xml are treated as resources; directories without one are groups.
     * @param resourcesPath The local resources folder.
     */
    public static scanResources(resourcesPath: string): LocalResourceGroup {
        return MTAServer.scanGroup(resourcesPath, path.basename(resourcesPath));
    }

    /**
     * Parses the simple XML structure of a meta.xml file without external dependencies.
     * @param content The meta.xml contents.
     */
    public static parseMetaXml(content: string): any {
        const withoutComments: string = content.replace(/<!--[\s\S]*?-->/g, '');
        const root: any = {$: {}, $children: {}};
        const stack: Array<any> = [root];
        const tagRegex: RegExp = /<\s*(\/?)\s*([A-Za-z_][\w:.-]*)([^>]*?)(\/?)\s*>/g;
        let match: RegExpExecArray | null;

        while ((match = tagRegex.exec(withoutComments)) !== null) {
            const isClosing: boolean = match[1] === '/';
            const tagName: string = match[2];
            const rawAttributes: string = match[3] || '';
            const isSelfClosing: boolean = match[4] === '/';

            if (isClosing) {
                if (stack.length > 1) {
                    stack.pop();
                }
                continue;
            }

            const node: any = {$: MTAServer.parseXmlAttributes(rawAttributes), $children: {}};
            const parent: any = stack[stack.length - 1];
            if (!parent.$children[tagName]) {
                parent.$children[tagName] = [];
            }
            parent.$children[tagName].push(node);

            if (!isSelfClosing) {
                stack.push(node);
            }
        }

        return root;
    }

    /**
     * Extracts XML attributes from a tag's raw attribute string.
     * @param rawAttributes The raw attribute string.
     */
    private static parseXmlAttributes(rawAttributes: string): Record<string, string> {
        const attributes: Record<string, string> = {};
        const attributeRegex: RegExp = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
        let match: RegExpExecArray | null;

        while ((match = attributeRegex.exec(rawAttributes)) !== null) {
            attributes[match[1]] = match[2] ?? match[3] ?? '';
        }

        return attributes;
    }

    /**
     * Scans a single directory, recursing into subdirectories.
     * @param groupPath The directory to scan.
     * @param groupName The display name for a directory that is not a resource.
     */
    private static scanGroup(groupPath: string, groupName: string): LocalResourceGroup {
        const group: LocalResourceGroup = {name: groupName, path: groupPath, groups: [], resources: []};

        if (!MTAServer.isDirectory(groupPath)) {
            return group;
        }

        let entries: Array<fs.Dirent>;
        try {
            entries = fs.readdirSync(groupPath, {withFileTypes: true});
        } catch {
            return group;
        }

        for (const entry of entries) {
            if (!entry.isDirectory()) {
                continue;
            }

            const childPath: string = path.join(groupPath, entry.name);
            const metaPath: string = path.join(childPath, 'meta.xml');
            if (MTAServer.isFile(metaPath)) {
                const info: LocalResourceInfo = MTAServer.readResourceInfo(childPath, metaPath);
                const resource: LocalResource = {
                    name: entry.name,
                    path: childPath,
                    metaPath,
                    info: info
                };
                group.resources.push(resource);
            } else {
                const nested: LocalResourceGroup = MTAServer.scanGroup(childPath, entry.name);
                if (nested.groups.length > 0 || nested.resources.length > 0) {
                    group.groups.push(nested);
                }
            }
        }

        group.groups.sort((a, b) => a.name.localeCompare(b.name));
        group.resources.sort((a, b) => a.name.localeCompare(b.name));
        return group;
    }

    /**
     * Checks whether a path exists and is a file.
     * @param value The path to inspect.
     */
    private static isFile(value: string): boolean {
        try {
            return fs.statSync(value).isFile();
        } catch {
            return false;
        }
    }
}