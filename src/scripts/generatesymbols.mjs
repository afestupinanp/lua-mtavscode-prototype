import { spawn } from 'child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'fs';
import { readFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { randomBytes } from 'crypto';
import { BASE_URL_WIKI, MODEL_FLAGS, RATE_LIMIT_MS, sleep, toWikiUrl } from './wikiutils.mjs';

const MODEL_PATH = process.env.LLAMA_MODEL ?? 'unsloth/gemma-4-E4B-it-GGUF:UD-IQ2_M';
const LLAMA_CLI_PATH = process.env.LLAMA_CLI ?? 'llama-cli';
const MAX_ARTICLE_CHARS = 20000;

const SYMBOL_TYPES = ['method', 'event'];
const SCRIPT_SIDES = ['client', 'server', 'shared'];

/** JSON schema passed to llama-cli to constrain the generated symbol. */
const SYMBOL_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    properties: {
        name: {
            type: 'string',
            description: 'Exact Lua symbol name in lower camelCase, e.g. outputChatBox or onPlayerJoin.'
        },
        type: {
            type: 'string',
            enum: SYMBOL_TYPES
        },
        available: {
            type: 'string',
            enum: SCRIPT_SIDES
        },
        deprecated: {
            type: 'boolean'
        },
        description: {
            type: 'string',
            description: 'Concise Markdown description of the symbol without examples or syntax.'
        },
        parameters: {
            type: 'array',
            items: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    name: {
                        type: 'string'
                    },
                    type: {
                        type: 'string'
                    },
                    value: {
                        type: 'string'
                    }
                },
                required: ['name', 'type']
            }
        },
        returnType: {
            type: 'string'
        },
        sourceElement: {
            type: 'string'
        },
        cancellable: {
            type: 'boolean'
        }
    },
    required: ['name', 'type', 'available', 'deprecated', 'description', 'parameters']
};

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = join(__dirname, '..', '..');
const SYMBOLS_DIR = join(PROJECT_ROOT, 'src/symbols');
const RAW_OUTPUT_LOG_PATH = join(SYMBOLS_DIR, 'llm-output.log');

/** Results that will be saved into src/symbols/generated.json. */
let results = {};

/**
 * Downloads the raw wikitext of a wiki article.
 * @param {string} url Full wiki URL.
 * @returns {Promise<string>} Raw wikitext.
 */
const fetchArticle = async (url) => {
    const rawUrl = new URL(url);
    rawUrl.searchParams.set('action', 'raw');
    const response = await fetch(rawUrl, { redirect: 'follow' });
    if (!response.ok) {
        throw new Error(`Failed to fetch ${rawUrl}: HTTP ${response.status}`);
    }
    const text = await response.text();
    if (!text.trim()) {
        throw new Error(`Article is empty: ${rawUrl}`);
    }
    return text;
};

/**
 * Removes verbose sections that are not useful for symbol extraction.
 * @param {string} wikitext Raw wikitext.
 * @returns {string} Reduced wikitext.
 */
const reduceArticleText = (wikitext) => {
    const lines = wikitext.split('\n');
    const output = [];
    let skipping = false;

    for (const line of lines) {
        const heading = line.match(/^(={2,})\s*(.*?)\s*\1\s*$/);
        if (heading && heading[1].length === 2) {
            const title = heading[2].trim().toLowerCase();
            skipping = title === 'see also' || title.startsWith('example');
        }
        if (!skipping) {
            output.push(line);
        }
    }

    let cleaned = output.join('\n').trim();
    if (cleaned.length > MAX_ARTICLE_CHARS) {
        cleaned = `${cleaned.slice(0, MAX_ARTICLE_CHARS)}\n\n[Article truncated]`;
    }
    return cleaned;
};

/**
 * Builds the prompt sent to llama-cli.
 * @param {string} url Article URL.
 * @param {string} articleText Raw wikitext.
 * @returns {string} Prompt.
 */
