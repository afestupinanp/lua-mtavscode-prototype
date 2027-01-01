import * as fs from 'fs';
import * as path from 'path';
import ignore, { Ignore } from 'ignore';

import {
    DEFAULT_IGNORED_FOLDERS,
    GITIGNORE_FILE_NAME,
    META_XML_FILE_NAME,
    META_XML_GLOB_PATTERN,
    META_XML_SCRIPT_SRC_ATTRIBUTE,
    META_XML_SCRIPT_TAG,
    META_XML_SCRIPT_TYPE_ATTRIBUTE
} from '../constants';
import Scriptside from '../enums/Scriptside';
import { ReportedIssue } from '../types/ReportedIssue';
import { ScriptSideMap } from '../types/ScriptSideMap';
import { ScriptSideScanOptions } from '../types/ScriptSideScanOptions';
import Utils from '../Utils';
import { MTAServer } from './MTAServer';

/** Scriptside values accepted in a meta.xml script type attribute. */
const VALID_SCRIPT_SIDES: Set<string> = new Set([Scriptside.CLIENT, Scriptside.SERVER, Scriptside.SHARED]);

/**
 * Resolves the scriptside of a Lua file by reading the meta.xml files of the workspace.
 */
export class ScriptSideResolver {
    private readonly scriptSides: ScriptSideMap = {};
    private ignoredFolders: Set<string> = new Set(DEFAULT_IGNORED_FOLDERS);
    private useGitignore: boolean = false;

    /**
     * Rebuilds the scriptside map by scanning the given roots for meta.xml files.
     * @param roots Workspace folders or meta.xml file paths to scan.
     * @param options Options controlling which folders are scanned.
     */
    public refresh(roots: Array<string>, options?: ScriptSideScanOptions): void {
        this.clear();
        this.applyOptions(options);
        for (const root of roots) {
            this.loadRoot(root);
        }
    }

    /**
     * Removes every entry from the scriptside map.
     */
    public clear(): void {
        for (const filePath of Object.keys(this.scriptSides)) {
            delete this.scriptSides[filePath];
        }
    }

    /**
     * Returns the scriptside declared for a file in a meta.xml, or shared when unknown.
     * @param filePath The absolute path of the Lua file.
     */
    public getScriptSide(filePath: string): string {
        if (!filePath) {
            return Scriptside.SHARED;
        }
        return this.scriptSides[path.resolve(filePath)] ?? Scriptside.SHARED;
    }

    /**
     * Stores the scan options, always keeping the default ignored folders.
     * @param options Options controlling which folders are scanned.
     */
    private applyOptions(options?: ScriptSideScanOptions): void {
        this.ignoredFolders = new Set(DEFAULT_IGNORED_FOLDERS);
        for (const folder of options?.ignoredFolders ?? []) {
            const normalized: string = ScriptSideResolver.normalizeRelativePath(folder);
            if (normalized) {
                this.ignoredFolders.add(normalized);
            }
        }
        this.useGitignore = options?.useGitignore ?? false;
    }

    /**
     * Loads a root path, which can be a directory or a meta.xml file.
     * @param rootPath The root path to scan.
     */
    private loadRoot(rootPath: string): void {
        if (!rootPath) {
            return;
        }

        const resolvedRoot: string = path.resolve(rootPath);
        if (Utils.isFile(resolvedRoot)) {
            if (path.basename(resolvedRoot) === META_XML_FILE_NAME) {
                this.loadMetaFile(resolvedRoot);
            }
            return;
        }

        const gitignore: Ignore | undefined = this.useGitignore ? this.loadGitignore(resolvedRoot) : undefined;
        this.walkDirectory(resolvedRoot, resolvedRoot, gitignore);
    }

