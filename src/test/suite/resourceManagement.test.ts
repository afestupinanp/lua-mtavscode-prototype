import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import AdmZip = require('adm-zip');

import { MetaXmlEditor } from '../../classes/MetaXmlEditor';
import { MTACommunityClient } from '../../classes/MTACommunityClient';
import { MTAServer } from '../../classes/MTAServer';
import { ResourceInstaller } from '../../classes/ResourceInstaller';
import { CommunityResource, CommunitySearchResult, LocalResource, LocalResourceGroup } from '../../types/Resource';
import { createResourceFolder, createTempDirectory, createZip, writeFile } from '../helpers/fixtures';
import { resetVscodeStub } from '../helpers/vscodeStub';

const SEARCH_HTML: string = `
<main>
    <p>Showing results 1 - 20 of 45</p>
    <table>
        <tr class="row1">
            <td><a href="index.php?p=resources&s=details&id=123">my-resource</a></td>
            <td>My Long Resource Name</td>
            <td>A resource description</td>
            <td>Script</td>
        </tr>
        <tr class="row2">
            <td><a href="index.php?p=resources&s=details&id=456">other-resource</a></td>
            <td>Other</td>
            <td>Other description</td>
            <td>Map</td>
        </tr>
        <tr class="row1">
            <td><a href="index.php?p=resources&s=details&id=123">duplicate</a></td>
            <td>Duplicate</td>
            <td>Duplicate row</td>
            <td>Script</td>
        </tr>
        <tr class="row1">
            <td><a href="index.php?p=resources&s=list">not a resource</a></td>
            <td>Invalid</td>
            <td>Invalid row</td>
            <td>Script</td>
        </tr>
    </table>
</main>
`;

const DETAILS_HTML: string = `
<html>
<head>
<script type="application/ld+json">
{
    "@graph": [
        {"@type": "WebPage", "name": "ignored"},
        {
            "@type": "SoftwareApplication",
            "name": "Detailed Resource",
            "description": "Detailed description",
            "applicationCategory": "Gamemode",
            "softwareVersion": "1.2.3",
            "dateModified": "2024-01-02",
            "interactionStatistic": {"userInteractionCount": "987"},
            "aggregateRating": {"ratingValue": "4.5"}
        }
    ]
}
</script>
</head>
<body>
<table id="resinfo">
    <tr><th>Category:</th><td>Gamemode</td></tr>
    <tr><th>Downloads:</th><td>987</td></tr>
</table>
</body>
</html>
`;

