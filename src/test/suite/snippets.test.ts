import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';

import { SnippetDefinition } from '../../types/SnippetDefinition';

const PACKAGE_JSON_PATH: string = path.resolve(__dirname, '../../../package.json');
const SNIPPETS_DIRECTORY: string = path.resolve(__dirname, '../../snippets');

const loadSnippets = (fileName: string): Record<string, SnippetDefinition> => {
    return JSON.parse(fs.readFileSync(path.join(SNIPPETS_DIRECTORY, fileName), 'utf8'));
};

const getPrefixes = (snippet: SnippetDefinition): Array<string> => {
    return Array.isArray(snippet.prefix) ? snippet.prefix : [snippet.prefix];
};

const getBody = (snippet: SnippetDefinition): string => {
    return Array.isArray(snippet.body) ? snippet.body.join('\n') : snippet.body;
};

const hasNestedTabstops = (body: string): boolean => {
    const placeholderRegex: RegExp = /\$\{\d+:([^}]*)\}/g;
    let match: RegExpExecArray | null;
    while ((match = placeholderRegex.exec(body)) !== null) {
        if (match[1].includes('${')) {
            return true;
        }
    }
    return false;
};

suite('Snippets', () => {
    const packageJson: any = JSON.parse(fs.readFileSync(PACKAGE_JSON_PATH, 'utf8'));
    const contributedSnippets: Array<{language: string, path: string}> = packageJson.contributes.snippets;

    test('package.json contributes the lua and xml snippet files', () => {
        assert.ok(Array.isArray(contributedSnippets));
        const languages: Array<string> = contributedSnippets.map((entry) => entry.language);
        assert.ok(languages.includes('lua'));
        assert.ok(languages.includes('xml'));

        for (const entry of contributedSnippets) {
            const snippetPath: string = path.resolve(path.dirname(PACKAGE_JSON_PATH), entry.path);
            assert.ok(fs.existsSync(snippetPath), `snippet file ${entry.path} should exist`);
        }
    });

    test('every contributed snippet file is valid and well formed', () => {
        for (const entry of contributedSnippets) {
            const snippets: Record<string, SnippetDefinition> = loadSnippets(path.basename(entry.path));
            const names: Array<string> = Object.keys(snippets);
            assert.ok(names.length > 0, `${entry.path} should define snippets`);

            for (const name of names) {
                const snippet: SnippetDefinition = snippets[name];
                assert.ok(snippet.description, `${name} should have a description`);
                assert.ok(getPrefixes(snippet).length > 0, `${name} should have at least one prefix`);
                assert.ok(getPrefixes(snippet).every((prefix) => typeof prefix === 'string' && prefix.length > 0), `${name} should have non-empty prefixes`);
                assert.ok(getBody(snippet).length > 0, `${name} should have a body`);
            }
        }
    });

    test('snippet prefixes are unique within each file', () => {
        for (const entry of contributedSnippets) {
            const snippets: Record<string, SnippetDefinition> = loadSnippets(path.basename(entry.path));
            const seen: Set<string> = new Set<string>();
            for (const [name, snippet] of Object.entries(snippets)) {
                for (const prefix of getPrefixes(snippet)) {
                    assert.ok(!seen.has(prefix), `duplicate prefix "${prefix}" in ${entry.path} (${name})`);
                    seen.add(prefix);
                }
            }
        }
    });

    test('lua snippets contain the expected snippets and valid tabstops', () => {
        const snippets: Record<string, SnippetDefinition> = loadSnippets('lua.json');
        const prefixes: Array<string> = Object.values(snippets).flatMap(getPrefixes);

        assert.ok(prefixes.includes('command handler'));
        assert.ok(prefixes.includes('custom event'));
        assert.ok(prefixes.includes('create function'));
        assert.ok(prefixes.includes('ipairs loop'));
        assert.ok(prefixes.includes('pairs loop'));

        for (const [name, snippet] of Object.entries(snippets)) {
            const body: string = getBody(snippet);
            assert.ok(/\$\d+|\$\{\d+/.test(body), `${name} should contain a tabstop`);
            assert.ok(!hasNestedTabstops(body), `${name} should not nest tabstops`);
        }
    });

    test('xml snippets contain the expected snippets and valid tabstops', () => {
        const snippets: Record<string, SnippetDefinition> = loadSnippets('xml.json');
        const prefixes: Array<string> = Object.values(snippets).flatMap(getPrefixes);

        assert.ok(prefixes.includes('meta'));
        assert.ok(prefixes.includes('info'));
        assert.ok(prefixes.includes('script'));
        assert.ok(prefixes.includes('include'));
        assert.ok(prefixes.includes('min_mta_version'));

        for (const [name, snippet] of Object.entries(snippets)) {
            const body: string = getBody(snippet);
            assert.ok(/\$\d+|\$\{\d+/.test(body), `${name} should contain a tabstop`);
            assert.ok(!hasNestedTabstops(body), `${name} should not nest tabstops`);
        }
    });

    test('xml snippets produce well-formed tags', () => {
        const snippets: Record<string, SnippetDefinition> = loadSnippets('xml.json');

        for (const [name, snippet] of Object.entries(snippets)) {
            const body: string = getBody(snippet);
            const openingTags: Array<string> = body.match(/<[A-Za-z_][\w.-]*/g) ?? [];
            const closingTags: Array<string> = body.match(/<\/[A-Za-z_][\w.-]*>/g) ?? [];
            assert.ok(openingTags.length > 0, `${name} should contain an XML tag`);
            for (const closing of closingTags) {
                const tagName: string = closing.replace(/<\/|>/g, '');
                assert.ok(openingTags.some((opening) => opening === `<${tagName}`), `${name} closes an unopened tag <${tagName}>`);
            }
        }
    });
});
