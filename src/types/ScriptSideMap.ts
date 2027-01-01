/**
 * Maps absolute Lua file paths to the scriptside declared for them in a meta.xml.
 */
export interface ScriptSideMap {
    [filePath: string]: string;
}