const buildPrompt = (url, articleText) => `Extract a single Multi Theft Auto: San Andreas (MTA:SA) Lua symbol from the MTA Wiki article below.

Article URL: ${url}

Raw wikitext:
<article>
${articleText}
</article>

Return only a single JSON object matching the provided JSON schema.
Rules:
- "name": the exact Lua symbol name in lower camelCase (e.g. "outputChatBox", events start with "on", e.g. "onPlayerJoin"). Use the name from the syntax/event definition, not the wiki page title.
- "type": "method" for functions, "event" for events.
- "available": "client", "server" or "shared", derived from templates/categories such as {{Client function}}, {{Server function}}, {{Server client function}}, {{Client event}} or {{Server event}}.
- "deprecated": true only when the article marks the symbol as deprecated (e.g. {{deprecated|...}} or a deprecation note), otherwise false.
- "description": concise Markdown description of what the symbol does, taken from the article introduction. Keep important notes as Markdown bullet points. Do not include examples, syntax signatures, argument descriptions or "See Also". Convert wiki links to Markdown links using ${BASE_URL_WIKI}/wiki/<page> when useful.
- "parameters": every argument from the syntax signature, in order, including optional arguments. Each item needs "name" and "type"; include "value" (as a string) only when a default value exists (e.g. "false", "0", "nil", "root"). Use [] when there are no parameters.
- "returnType": methods only; the return type from the syntax signature (e.g. "bool", "string", "table"). Omit for events.
- "sourceElement": events only; the source element from the Source section (e.g. "root", "resourceRoot", "player"). Omit for methods.
- "cancellable": events only; true unless the article says the event is not cancellable. Omit for methods.
- Shared functions may have separate server-side and client-side syntax blocks; use the server-side syntax (which normally has all parameters) for "parameters" and "returnType".
- Do not include "oop" or any other fields.`;

/**
 * Runs llama-cli with the prompt and schema, returning its raw output.
 * @param {string} modelPath Path to the GGUF model.
 * @param {string} prompt Prompt text.
 * @returns {Promise<string>} Raw model output.
 */
const runLlama = async (modelPath, prompt) => {
    const outputPath = join(tmpdir(), `mta-symbol-${randomBytes(8).toString('hex')}.json`);
    const args = [
        '-hf', modelPath,
        '-p', prompt,
        '--json-schema', JSON.stringify(SYMBOL_SCHEMA),
        '-o', outputPath,
        '--no-display-prompt',
        '--simple-io',
        '-st',
        '--temp', '0'
    ];

    try {
        const { stdout, stderr, code } = await spawnAndCapture(LLAMA_CLI_PATH, args);
        if (code !== 0) {
            throw new Error(`llama-cli exited with code ${code}${stderr.trim() ? `: ${stderr.trim()}` : ''}`);
        }
        let output = '';
        if (existsSync(outputPath)) {
            output = await readFile(outputPath, 'utf8');
        }
        return output.trim() || stdout;
    } finally {
        await rm(outputPath, { force: true }).catch(() => {});
    }
};

/**
 * Appends the raw model output to the local debug log.
 * @param {string} url Article URL.
 * @param {string} rawOutput Raw model output.
 */
const appendRawOutputLog = (url, rawOutput) => {
    const timestamp = new Date().toISOString();
    const entry = `=== ${timestamp} | ${url} ===\n${rawOutput.trimEnd()}\n\n`;
    try {
        appendFileSync(RAW_OUTPUT_LOG_PATH, entry, { encoding: 'utf8' });
    } catch (error) {
        console.error(`[GENERAL] Could not write raw output log: ${error.message}`);
    }
};

/**
 * Spawns a process and captures its output.
 * @param {string} command Command to run.
 * @param {string[]} args Command arguments.
 * @returns {Promise<{stdout: string, stderr: string, code: number}>}
 */
