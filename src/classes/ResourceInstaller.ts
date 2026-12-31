import * as fs from 'fs';
import * as path from 'path';
import AdmZip = require('adm-zip');

import { MAX_RESOURCE_ARCHIVE_SIZE_BYTES } from '../constants';
import { LocalResource } from '../types/Resource';

/**
 * Extracts and installs downloaded MTA resources into the local resources folder.
 */
export class ResourceInstaller {
    /**
     * Installs a downloaded resource archive into the given destination directory.
     * If the archive contains a single top-level folder with a meta.xml, that folder becomes the destination.
     * @param archive The downloaded zip archive.
     * @param destinationPath The intended directory for the resource.
     * @returns The actual resource directory created.
     */
    public static install(archive: Buffer, destinationPath: string): string {
        let zip: AdmZip;
        try {
            zip = new AdmZip(archive, {maxSize: MAX_RESOURCE_ARCHIVE_SIZE_BYTES});
        } catch (error) {
            throw new Error(`The resource archive could not be read: ${error instanceof Error ? error.message : String(error)}`);
        }

        const entries: Array<AdmZip.IZipEntry> = zip.getEntries();
        if (entries.length === 0) {
            throw new Error('The resource archive is empty.');
        }

        for (const entry of entries) {
            if (ResourceInstaller.isUnsafeEntryName(entry.entryName)) {
                throw new Error(`The resource archive contains an unsafe path: ${entry.entryName}`);
            }
        }

        const destination: string = path.resolve(destinationPath);
        const stagingPath: string = ResourceInstaller.createStagingDirectory(destination);
        try {
            zip.extractAllTo(stagingPath, true);
            const resolvedResourcePath: string = ResourceInstaller.resolveResourceDirectory(stagingPath);
            if (!fs.existsSync(path.join(resolvedResourcePath, 'meta.xml'))) {
                throw new Error('The resource archive does not contain a meta.xml file.');
            }

            if (fs.existsSync(destination)) {
                fs.rmSync(destination, {recursive: true, force: true});
            }

            fs.mkdirSync(path.dirname(destination), {recursive: true});
            fs.renameSync(resolvedResourcePath, destination);
            return destination;
        } catch (error) {
            fs.rmSync(stagingPath, {recursive: true, force: true});
            throw error;
        }
    }

    /**
     * Removes a local resource directory.
     * @param resource The local resource to remove.
     */
    public static remove(resource: LocalResource): void {
        if (fs.existsSync(resource.path)) {
            fs.rmSync(resource.path, {recursive: true, force: true});
        }
    }

    /**
     * Checks whether a zip entry name could escape the target directory.
     * @param entryName The zip entry name.
     */
    private static isUnsafeEntryName(entryName: string): boolean {
        if (!entryName) {
            return false;
        }
        const normalized: string = entryName.replace(/\\/g, '/');
        if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) {
            return true;
        }
        return normalized.split('/').some((segment: string) => segment === '..');
    }

    /**
     * Creates a unique temporary directory for extraction.
     * @param destination The intended resource directory.
     */
    private static createStagingDirectory(destination: string): string {
        const parent: string = path.dirname(destination);
        const baseName: string = path.basename(destination);
        const stagingPath: string = path.join(parent, `.lua-mtavscode-staging-${baseName}-${process.pid}-${Date.now()}`);
        fs.mkdirSync(stagingPath, {recursive: true});
        return stagingPath;
    }

    /**
     * Determines whether the files should be kept at the staging root or under a single top-level folder.
     * @param stagingPath The extraction directory.
     */
    private static resolveResourceDirectory(stagingPath: string): string {
        if (fs.existsSync(path.join(stagingPath, 'meta.xml'))) {
            return stagingPath;
        }

        const entries: Array<fs.Dirent> = fs.readdirSync(stagingPath, {withFileTypes: true});
        const firstDirectory: fs.Dirent | undefined = entries[0];
        if (entries.length === 1 && firstDirectory && firstDirectory.isDirectory()) {
            return path.join(stagingPath, firstDirectory.name);
        }

        return stagingPath;
    }
}