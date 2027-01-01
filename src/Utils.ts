import {readFileSync, statSync} from 'fs';
import {parse} from 'node-html-parser';

import {TEXT_ELLIPSIS} from './constants';

/**
 * Utils class of the lua-mtavscode extension.
 */
export default class Utils {
    /**
     * Allows to convert a string's first letter to uppercase.
     * @param str 
     */
    public static firstLetterUpper(str: string) {
        return str.charAt(0).toUpperCase() + str.substring(1);
    }

    /**
     * This method reads a JSON file SYNCHRONOUSLY. Please be careful when trying to read or parsing large files.
     * @param path 
     * @returns 
     */
    public static loadJsonFile(path: string) {
        try {
            const generatedPath: string = `${__dirname}/${path}`;
            const data: string = readFileSync(generatedPath, 'utf8');
            return JSON.parse(data);
        } catch (error) {
            // The import is kept lazy so this utility can also be required outside the VS Code extension host.
            const vscode = require('vscode');
            vscode.window.showErrorMessage("An error has occurred trying to read the following filepath: " + path);
        }
    }

    /**
     * Checks whether a path exists and is a directory.
     * @param value The path to inspect.
     */
    public static isDirectory(value: string): boolean {
        try {
            return statSync(value).isDirectory();
        } catch {
            return false;
        }
    }

    /**
     * Checks whether a path exists and is a file.
     * @param value The path to inspect.
     */
    public static isFile(value: string): boolean {
        try {
            return statSync(value).isFile();
        } catch {
            return false;
        }
    }

    /**
     * Builds an absolute URL from a base URL, path and optional search parameters.
     * @param baseUrl The base URL.
     * @param path The path, absolute or relative to the base URL.
     * @param params Optional query parameters.
     */
    public static buildUrl(baseUrl: string, path: string, params?: URLSearchParams): string {
        const url: URL = new URL(path, baseUrl);
        if (params) {
            url.search = params.toString();
        }
        return url.href;
    }

    /**
     * Parses an HTML fragment and returns its plain text content with entities decoded.
     * @param value The raw HTML.
     * @returns The text content.
     */
    public static htmlToText(value: string): string {
        if (!value) {
            return '';
        }
        return parse(value).textContent;
    }

    /**
     * Truncates a string so it can be displayed in a compact area.
     * @param value The raw text.
     * @param maxLength Maximum length of the resulting string.
     */
    public static truncateText(value: string, maxLength: number): string {
        const singleLine = (value ?? '').replace(/\s+/g, ' ').trim();
        if (singleLine.length <= maxLength) {
            return singleLine;
        }
        const availableLength: number = Math.max(0, maxLength - TEXT_ELLIPSIS.length);
        return singleLine.substring(0, availableLength).replace(/\s+$/, '') + TEXT_ELLIPSIS;
    }
}