const spawnAndCapture = (command, args) => new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (data) => { stdout += data; });
    child.stderr.on('data', (data) => { stderr += data; });
    child.on('error', (error) => reject(new Error(`Failed to start ${command}: ${error.message}`)));
    child.on('close', (code) => resolve({ stdout, stderr, code: code ?? 1 }));
});

/**
 * Parses the JSON returned by llama-cli.
 * @param {string} raw Raw model output.
 * @returns {Object} Parsed object.
 */
const parseJsonOutput = (raw) => {
    const cleaned = raw
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .replace(/\[Start thinking\][\s\S]*?\[End thinking\]/gi, '')
        .trim();

    const candidates = [
        ...Array.from(cleaned.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi), (match) => match[1].trim()).reverse(),
        cleaned
    ];

    for (const candidate of candidates) {
        try {
            return JSON.parse(candidate);
        } catch (_error) {
            // Try to find the last JSON object within this candidate.
        }
        const end = candidate.lastIndexOf('}');
        if (end === -1) {
            continue;
        }
        let start = candidate.lastIndexOf('{', end);
        while (start !== -1) {
            try {
                return JSON.parse(candidate.slice(start, end + 1));
            } catch (_error) {
                start = candidate.lastIndexOf('{', start - 1);
            }
        }
    }
    throw new Error(`Model output is not valid JSON: ${cleaned.slice(0, 200)}`);
};

/**
 * Gets a fallback symbol name from the wiki URL or article name.
 * @param {string} target Wiki URL or article name.
 * @returns {string} Symbol name.
 */
const getFallbackName = (target) => {
    try {
        const url = new URL(toWikiUrl(target));
        const pageName = decodeURIComponent(url.pathname.replace(/^\/wiki\//, ''));
        return pageName ? pageName.charAt(0).toLowerCase() + pageName.slice(1) : '';
    } catch (_error) {
        return target;
    }
};

/**
 * Validates and normalizes the model result to the README symbol schema.
 * @param {Object} raw Parsed model output.
 * @param {string} target Wiki URL or article name.
 * @returns {{name: string, symbol: Object}} Normalized symbol.
 */
const normalizeSymbol = (raw, target) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new Error('Model did not return a JSON object.');
    }

    const fallbackName = getFallbackName(target);
    const name = String(raw.name ?? '').trim() || fallbackName;
    if (!name) {
        throw new Error('Model output is missing a symbol name.');
    }
    if (!SYMBOL_TYPES.includes(raw.type)) {
        throw new Error(`Invalid symbol type: ${raw.type}`);
    }
    if (!SCRIPT_SIDES.includes(raw.available)) {
        throw new Error(`Invalid scriptside availability: ${raw.available}`);
    }

    const parameters = Array.isArray(raw.parameters) ? raw.parameters
        .filter((parameter) => parameter && typeof parameter === 'object' && parameter.name && parameter.type)
        .map((parameter) => {
            const normalized = {
                name: String(parameter.name).trim(),
                type: String(parameter.type).trim()
            };
            if (parameter.value !== undefined && parameter.value !== null && String(parameter.value).trim() !== '') {
                normalized.value = String(parameter.value).trim();
            }
            return normalized;
        }) : [];

    const symbol = {
        description: String(raw.description ?? '').trim()
    };

    if (raw.type === 'method') {
        const returnType = String(raw.returnType ?? '').trim();
        if (returnType) {
            symbol.returnType = returnType;
        }
    }

    symbol.parameters = parameters;
    symbol.type = raw.type;
    symbol.available = raw.available;
    symbol.deprecated = Boolean(raw.deprecated);

    if (raw.type === 'event') {
        const sourceElement = String(raw.sourceElement ?? '').trim();
        if (sourceElement) {
            symbol.sourceElement = sourceElement;
        }
        symbol.cancellable = typeof raw.cancellable === 'boolean' ? raw.cancellable : true;
    }

    return { name, symbol };
};

/**
 * Loads already generated symbols.
 * @returns {Object} Existing symbols.
 */
