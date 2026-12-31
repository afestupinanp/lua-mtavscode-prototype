export const BASE_URL_WIKI = 'https://wiki.multitheftauto.com';
export const RATE_LIMIT_MS = 200;
export const USER_AGENT = 'lua-mtavscode-symbol-crawler/0.1';
export const MODEL_FLAGS = ['--hf-repo', '-hf', '--model', '-m'];

/**
 * Converts a wiki URL or article name into a full MTA Wiki URL.
 * @param {string} target Wiki URL or article name.
 * @returns {string} Full wiki URL.
 */
/**
 * Extracts the article name from a wiki URL or article name.
 * @param {string} target Wiki URL or article name.
 * @returns {string} Article name.
 */
export const toArticleName = (target) => {
    if (/^https?:\/\//i.test(target)) {
        try {
            return decodeURIComponent(new URL(target).pathname.replace(/^\/wiki\//, ''));
        } catch (_error) {
            return target;
        }
    }
    return target.replace(/^\/?wiki\//i, '');
};

/**
 * Converts a wiki URL or article name into a full MTA Wiki URL.
 * @param {string} target Wiki URL or article name.
 * @returns {string} Full wiki URL.
 */
export const toWikiUrl = (target) => {
    if (/^https?:\/\//i.test(target)) {
        return target;
    }
    return `${BASE_URL_WIKI}/wiki/${encodeURIComponent(toArticleName(target))}`;
};

/**
 * This method just sleeps.
 * @param {number} ms Milliseconds to sleep.
 * @returns {Promise<void>}
 */
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));