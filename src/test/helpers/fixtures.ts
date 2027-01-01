import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import AdmZip = require('adm-zip');

const temporaryDirectories: Array<string> = [];

process.on('exit', () => {
    for (const directory of temporaryDirectories) {
        fs.rmSync(directory, {recursive: true, force: true});
    }
});

/**
 * Creates a temporary directory that is removed when the process exits.
 */
export const createTempDirectory = (prefix: string = 'lua-mtavscode-test-'): string => {
    const directory: string = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    temporaryDirectories.push(directory);
    return directory;
};

/**
 * Writes a file, creating its parent directories when needed.
 */
export const writeFile = (filePath: string, content: string): string => {
    fs.mkdirSync(path.dirname(filePath), {recursive: true});
    fs.writeFileSync(filePath, content, 'utf8');
    return filePath;
};

/**
 * Builds a zip archive buffer from a map of entry names to contents.
 */
export const createZip = (entries: Record<string, string>): Buffer => {
    const zip: AdmZip = new AdmZip();
    for (const [entryName, content] of Object.entries(entries)) {
        zip.addFile(entryName, Buffer.from(content, 'utf8'));
    }
    return zip.toBuffer();
};

/**
 * Creates a resource folder containing a meta.xml file.
 */
export const createResourceFolder = (root: string, name: string, metaContent: string): string => {
    const resourcePath: string = path.join(root, name);
    writeFile(path.join(resourcePath, 'meta.xml'), metaContent);
    return resourcePath;
};

/**
 * Builds a meta.xml with the given script tags.
 */
export const buildMetaXml = (scripts: Array<{src: string, type: string}>): string => {
    const tags: string = scripts
        .map((script) => `    <script src="${script.src}" type="${script.type}" />`)
        .join('\n');
    return `<meta>\n    <info name="test" />\n${tags}\n</meta>\n`;
};