const loadResults = () => {
    const pathNameJson = join(SYMBOLS_DIR, 'generated.json');
    if (!existsSync(pathNameJson)) {
        return {};
    }
    try {
        return JSON.parse(readFileSync(pathNameJson, 'utf8'));
    } catch (error) {
        throw new Error(`Could not parse ${pathNameJson}: ${error.message}`);
    }
};

/**
 * Writes results to disk.
 * @param {string} name Output filename without extension.
 */
const writeResults = (name = 'generated') => {
    const pathNameJson = join(SYMBOLS_DIR, `${name}.json`);
    writeFileSync(pathNameJson, JSON.stringify(results), { encoding: 'utf8' });
    console.log(`[GENERAL] Wrote ${pathNameJson}`);
};

/**
 * Parses CLI arguments.
 * @param {string[]} argv Arguments.
 * @returns {{modelPath: string, targets: string[]}} Parsed arguments.
 */
const parseCliArgs = (argv) => {
    const envModel = process.env.LLAMA_MODEL ?? MODEL_PATH;
    let modelPath = envModel;
    const targets = [];

    for (let index = 0; index < argv.length; index++) {
        const arg = argv[index];
        if (MODEL_FLAGS.includes(arg)) {
            modelPath = argv[++index];
            if (!modelPath) {
                throw new Error(`Missing value for ${arg}.`);
            }
        } else if (arg === '--help' || arg === '-h') {
            targets.push('--help');
        } else if (arg.startsWith('-')) {
            throw new Error(`Unknown option: ${arg}`);
        } else {
            targets.push(arg);
        }
    }
    return { modelPath, targets };
};

/**
 * Prints usage information.
 */
const printUsage = () => {
    console.log('Usage: node src/scripts/generatesymbols.mjs <wiki-url-or-article> [more articles...] [-hf <user>/<model>[:quant]]');
    console.log('Example: pnpm run generate -- outputChatBox');
    console.log(`Model can also be set with the LLAMA_MODEL environment variable (default: ${MODEL_PATH}).`);
    console.log('Raw LLM output is appended to src/symbols/llm-output.log.');
};

/**
 * Main entrypoint.
 */
const main = async () => {
    const { modelPath, targets } = parseCliArgs(process.argv.slice(2));
    if (!targets.length || targets.includes('--help')) {
        printUsage();
        process.exit(targets.includes('--help') ? 0 : 1);
    }

    results = loadResults();
    const startTime = Date.now();

    for (let index = 0; index < targets.length; index++) {
        const target = targets[index];
        const url = toWikiUrl(target);
        console.log(`[GENERAL] Processing ${url}`);

        const article = await fetchArticle(url);
        const articleText = reduceArticleText(article);
        console.log(`[GENERAL] Fetched ${article.length} chars (${articleText.length} after cleanup).`);

        console.log(`[GENERAL] Running ${LLAMA_CLI_PATH} with model ${modelPath}...`);
        const rawOutput = await runLlama(modelPath, buildPrompt(url, articleText));
        appendRawOutputLog(url, rawOutput);
        const parsed = parseJsonOutput(rawOutput);
        const { name, symbol } = normalizeSymbol(parsed, target);

        results[name] = symbol;
        writeResults('generated');
        console.log(`[GENERAL] Added "${name}" (${symbol.type}, ${symbol.available}).`);

        if (index < targets.length - 1) {
            await sleep(RATE_LIMIT_MS);
        }
    }

    const seconds = (Date.now() - startTime) / 1000;
    console.log(`[GENERAL] Done. Process took ${seconds.toFixed(2)} seconds.`);
};

process.on('SIGINT', () => {
    console.log('\n[GENERAL] Interrupt signal received.');
    if (Object.keys(results).length) {
        writeResults('unfinished');
    }
    process.exit(1);
});

main().catch((error) => {
    console.error(`[GENERAL] Error: ${error.message}`);
    process.exitCode = 1;
});
