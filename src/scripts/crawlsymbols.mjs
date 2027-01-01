import { spawn } from 'child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { BASE_URL_WIKI, MODEL_FLAGS, RATE_LIMIT_MS, USER_AGENT, sleep, toArticleName } from './wikiutils.mjs';

const DEFAULT_MODEL_PATH = process.env.LLAMA_MODEL ?? 'unsloth/gemma-4-E2B-it-GGUF:UD-IQ2_M';
const DEFAULT_SEED_PAGES = [
    'Server_Scripting_Functions',
    'Client_Scripting_Functions',
    'Server_Scripting_Events',
    'Client_Scripting_Events',
    'Shared_Scripting_Functions'
];

/**
 * Links on the listing pages that are not MTA symbols (navigation pages, modules, OOP classes).
 */
const NON_SYMBOL_PAGES = new Set([
    'Adding Pages to Categories and Templates',
    'Beta Features',
    'Client Scripting Events',
    'Client Scripting Functions',
    'Modules',
    'Requested Functions and Events',
    'Server Scripting Events',
    'Server Scripting Functions',
    'Shared Scripting Functions',
    'Useful Functions',
    'Matrix',
    'Vector/Vector2',
    'Vector/Vector3',
    'Vector/Vector4'
]);

const ALLOWED_CATEGORIES = new Set([
    'category:client functions',
    'category:server functions',
    'category:client events',
    'category:server events'
]);

const SYMBOL_TEMPLATE_PATTERN = /^Template:(Client|Server|Server client|Shared|HTTP) (function|event)$/i;
const TITLES_PER_QUERY = 50;

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = join(__dirname, '..', '..');
const SYMBOLS_DIR = join(PROJECT_ROOT, 'src/symbols');
const GENERATE_SYMBOLS_PATH = join(__dirname, 'generatesymbols.mjs');
const GENERATED_PATH = join(SYMBOLS_DIR, 'generated.json');
const CRAWL_LIST_PATH = join(SYMBOLS_DIR, 'crawl-list.txt');
const CRAWL_UNFINISHED_PATH = join(SYMBOLS_DIR, 'unfinished.json');

/** Current generator child process, used to stop it cleanly on Ctrl+C. */
let activeChild = null;
/** Set when a termination signal was received. */
let stopRequested = false;

/**
 * Builds a MediaWiki API URL on the MTA Wiki.
 * @param {Object<string, string>} params Query parameters.
 * @returns {string} API URL.
 */
const buildApiUrl = (params) => {
    const url = new URL('/api.php', BASE_URL_WIKI);
    const search = new URLSearchParams({ format: 'json', formatversion: '2' });
    for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null) {
            search.set(key, value);
        }
    }
    url.search = search.toString();
    return url.toString();
};

/**
 * Fetches JSON from the MTA Wiki API, retrying when the wiki rate limits us.
 * @param {string} url API URL.
 * @returns {Promise<Object>} Parsed response.
 */
const fetchJson = async (url) => {
    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
        if (response.ok) {
            return response.json();
        }
        if (attempt === maxAttempts) {
            throw new Error(`Failed to fetch ${url}: HTTP ${response.status}`);
        }
        const retryAfter = Number(response.headers.get('retry-after'));
        const backoff = retryAfter > 0 ? retryAfter * 1000 : RATE_LIMIT_MS * 10;
        console.warn(`[CRAWL] HTTP ${response.status} for ${url}, retrying in ${backoff}ms.`);
        await sleep(backoff);
    }
};

/**
 * Formats a duration in milliseconds as a short human-readable string.
 * @param {number} ms Milliseconds.
 * @returns {string} Duration, e.g. "1h 2m 3s".
 */