    /**
     * Recursively scans a directory for meta.xml files.
     * @param directoryPath The directory to scan.
     * @param rootPath The root the scan started from, used for relative ignore checks.
     * @param gitignore The gitignore rules inherited from parent directories.
     */
    private walkDirectory(directoryPath: string, rootPath: string, gitignore: Ignore | undefined): void {
        let entries: Array<fs.Dirent>;
        try {
            entries = fs.readdirSync(directoryPath, {withFileTypes: true});
        } catch {
            return;
        }

        const localGitignore: Ignore | undefined = this.useGitignore
            ? this.loadGitignore(directoryPath, gitignore)
            : undefined;

        for (const entry of entries) {
            const entryPath: string = path.join(directoryPath, entry.name);
            if (entry.isDirectory()) {
                if (this.isIgnoredDirectory(entryPath, rootPath, localGitignore)) {
                    continue;
                }
                this.walkDirectory(entryPath, rootPath, localGitignore);
            } else if (entry.isFile() && entry.name === META_XML_FILE_NAME) {
                if (!this.isIgnoredPath(entryPath, rootPath, localGitignore)) {
                    this.loadMetaFile(entryPath);
                }
            }
        }
    }

    /**
     * Checks whether a directory must be skipped by the scan.
     * @param directoryPath The absolute directory path.
     * @param rootPath The root the scan started from.
     * @param gitignore The active gitignore rules.
     */
    private isIgnoredDirectory(directoryPath: string, rootPath: string, gitignore: Ignore | undefined): boolean {
        const relativePath: string = ScriptSideResolver.normalizeRelativePath(path.relative(rootPath, directoryPath));
        if (!relativePath) {
            return false;
        }

        const segments: Array<string> = relativePath.split('/');
        if (segments.some((segment) => this.ignoredFolders.has(segment))) {
            return true;
        }
        if (this.ignoredFolders.has(relativePath)) {
            return true;
        }
        return this.isIgnoredPath(directoryPath, rootPath, gitignore);
    }

    /**
     * Checks whether a path is ignored by the active gitignore rules.
     * @param targetPath The absolute path to check.
     * @param rootPath The root the scan started from.
     * @param gitignore The active gitignore rules.
     */
    private isIgnoredPath(targetPath: string, rootPath: string, gitignore: Ignore | undefined): boolean {
        if (!gitignore) {
            return false;
        }
        const relativePath: string = ScriptSideResolver.normalizeRelativePath(path.relative(rootPath, targetPath));
        if (!relativePath) {
            return false;
        }
        return gitignore.ignores(relativePath);
    }

    /**
     * Reads the .gitignore of a directory and merges it with the inherited rules.
     * @param directoryPath The directory that may contain a .gitignore.
     * @param parent The gitignore rules inherited from parent directories.
     */
    private loadGitignore(directoryPath: string, parent?: Ignore): Ignore | undefined {
        const gitignorePath: string = path.join(directoryPath, GITIGNORE_FILE_NAME);
        if (!Utils.isFile(gitignorePath)) {
            return parent;
        }

        let content: string;
        try {
            content = fs.readFileSync(gitignorePath, 'utf8');
        } catch {
            return parent;
        }

        const gitignore: Ignore = ignore();
        if (parent) {
            gitignore.add(parent);
        }
        gitignore.add(content);
        return gitignore;
    }