suite('Resource management', () => {
    setup(() => {
        resetVscodeStub();
    });

    suite('MTAServer', () => {
        test('getServerPaths resolves a valid server directory', () => {
            const serverPath: string = createTempDirectory();
            const resourcesPath: string = path.join(serverPath, 'mods', 'deathmatch', 'resources');
            fs.mkdirSync(resourcesPath, {recursive: true});

            const paths = MTAServer.getServerPaths(serverPath);

            assert.ok(paths);
            assert.strictEqual(paths?.serverPath, path.resolve(serverPath));
            assert.strictEqual(paths?.resourcesPath, resourcesPath);
        });

        test('getServerPaths rejects empty or invalid paths', () => {
            const serverPath: string = createTempDirectory();

            assert.strictEqual(MTAServer.getServerPaths(''), undefined);
            assert.strictEqual(MTAServer.getServerPaths('   '), undefined);
            assert.strictEqual(MTAServer.getServerPaths(serverPath), undefined);
        });

        test('expandHome expands a leading tilde', () => {
            const homeDir: string = process.env.HOME || process.env.USERPROFILE || '';
            if (!homeDir) {
                return;
            }

            assert.strictEqual(MTAServer.expandHome('~'), homeDir);
            assert.strictEqual(MTAServer.expandHome('~/server'), path.join(homeDir, 'server'));
            assert.strictEqual(MTAServer.expandHome('/absolute/path'), '/absolute/path');
        });

        test('parseMetaXml extracts tags and attributes', () => {
            const parsed: any = MTAServer.parseMetaXml(`
                <meta>
                    <!-- comment -->
                    <info name="my-resource" author="someone" />
                    <script src="server.lua" type="server" />
                    <script src="client.lua" type="client" />
                </meta>
            `);

            const metaNode: any = parsed.$children.meta[0];
            assert.strictEqual(metaNode.$children.info[0].$.name, 'my-resource');
            assert.strictEqual(metaNode.$children.info[0].$.author, 'someone');
            assert.strictEqual(metaNode.$children.script.length, 2);
            assert.strictEqual(metaNode.$children.script[0].$.src, 'server.lua');
            assert.strictEqual(metaNode.$children.script[1].$.type, 'client');
        });

        test('scanResources builds groups and resources from the resources folder', () => {
            const resourcesPath: string = createTempDirectory();
            createResourceFolder(resourcesPath, 'root-resource', '<meta><info name="Root" description="Root desc" author="me" type="script" version="1.0" /></meta>');
            createResourceFolder(path.join(resourcesPath, '[gamemodes]'), 'freeroam', '<meta><info name="Freeroam" type="gamemode" /></meta>');
            createResourceFolder(path.join(resourcesPath, '[gamemodes]'), 'race', '<meta><info name="Race" type="gamemode" /></meta>');
            createResourceFolder(path.join(resourcesPath, '[maps]', 'nested'), 'map-one', '<meta><info name="Map One" type="map" /></meta>');
            fs.mkdirSync(path.join(resourcesPath, 'empty-group'), {recursive: true});

            const group: LocalResourceGroup = MTAServer.scanResources(resourcesPath);

            assert.strictEqual(group.name, path.basename(resourcesPath));
            assert.deepStrictEqual(group.resources.map((resource) => resource.name), ['root-resource']);
            assert.strictEqual(group.resources[0].info.name, 'Root');
            assert.strictEqual(group.resources[0].info.description, 'Root desc');
            assert.strictEqual(group.resources[0].info.author, 'me');
            assert.strictEqual(group.resources[0].info.type, 'script');
            assert.strictEqual(group.resources[0].info.version, '1.0');

            assert.deepStrictEqual(group.groups.map((nested) => nested.name), ['[gamemodes]', '[maps]']);
            const gamemodes: LocalResourceGroup = group.groups[0];
            assert.deepStrictEqual(gamemodes.resources.map((resource) => resource.name), ['freeroam', 'race']);
            const maps: LocalResourceGroup = group.groups[1];
            assert.strictEqual(maps.resources.length, 0);
            assert.deepStrictEqual(maps.groups.map((nested) => nested.name), ['nested']);
            assert.deepStrictEqual(maps.groups[0].resources.map((resource) => resource.name), ['map-one']);
        });

        test('scanResources returns an empty group for a missing folder', () => {
            const group: LocalResourceGroup = MTAServer.scanResources(path.join(createTempDirectory(), 'missing'));

            assert.strictEqual(group.resources.length, 0);
            assert.strictEqual(group.groups.length, 0);
        });
    });

    suite('MTACommunityClient', () => {
        test('parseSearchResult parses rows, deduplicates ids and computes pagination', () => {
            const client: MTACommunityClient = new MTACommunityClient();

            const result: CommunitySearchResult = client.parseSearchResult(SEARCH_HTML, 1);

            assert.strictEqual(result.page, 1);
            assert.strictEqual(result.total, 45);
            assert.strictEqual(result.totalPages, 3);
            assert.strictEqual(result.items.length, 2);
            assert.deepStrictEqual(result.items[0], {
                id: 123,
                name: 'my-resource',
                longName: 'My Long Resource Name',
                description: 'A resource description',
                category: 'Script'
            });
            assert.strictEqual(result.items[1].id, 456);
            assert.strictEqual(result.items[1].name, 'other-resource');
        });

        test('parseSearchResult falls back to item count when total is missing', () => {
            const client: MTACommunityClient = new MTACommunityClient();
            const html: string = SEARCH_HTML.replace(/<p>Showing results[^<]*<\/p>/, '');

            const result: CommunitySearchResult = client.parseSearchResult(html, 2);

            assert.strictEqual(result.page, 2);
            assert.strictEqual(result.total, 2);
            assert.strictEqual(result.totalPages, 0);
        });

        test('searchResources builds the expected query URL and parses the response', async () => {
            const client: MTACommunityClient = new MTACommunityClient();
            const requestedUrls: Array<string> = [];
            const originalFetch: typeof fetch = global.fetch;
            global.fetch = (async (url: any) => {
                requestedUrls.push(String(url));
                return new Response(SEARCH_HTML, {status: 200, headers: {'content-type': 'text/html'}});
            }) as typeof fetch;

            try {
                const result: CommunitySearchResult = await client.searchResources({
                    name: 'my resource',
                    description: 'desc',
                    category: '3',
                    page: 2
                });

                assert.strictEqual(requestedUrls.length, 1);
                const url: URL = new URL(requestedUrls[0]);
                assert.strictEqual(url.origin, 'https://community.multitheftauto.com');
                assert.strictEqual(url.pathname, '/index.php');
                assert.strictEqual(url.searchParams.get('p'), 'resources');
                assert.strictEqual(url.searchParams.get('s'), 'list');
                assert.strictEqual(url.searchParams.get('name'), 'my resource');
                assert.strictEqual(url.searchParams.get('descr'), 'desc');
                assert.strictEqual(url.searchParams.get('category'), '3');
                assert.strictEqual(url.searchParams.get('page'), '2');
                assert.strictEqual(result.items.length, 2);
            } finally {
                global.fetch = originalFetch;
            }
        });

        test('searchResources omits the page parameter for the first page', async () => {
            const client: MTACommunityClient = new MTACommunityClient();
            const requestedUrls: Array<string> = [];
            const originalFetch: typeof fetch = global.fetch;
            global.fetch = (async (url: any) => {
                requestedUrls.push(String(url));
                return new Response(SEARCH_HTML, {status: 200, headers: {'content-type': 'text/html'}});
            }) as typeof fetch;

            try {
                await client.searchResources({page: 1});

                const url: URL = new URL(requestedUrls[0]);
                assert.strictEqual(url.searchParams.has('page'), false);
                assert.strictEqual(url.searchParams.has('name'), false);
            } finally {
                global.fetch = originalFetch;
            }
        });

        test('getResourceDetails extracts metadata from JSON-LD and the info table', async () => {
            const client: MTACommunityClient = new MTACommunityClient();
            const originalFetch: typeof fetch = global.fetch;
            global.fetch = (async () => new Response(DETAILS_HTML, {status: 200, headers: {'content-type': 'text/html'}})) as typeof fetch;

            try {
                const resource: CommunityResource = await client.getResourceDetails({id: 123, name: 'my-resource'});

                assert.strictEqual(resource.longName, 'Detailed Resource');
                assert.strictEqual(resource.description, 'Detailed description');
                assert.strictEqual(resource.category, 'Gamemode');
                assert.strictEqual(resource.version, '1.2.3');
                assert.strictEqual(resource.publishDate, '2024-01-02');
                assert.strictEqual(resource.downloads, 987);
                assert.strictEqual(resource.rating, 4.5);
            } finally {
                global.fetch = originalFetch;
            }
        });

        test('downloadResource follows the two-step download flow with cookie and referer', async () => {
            const client: MTACommunityClient = new MTACommunityClient();
            const archive: Buffer = createZip({'meta.xml': '<meta />'});
            const requests: Array<{url: string, headers: Record<string, string>}> = [];
            const originalFetch: typeof fetch = global.fetch;
            global.fetch = (async (url: any, init: any) => {
                requests.push({url: String(url), headers: init?.headers ?? {}});
                if (String(url).includes('s=download')) {
                    return new Response(
                        '<html><body><a href="doDownload.php?resource=123&v=1">Download</a></body></html>',
                        {status: 200, headers: {'content-type': 'text/html', 'set-cookie': 'PHPSESSID=abc123; path=/'}}
                    );
                }
                return new Response(archive, {status: 200, headers: {'content-type': 'application/zip'}});
            }) as typeof fetch;

            try {
                const result: Buffer = await client.downloadResource({id: 123, name: 'my-resource'});

                assert.strictEqual(requests.length, 2);
                const selectionUrl: URL = new URL(requests[0].url);
                assert.strictEqual(selectionUrl.searchParams.get('p'), 'resources');
                assert.strictEqual(selectionUrl.searchParams.get('s'), 'download');
                assert.strictEqual(selectionUrl.searchParams.get('resource'), '123');
                assert.strictEqual(selectionUrl.searchParams.get('selectincludes'), '1');

                const fileUrl: URL = new URL(requests[1].url);
                assert.strictEqual(fileUrl.pathname, '/doDownload.php');
                assert.strictEqual(fileUrl.searchParams.get('resource'), '123');
                assert.strictEqual(requests[1].headers['Cookie'], 'PHPSESSID=abc123');
                assert.strictEqual(requests[1].headers['Referer'], requests[0].url);
                assert.ok(result.equals(archive));
            } finally {
                global.fetch = originalFetch;
            }
        });

        test('downloadResource throws when the download link is missing', async () => {
            const client: MTACommunityClient = new MTACommunityClient();
            const originalFetch: typeof fetch = global.fetch;
            global.fetch = (async () => new Response('<html><body>No link</body></html>', {status: 200, headers: {'content-type': 'text/html'}})) as typeof fetch;

            try {
                await assert.rejects(
                    () => client.downloadResource({id: 123, name: 'my-resource'}),
                    /download link could not be found/
                );
            } finally {
                global.fetch = originalFetch;
            }
        });

        test('downloadResource throws when the server returns HTML instead of an archive', async () => {
            const client: MTACommunityClient = new MTACommunityClient();
            const originalFetch: typeof fetch = global.fetch;
            global.fetch = (async (url: any) => {
                if (String(url).includes('s=download')) {
                    return new Response('<a href="doDownload.php?resource=123">Download</a>', {status: 200, headers: {'content-type': 'text/html'}});
                }
                return new Response('<html>error</html>', {status: 200, headers: {'content-type': 'text/html'}});
            }) as typeof fetch;

            try {
                await assert.rejects(
                    () => client.downloadResource({id: 123, name: 'my-resource'}),
                    /returned an HTML page/
                );
            } finally {
                global.fetch = originalFetch;
            }
        });

        test('downloadResource throws when the downloaded file is not a zip archive', async () => {
            const client: MTACommunityClient = new MTACommunityClient();
            const originalFetch: typeof fetch = global.fetch;
            global.fetch = (async (url: any) => {
                if (String(url).includes('s=download')) {
                    return new Response('<a href="doDownload.php?resource=123">Download</a>', {status: 200, headers: {'content-type': 'text/html'}});
                }
                return new Response(Buffer.from('not a zip'), {status: 200, headers: {'content-type': 'application/octet-stream'}});
            }) as typeof fetch;

            try {
                await assert.rejects(
                    () => client.downloadResource({id: 123, name: 'my-resource'}),
                    /not a valid zip archive/
                );
            } finally {
                global.fetch = originalFetch;
            }
        });

        test('downloadResource throws on non-ok responses', async () => {
            const client: MTACommunityClient = new MTACommunityClient();
            const originalFetch: typeof fetch = global.fetch;
            global.fetch = (async () => new Response('error', {status: 500})) as typeof fetch;

            try {
                await assert.rejects(
                    () => client.downloadResource({id: 123, name: 'my-resource'}),
                    /failed with status 500/
                );
            } finally {
                global.fetch = originalFetch;
            }
        });
    });

    suite('ResourceInstaller', () => {
        test('install extracts an archive with a single top-level folder', () => {
            const root: string = createTempDirectory();
            const destination: string = path.join(root, 'resources', 'my-resource');
            const archive: Buffer = createZip({
                'my-resource/meta.xml': '<meta />',
                'my-resource/server.lua': 'print("hi")'
            });

            const installedPath: string = ResourceInstaller.install(archive, destination);

            assert.strictEqual(installedPath, destination);
            assert.ok(fs.existsSync(path.join(destination, 'meta.xml')));
            assert.strictEqual(fs.readFileSync(path.join(destination, 'server.lua'), 'utf8'), 'print("hi")');
        });

        test('install extracts an archive with files at the root', () => {
            const root: string = createTempDirectory();
            const destination: string = path.join(root, 'resources', 'my-resource');
            const archive: Buffer = createZip({
                'meta.xml': '<meta />',
                'client.lua': 'print("client")'
            });

            ResourceInstaller.install(archive, destination);

            assert.ok(fs.existsSync(path.join(destination, 'meta.xml')));
            assert.ok(fs.existsSync(path.join(destination, 'client.lua')));
        });

        test('install overwrites an existing destination', () => {
            const root: string = createTempDirectory();
            const destination: string = path.join(root, 'resources', 'my-resource');
            writeFile(path.join(destination, 'old.txt'), 'old');
            const archive: Buffer = createZip({'meta.xml': '<meta />'});

            ResourceInstaller.install(archive, destination);

            assert.strictEqual(fs.existsSync(path.join(destination, 'old.txt')), false);
            assert.ok(fs.existsSync(path.join(destination, 'meta.xml')));
        });

        test('install rejects archives without a meta.xml', () => {
            const root: string = createTempDirectory();
            const destination: string = path.join(root, 'resources', 'my-resource');
            const archive: Buffer = createZip({'readme.txt': 'no meta'});

            assert.throws(() => ResourceInstaller.install(archive, destination), /does not contain a meta.xml/);
            assert.strictEqual(fs.existsSync(destination), false);
        });

        test('install rejects empty archives', () => {
            const root: string = createTempDirectory();
            const destination: string = path.join(root, 'resources', 'my-resource');
            const archive: Buffer = new AdmZip().toBuffer();

            assert.throws(() => ResourceInstaller.install(archive, destination), /archive is empty/);
        });

        test('install rejects archives with unsafe paths', () => {
            const root: string = createTempDirectory();
            const destination: string = path.join(root, 'resources', 'my-resource');
            const zip: AdmZip = new AdmZip();
            zip.addFile('meta.xml', Buffer.from('<meta />'));
            zip.addFile('safe.txt', Buffer.from('safe'));
            const entry: AdmZip.IZipEntry = zip.getEntries()[1];
            entry.entryName = '../escape.txt';
            const archive: Buffer = zip.toBuffer();

            assert.throws(() => ResourceInstaller.install(archive, destination), /unsafe path/);
            assert.strictEqual(fs.existsSync(path.join(root, 'resources', 'escape.txt')), false);
        });

        test('remove deletes the resource folder', () => {
            const root: string = createTempDirectory();
            const resourcePath: string = createResourceFolder(root, 'my-resource', '<meta />');
            const resource: LocalResource = {
                name: 'my-resource',
                path: resourcePath,
                metaPath: path.join(resourcePath, 'meta.xml'),
                info: {name: 'my-resource'}
            };

            ResourceInstaller.remove(resource);

            assert.strictEqual(fs.existsSync(resourcePath), false);
        });

        test('remove ignores missing folders', () => {
            const root: string = createTempDirectory();
            const resource: LocalResource = {
                name: 'missing',
                path: path.join(root, 'missing'),
                metaPath: path.join(root, 'missing', 'meta.xml'),
                info: {name: 'missing'}
            };

            assert.doesNotThrow(() => ResourceInstaller.remove(resource));
        });
    });

    suite('MetaXmlEditor', () => {
        test('addInclude inserts an include tag after the meta opening tag', () => {
            const content: string = '<meta>\n    <info name="test" />\n</meta>\n';

            const updated: string | undefined = MetaXmlEditor.addInclude(content, 'other-resource');

            assert.strictEqual(updated, '<meta>\n    <include resource="other-resource" />\n    <info name="test" />\n</meta>\n');
        });

        test('addInclude preserves CRLF line endings', () => {
            const content: string = '<meta>\r\n\t<info name="test" />\r\n</meta>\r\n';

            const updated: string | undefined = MetaXmlEditor.addInclude(content, 'other-resource');

            assert.strictEqual(updated, '<meta>\r\n\t<include resource="other-resource" />\r\n\t<info name="test" />\r\n</meta>\r\n');
        });

        test('addInclude returns undefined when there is no meta block', () => {
            assert.strictEqual(MetaXmlEditor.addInclude('<info name="test" />', 'other-resource'), undefined);
        });

        test('isResourceIncluded detects existing includes', () => {
            const content: string = '<meta>\n    <include resource="other-resource" />\n</meta>\n';

            assert.strictEqual(MetaXmlEditor.isResourceIncluded(content, 'other-resource'), true);
            assert.strictEqual(MetaXmlEditor.isResourceIncluded(content, 'missing-resource'), false);
        });

        test('buildIncludeTag escapes XML attribute characters', () => {
            assert.strictEqual(MetaXmlEditor.buildIncludeTag('a&b"c<d>'), '<include resource="a&amp;b&quot;c&lt;d&gt;" />');
        });

        test('isMetaXmlFile checks the file name', () => {
            assert.strictEqual(MetaXmlEditor.isMetaXmlFile('/path/to/meta.xml'), true);
            assert.strictEqual(MetaXmlEditor.isMetaXmlFile('/path/to/other.xml'), false);
        });
    });
});
