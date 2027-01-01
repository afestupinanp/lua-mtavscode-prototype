/**
 * A single snippet entry as declared in a VS Code snippet JSON file.
 */
export interface SnippetDefinition {
    /** Description shown in the suggestion list. */
    description?: string;
    /** Prefix or prefixes that trigger the snippet. */
    prefix: string | Array<string>;
    /** Snippet body, either as a single string or an array of lines. */
    body: string | Array<string>;
}