    /**
     * Parses a meta.xml file and registers the scriptside of every script it declares.
     * @param metaPath The meta.xml path.
     */
    private loadMetaFile(metaPath: string): void {
        let content: string;
        try {
            content = fs.readFileSync(metaPath, 'utf8');
        } catch (error) {
            Utils.reportIssues(metaPath, [{
                message: `Could not read ${metaPath} to detect the scriptside: ${error instanceof Error ? error.message : String(error)}`,
                isError: true
            }]);
            return;
        }

        const resourcePath: string = path.dirname(metaPath);
        const parsed: any = MTAServer.parseMetaXml(content);
        const metaNode: any = parsed.$children && parsed.$children.meta && parsed.$children.meta.length > 0
            ? parsed.$children.meta[0]
            : parsed;
        const scriptNodes: Array<any> = metaNode.$children && metaNode.$children[META_XML_SCRIPT_TAG]
            ? metaNode.$children[META_XML_SCRIPT_TAG]
            : [];

        const issues: Array<ReportedIssue> = [];
        for (const scriptNode of scriptNodes) {
            const attributes: Record<string, string> = scriptNode.$ ?? {};
            const src: string = attributes[META_XML_SCRIPT_SRC_ATTRIBUTE];
            const type: string = (attributes[META_XML_SCRIPT_TYPE_ATTRIBUTE] ?? '').trim().toLowerCase();
            if (!src) {
                issues.push({
                    message: `Could not detect the scriptside of a <${META_XML_SCRIPT_TAG}> tag in ${metaPath}: missing "${META_XML_SCRIPT_SRC_ATTRIBUTE}" attribute.`,
                    isError: false
                });
                continue;
            }
            if (!VALID_SCRIPT_SIDES.has(type)) {
                issues.push({
                    message: `Could not detect the scriptside of "${src}" in ${metaPath}: invalid "${META_XML_SCRIPT_TYPE_ATTRIBUTE}" value "${type}".`,
                    isError: false
                });
                continue;
            }
            this.registerScript(resourcePath, src, type);
        }

        Utils.reportIssues(metaPath, issues);
    }

    /**
     * Registers the scriptside of a script src attribute, expanding glob patterns when present.
     * @param resourcePath The directory containing the meta.xml.
     * @param src The script src attribute value.
     * @param type The scriptside declared in the meta.xml.
     */
    private registerScript(resourcePath: string, src: string, type: string): void {
        const normalizedSrc: string = src.replace(/\\/g, '/');
        if (!META_XML_GLOB_PATTERN.test(normalizedSrc)) {
            this.scriptSides[path.resolve(resourcePath, normalizedSrc)] = type;
            return;
        }

        const pattern: RegExp = ScriptSideResolver.globToRegExp(normalizedSrc);
        this.walkFiles(resourcePath, (filePath: string) => {
            const relativePath: string = path.relative(resourcePath, filePath).replace(/\\/g, '/');
            if (pattern.test(relativePath)) {
                this.scriptSides[path.resolve(filePath)] = type;
            }
        });
    }

    /**
     * Recursively visits every file inside a directory.
     * @param directoryPath The directory to walk.
     * @param onFile Callback invoked with each file path.
     */
    private walkFiles(directoryPath: string, onFile: (filePath: string) => void): void {
        let entries: Array<fs.Dirent>;
        try {
            entries = fs.readdirSync(directoryPath, {withFileTypes: true});
        } catch {
            return;
        }

        for (const entry of entries) {
            const entryPath: string = path.join(directoryPath, entry.name);
            if (entry.isDirectory()) {
                if (this.ignoredFolders.has(entry.name)) {
                    continue;
                }
                this.walkFiles(entryPath, onFile);
            } else if (entry.isFile()) {
                onFile(entryPath);
            }
        }
    }

    /**
     * Normalizes a path to use forward slashes and no leading or trailing separators.
     * @param value The raw path.
     */
    private static normalizeRelativePath(value: string): string {
        return (value ?? '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    }

    /**
     * Converts a meta.xml src glob pattern into a regular expression.
     * @param pattern The glob pattern using forward slashes.
     */
    private static globToRegExp(pattern: string): RegExp {
        let source: string = '';
        for (let index = 0; index < pattern.length; index++) {
            const char: string = pattern[index];
            if (char === '*') {
                if (pattern[index + 1] === '*') {
                    source += '.*';
                    index++;
                } else {
                    source += '[^/]*';
                }
            } else if (char === '?') {
                source += '[^/]';
            } else {
                source += char.replace(/[.+^${}()|[\]\\]/g, '\\$&');
            }
        }
        return new RegExp(`^${source}$`);
    }
}
