import * as path from 'path';

import { META_XML_FILE_NAME, META_XML_INCLUDE_RESOURCE_ATTRIBUTE, META_XML_INCLUDE_TAG } from '../constants';
import { MTAServer } from './MTAServer';

/**
 * Describes where and what to insert to include a resource in a meta.xml.
 */
export interface IncludeInsertion {
    /** Character offset in the meta.xml contents where the include line starts. */
    offset: number;
    /** Text to insert at the offset, including line ending and indentation. */
    text: string;
}

/**
 * Edits MTA resource meta.xml contents.
 */
export class MetaXmlEditor {
    /**
     * Builds the include tag for a resource name.
     * @param resourceName The name of the resource to include.
     */
    public static buildIncludeTag(resourceName: string): string {
        const escapedName: string = MetaXmlEditor.escapeXmlAttribute(resourceName);
        return `<${META_XML_INCLUDE_TAG} ${META_XML_INCLUDE_RESOURCE_ATTRIBUTE}="${escapedName}" />`;
    }

    /**
     * Computes the insertion needed to add an include tag for a resource to meta.xml contents.
     * Returns undefined when the meta.xml contents have no <meta> block.
     * @param content The meta.xml contents.
     * @param resourceName The name of the resource to include.
     */
    public static getIncludeInsertion(content: string, resourceName: string): IncludeInsertion | undefined {
        const openingTag: RegExpMatchArray | null = content.match(/<meta\b[^>]*>/i);
        if (!openingTag || openingTag.index === undefined) {
            return undefined;
        }

        const includeTag: string = MetaXmlEditor.buildIncludeTag(resourceName);
        const lineEnding: string = MetaXmlEditor.detectLineEnding(content);
        const indent: string = MetaXmlEditor.detectIndent(content);
        const openingTagEnd: number = openingTag.index + openingTag[0].length;
        const newlineIndex: number = content.indexOf('\n', openingTagEnd);

        if (newlineIndex === -1) {
            const hasContentAfterTag: boolean = content.length > openingTagEnd;
            const text: string = `${lineEnding}${indent}${includeTag}${hasContentAfterTag ? lineEnding : ''}`;
            return {offset: openingTagEnd, text: text};
        }

        const lineStart: number = newlineIndex + 1;
        return {
            offset: lineStart,
            text: `${indent}${includeTag}${lineEnding}`
        };
    }

    /**
     * Adds an include tag to meta.xml contents and returns the updated content.
     * Returns undefined when the meta.xml contents have no <meta> block.
     * @param content The meta.xml contents.
     * @param resourceName The name of the resource to include.
     */
    public static addInclude(content: string, resourceName: string): string | undefined {
        const insertion: IncludeInsertion | undefined = MetaXmlEditor.getIncludeInsertion(content, resourceName);
        if (!insertion) {
            return undefined;
        }
        return `${content.substring(0, insertion.offset)}${insertion.text}${content.substring(insertion.offset)}`;
    }

    /**
     * Checks whether the meta.xml contents already include the given resource.
     * @param content The meta.xml contents.
     * @param resourceName The name of the resource to check.
     */
    public static isResourceIncluded(content: string, resourceName: string): boolean {
        const parsed: any = MTAServer.parseMetaXml(content);
        const metaNode: any = parsed.$children && parsed.$children.meta && parsed.$children.meta.length > 0
            ? parsed.$children.meta[0]
            : parsed;
        const includeNodes: Array<any> = metaNode.$children && metaNode.$children[META_XML_INCLUDE_TAG]
            ? metaNode.$children[META_XML_INCLUDE_TAG]
            : [];

        return includeNodes.some((node: any) => node.$ && node.$[META_XML_INCLUDE_RESOURCE_ATTRIBUTE] === resourceName);
    }

    /**
     * Checks whether the given path points to a meta.xml file.
     * @param filePath The file path.
     */
    public static isMetaXmlFile(filePath: string): boolean {
        return path.basename(filePath) === META_XML_FILE_NAME;
    }

    /**
     * Escapes a value for use inside a double-quoted XML attribute.
     * @param value The raw value.
     */
    private static escapeXmlAttribute(value: string): string {
        return value
            .replace(/&/g, '&amp;')
            .replace(/"/g, '&quot;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
    }

    /**
     * Detects the line ending used by a file.
     * @param content The file contents.
     */
    private static detectLineEnding(content: string): string {
        return content.indexOf('\r\n') !== -1 ? '\r\n' : '\n';
    }

    /**
     * Detects the indentation used by the first indented child inside the <meta> block.
     * @param content The meta.xml contents.
     */
    private static detectIndent(content: string): string {
        const indentMatch: RegExpMatchArray | null = content.match(/\r?\n([ \t]+)</);
        return indentMatch ? indentMatch[1] : '';
    }
}
