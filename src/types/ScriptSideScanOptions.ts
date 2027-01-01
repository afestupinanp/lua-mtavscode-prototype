/**
 * Options that control which folders are scanned for meta.xml files.
 */
export interface ScriptSideScanOptions {
    /** Folder names or relative paths excluded from the scan. */
    ignoredFolders: Array<string>;
    /** Whether .gitignore files are honored while scanning. */
    useGitignore: boolean;
}