const formatDuration = (ms) => {
    const totalSeconds = Math.max(0, Math.round(ms / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    if (hours > 0) {
        return `${hours}h ${minutes}m ${seconds}s`;
    }
    if (minutes > 0) {
        return `${minutes}m ${seconds}s`;
    }
    return `${seconds}s`;
};

/**
 * Fetches the titles linked from a wiki page through the MediaWiki API.
 * @param {string} page Wiki page URL or article name.
 * @returns {Promise<Object[]>} Linked titles with their namespace.
 */
const fetchLinks = async (page) => {
    const title = toArticleName(page);
    const data = await fetchJson(buildApiUrl({
        action: 'parse',
        page: title,
        prop: 'links',
        redirects: '1'
    }));
    await sleep(RATE_LIMIT_MS);
    if (data.error) {
        throw new Error(`Could not read links from ${title}: ${data.error.info}`);
    }
    return data.parse.links;
};

/**
 * Queries a list of titles through the API in batches, resolving redirects.
 * @param {string[]} titles Article titles.
 * @param {string} prop Page properties to request.
 * @param {string} label Label used for batch progress output.
 * @returns {Promise<{pages: Map<string, Object>, resolved: Map<string, string>}>} Pages by title.
 */
const queryTitles = async (titles, prop, label) => {
    const pages = new Map();
    const resolved = new Map();
    const batchCount = Math.ceil(titles.length / TITLES_PER_QUERY);

    for (let batchIndex = 0; batchIndex < batchCount; batchIndex++) {
        const index = batchIndex * TITLES_PER_QUERY;
        const batch = titles.slice(index, index + TITLES_PER_QUERY);
        console.log(`[CRAWL] ${label}: batch ${batchIndex + 1}/${batchCount} (${index + batch.length}/${titles.length} titles)`);
        const data = await fetchJson(buildApiUrl({
            action: 'query',
            titles: batch.join('|'),
            prop,
            cllimit: prop.includes('categories') ? 'max' : undefined,
            tllimit: prop.includes('templates') ? 'max' : undefined,
            redirects: '1'
        }));
        await sleep(RATE_LIMIT_MS);
        if (!data.query) {
            continue;
        }

        const normalized = new Map((data.query.normalized ?? []).map((item) => [item.from, item.to]));
        const redirects = new Map((data.query.redirects ?? []).map((item) => [item.from, item.to]));
        for (const page of data.query.pages ?? []) {
            pages.set(page.title, page);
        }
        for (const title of batch) {
            const fromNormalized = normalized.get(title) ?? title;
            resolved.set(title, redirects.get(fromNormalized) ?? fromNormalized);
        }
    }
    return { pages, resolved };
};

/**
 * Collects every symbol article linked from the seed pages.
 * @param {string[]} seeds Seed page names or URLs.
 * @returns {Promise<string[]>} Article names to crawl.
 */
const collectArticles = async (seeds) => {
    const candidates = new Map();

    for (let seedIndex = 0; seedIndex < seeds.length; seedIndex++) {
        const seed = seeds[seedIndex];
        const seedName = toArticleName(seed);
        console.log(`[CRAWL] Reading links from seed ${seedIndex + 1}/${seeds.length}: ${seedName}`);
        const links = await fetchLinks(seed);
        let added = 0;
        for (const link of links) {
            if (link.ns !== 0 || !/^[A-Z][A-Za-z0-9]+$/.test(link.title) || NON_SYMBOL_PAGES.has(link.title)) {
                continue;
            }
            if (!candidates.has(link.title)) {
                candidates.set(link.title, toArticleName(seed));
                added++;
            }
        }
        console.log(`[CRAWL] ${seedName}: ${added} new candidate links (${candidates.size} total).`);
    }

    const titles = [...candidates.keys()];
    console.log(`[CRAWL] Classifying ${titles.length} candidate links by category...`);
    const categoryData = await queryTitles(titles, 'categories', 'Categories');
    const accepted = [];
    const rejected = [];

    for (const title of titles) {
        const resolved = categoryData.resolved.get(title) ?? title;
        const page = categoryData.pages.get(resolved);
        const categories = (page?.categories ?? []).map((category) => category.title.toLowerCase());
        if (page && !page.missing && categories.some((category) => ALLOWED_CATEGORIES.has(category))) {
            accepted.push(resolved);
        } else {
            rejected.push(resolved);
        }
    }

    // Some symbol pages are missing from the wiki categories but use a symbol template.
    if (rejected.length) {
        console.log(`[CRAWL] Checking templates for ${rejected.length} uncategorized page(s)...`);
        const templateData = await queryTitles(rejected, 'templates', 'Templates');
        for (const title of rejected) {
            const page = templateData.pages.get(title);
            const templates = (page?.templates ?? []).map((template) => template.title);
            if (!page?.missing && templates.some((template) => SYMBOL_TEMPLATE_PATTERN.test(template))) {
                accepted.push(title);
            }
        }
    }

    const articles = [...new Set(accepted)];
    console.log(`[CRAWL] Found ${articles.length} symbol articles from ${candidates.size} candidate links.`);
    return articles;
};

/**
 * Loads generated.json, returning an empty object when the file does not exist.
 * @returns {Object} Generated symbols.
 */
const loadGenerated = () => {
    if (!existsSync(GENERATED_PATH)) {
        return {};
    }
    try {
        return JSON.parse(readFileSync(GENERATED_PATH, 'utf8'));
    } catch (error) {
        throw new Error(`Could not parse ${GENERATED_PATH}: ${error.message}`);
    }
};

/**
 * Loads unfinished.json, returning an empty object when missing or unreadable.
 * @returns {Object} Partially generated symbols.
 */
const loadUnfinished = () => {
    if (!existsSync(CRAWL_UNFINISHED_PATH)) {
        return {};
    }
    try {
        return JSON.parse(readFileSync(CRAWL_UNFINISHED_PATH, 'utf8'));
    } catch (error) {
        console.warn(`[CRAWL] Ignoring unreadable ${CRAWL_UNFINISHED_PATH}: ${error.message}`);
        return {};
    }
};

/**
 * Copies symbols present in unfinished.json but missing from generated.json.
 * @param {Object} generated Generated symbols, mutated in place.
 * @param {Object} unfinished Partial symbols.
 * @param {boolean} persist Whether to write recovered symbols to generated.json.
 * @returns {number} Number of recovered symbols.
 */
const mergeUnfinished = (generated, unfinished, persist) => {
    let recovered = 0;
    for (const [name, symbol] of Object.entries(unfinished)) {
        if (!Object.prototype.hasOwnProperty.call(generated, name)) {
            generated[name] = symbol;
            recovered++;
        }
    }
    if (recovered > 0) {
        console.log(`[CRAWL] Recovered ${recovered} symbol(s) from unfinished.json.`);
        if (persist) {
            writeFileSync(GENERATED_PATH, JSON.stringify(generated), 'utf8');
        }
    }
    return recovered;
};

/**
 * Writes a resume snapshot combining generated.json and unfinished.json.
 */
const saveUnfinishedSnapshot = () => {
    let generated = {};
    try {
        generated = loadGenerated();
    } catch (error) {
        console.warn(`[CRAWL] Could not read ${GENERATED_PATH}: ${error.message}`);
    }
    const snapshot = { ...generated, ...loadUnfinished() };
    if (Object.keys(snapshot).length) {
        writeFileSync(CRAWL_UNFINISHED_PATH, JSON.stringify(snapshot), 'utf8');
        console.log(`[CRAWL] Saved resume snapshot to ${CRAWL_UNFINISHED_PATH}.`);
    }
};

/**
 * Removes unfinished.json once a crawl finishes normally.
 */
const removeUnfinished = () => {
    if (existsSync(CRAWL_UNFINISHED_PATH)) {
        rmSync(CRAWL_UNFINISHED_PATH, { force: true });
        console.log(`[CRAWL] Cleared ${CRAWL_UNFINISHED_PATH}.`);
    }
};

/**
 * Reads the article list saved by a previous discovery pass.
 * @returns {string[]} Article names.
 */
const loadCrawlList = () => {
    if (!existsSync(CRAWL_LIST_PATH)) {
        return [];
    }
    return readFileSync(CRAWL_LIST_PATH, 'utf8')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
};

/**
 * Runs generatesymbols.mjs for a single article and waits for it to finish.
 * @param {string} modelPath Model to pass to llama-cli.
 * @param {string} article Article name.
 * @returns {Promise<boolean>} True when the generator succeeded.
 */
const runGenerator = (modelPath, article) => new Promise((resolve) => {
    const child = spawn(process.execPath, [GENERATE_SYMBOLS_PATH, article, '-hf', modelPath], { stdio: 'inherit' });
    activeChild = child;
    const finish = (ok) => {
        if (activeChild === child) {
            activeChild = null;
        }
        resolve(ok);
    };
    child.on('error', (error) => {
        console.error(`[CRAWL] Failed to start generator for ${article}: ${error.message}`);
        finish(false);
    });
    child.on('close', (code) => finish(code === 0));
});

/**
 * Writes the article list for inspection.
 * @param {string[]} articles Article names.
 */
const writeList = (articles) => {
    writeFileSync(CRAWL_LIST_PATH, `${articles.join('\n')}\n`, 'utf8');
    console.log(`[CRAWL] Wrote ${articles.length} article names to ${CRAWL_LIST_PATH}`);
};

/**
 * Parses CLI arguments.
 * @param {string[]} argv Arguments.
 * @returns {{modelPath: string, seeds: string[], fresh: boolean, dryRun: boolean, resume: boolean}} Parsed arguments.
 */
const parseCliArgs = (argv) => {
    let modelPath = DEFAULT_MODEL_PATH;
    const seeds = [];
    let fresh = false;
    let dryRun = false;
    let resume = false;

    for (let index = 0; index < argv.length; index++) {
        const arg = argv[index];
        if (MODEL_FLAGS.includes(arg)) {
            modelPath = argv[++index];
            if (!modelPath) {
                throw new Error(`Missing value for ${arg}.`);
            }
        } else if (arg === '--fresh') {
            fresh = true;
        } else if (arg === '--dry-run') {
            dryRun = true;
        } else if (arg === '--resume') {
            resume = true;
        } else if (arg === '--help' || arg === '-h') {
            seeds.push('--help');
        } else if (arg.startsWith('-')) {
            throw new Error(`Unknown option: ${arg}`);
        } else {
            seeds.push(arg);
        }
    }

    return { modelPath, seeds: seeds.length ? seeds : DEFAULT_SEED_PAGES, fresh, dryRun, resume };
};

/**
 * Prints usage information.
 */
const printUsage = () => {
    console.log('Usage: node src/scripts/crawlsymbols.mjs [seed-page-or-url ...] [-hf <user>/<model>[:quant]] [--fresh] [--dry-run] [--resume]');
    console.log(`Default seed pages: ${DEFAULT_SEED_PAGES.join(', ')}`);
    console.log('Crawls every symbol linked from the seed pages, skipping symbols already in generated.json.');
    console.log('  --fresh    crawl every linked article again, even when its symbol already exists');
    console.log('  --dry-run  print the article list without calling the generator');
    console.log('  --resume   reuse src/symbols/crawl-list.txt and recover unfinished.json instead of re-scanning the wiki');
    console.log(`Model can also be set with the LLAMA_MODEL environment variable (default: ${DEFAULT_MODEL_PATH}).`);
    console.log('The discovered articles are also written to src/symbols/crawl-list.txt.');
    console.log('On interruption, partial results are saved to src/symbols/unfinished.json and recovered on the next run.');
};

/**
 * Handles termination signals by forwarding SIGINT to the generator and saving a resume snapshot.
 * @param {string} signal Signal name.
 */
const handleShutdown = (signal) => {
    if (stopRequested) {
        console.log(`\n[CRAWL] Second ${signal} received, forcing exit.`);
        saveUnfinishedSnapshot();
        if (activeChild) {
            activeChild.kill('SIGKILL');
        }
        process.exit(130);
    }
    stopRequested = true;
    console.log(`\n[CRAWL] ${signal} received, stopping after the current article...`);
    if (activeChild) {
        activeChild.kill('SIGINT');
    }
};

/**
 * Main entrypoint.
 */
const main = async () => {
    const { modelPath, seeds, fresh, dryRun, resume } = parseCliArgs(process.argv.slice(2));
    if (seeds.includes('--help')) {
        printUsage();
        return;
    }

    process.on('SIGINT', () => handleShutdown('SIGINT'));
    process.on('SIGTERM', () => handleShutdown('SIGTERM'));

    const generated = loadGenerated();
    const recovered = mergeUnfinished(generated, loadUnfinished(), !dryRun);
    if (recovered > 0 && fresh) {
        console.log('[CRAWL] --fresh is set: recovered symbols will be regenerated too.');
    }
    const existing = new Set(Object.keys(generated).map((name) => name.toLowerCase()));

    let articles;
    if (resume) {
        articles = loadCrawlList();
        if (!articles.length) {
            console.warn(`[CRAWL] No saved list at ${CRAWL_LIST_PATH}, scanning the seed pages instead.`);
            articles = await collectArticles(seeds);
            writeList(articles);
        } else {
            console.log(`[CRAWL] Resuming with ${articles.length} article(s) from ${CRAWL_LIST_PATH}.`);
        }
    } else {
        articles = await collectArticles(seeds);
        writeList(articles);
    }

    const pending = fresh ? articles : articles.filter((article) => !existing.has(article.toLowerCase()));

    if (dryRun) {
        console.log(`[CRAWL] Dry run: ${pending.length} article(s) would be generated (${articles.length} discovered, ${existing.size} symbols already generated, ${recovered} recovered).`);
        console.log(`[CRAWL] Dry run finished. No symbols were generated.`);
        return;
    }

    if (!pending.length) {
        console.log('[CRAWL] Nothing to generate: every discovered symbol is already in generated.json.');
        removeUnfinished();
        return;
    }

    console.log(`[CRAWL] ${pending.length} article(s) to generate (${articles.length} discovered, ${existing.size} symbols already generated, ${recovered} recovered).`);

    const startTime = Date.now();
    const total = pending.length;
    let processed = 0;
    let succeeded = 0;
    let failed = 0;
    let skipped = 0;

    for (const article of pending) {
        if (stopRequested) {
            skipped = total - processed;
            break;
        }
        processed++;
        const percent = ((processed / total) * 100).toFixed(1);
        console.log(`[CRAWL] [${processed}/${total}] (${percent}%) Generating ${article}...`);

        const articleStart = Date.now();
        const ok = await runGenerator(modelPath, article);
        const articleMs = Date.now() - articleStart;
        if (stopRequested) {
            skipped = total - processed;
            break;
        }
        if (ok) {
            succeeded++;
        } else {
            failed++;
            console.error(`[CRAWL] Failed to generate ${article}, continuing with the next one.`);
        }

        const elapsed = Date.now() - startTime;
        const eta = formatDuration((elapsed / processed) * (total - processed));
        console.log(`[CRAWL] Progress ${processed}/${total} (${percent}%) | ok: ${succeeded} | failed: ${failed} | last: ${ok ? 'OK' : 'FAILED'} in ${formatDuration(articleMs)} | elapsed: ${formatDuration(elapsed)} | ETA: ${eta}`);
        if (processed < total && !stopRequested) {
            await sleep(RATE_LIMIT_MS);
        }
    }

    if (stopRequested) {
        saveUnfinishedSnapshot();
        console.log(`[CRAWL] Stopped early after ${processed}/${total} article(s). ${skipped} article(s) left; run with --resume to continue.`);
        return;
    }

    removeUnfinished();
    console.log(`[CRAWL] Done in ${formatDuration(Date.now() - startTime)}. ${processed} article(s) processed: ${succeeded} generated, ${failed} failed.`);
};

main().catch((error) => {
    console.error(`[CRAWL] Error: ${error.message}`);
    process.exitCode = 1;
});