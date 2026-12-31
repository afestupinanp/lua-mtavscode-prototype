import { HTMLElement, parse } from 'node-html-parser';
import {
    COOKIE_PAIR_INDEX,
    DECIMAL_RADIX,
    LIST_CELL_DESCRIPTION_INDEX,
    LIST_CELL_LONG_NAME_INDEX,
    MTA_COMMUNITY_BASE_URL,
    MTA_COMMUNITY_RESOURCE_PAGE_SIZE,
    MTA_COMMUNITY_SELECT_INCLUDES,
    ZIP_LOCAL_FILE_HEADER_SIGNATURE
} from '../constants';
import { CommunityResource, CommunitySearchQuery, CommunitySearchResult } from '../types/Resource';
import Utils from '../Utils';

/**
 * Client for browsing and downloading resources from the MTA Community website.
 */
export class MTACommunityClient {
    /**
     * Searches and lists resources on the MTA Community website.
     * @param query The search parameters.
     */
    public async searchResources(query: CommunitySearchQuery): Promise<CommunitySearchResult> {
        const params: URLSearchParams = new URLSearchParams();
        params.set('p', 'resources');
        params.set('s', 'list');
        if (query.name) {
            params.set('name', query.name);
        }
        if (query.description) {
            params.set('descr', query.description);
        }
        if (query.category) {
            params.set('category', query.category);
        }
        if (query.page && query.page > 1) {
            params.set('page', String(query.page));
        }

        const html: string = await this.fetchText(Utils.buildUrl(MTA_COMMUNITY_BASE_URL, '/index.php', params));
        return this.parseSearchResult(html, query.page ?? 1);
    }

    /**
     * Parses the search results table from the MTA Community HTML page.
     * @param html The raw HTML response.
     * @param requestedPage The requested page number.
     */
    public parseSearchResult(html: string, requestedPage: number): CommunitySearchResult {
        const root: HTMLElement = parse(html);
        const pageText: string = root.querySelector('main')?.text || root.text;
        const totalMatch: RegExpMatchArray | null = pageText.match(/Showing results\s+\d+\s*-\s*\d+\s+of\s+(\d+)/i);
        const items: Array<CommunityResource> = [];
        const seenIds: Set<number> = new Set<number>();
        const rows: Array<HTMLElement> = root.querySelectorAll('tr.row1, tr.row2');

        for (const row of rows) {
            const resource: CommunityResource | undefined = this.parseResultRow(row);
            if (resource && !seenIds.has(resource.id)) {
                seenIds.add(resource.id);
                items.push(resource);
            }
        }

        const total: number = totalMatch ? parseInt(totalMatch[1], DECIMAL_RADIX) : items.length;
        const totalPages: number = totalMatch && total > 0 ? Math.ceil(total / MTA_COMMUNITY_RESOURCE_PAGE_SIZE) : 0;
        return {
            items: items,
            page: requestedPage,
            total: total,
            totalPages: totalPages
        };
    }

    /**
     * Parses a single row of the search results table.
     * @param row The table row element.
     */
    public parseResultRow(row: HTMLElement): CommunityResource | undefined {
        const link: HTMLElement | null = row.querySelector('a[href*="p=resources"][href*="s=details"][href*="id="]');
        if (!link) {
            return undefined;
        }

        const href: string = link.getAttribute('href') ?? '';
        const idMatch: RegExpMatchArray | null = href.match(/[?&]id=(\d+)/i);
        if (!idMatch) {
            return undefined;
        }

        const id: number = parseInt(idMatch[1], DECIMAL_RADIX);
        const name: string = Utils.htmlToText(link.innerHTML).trim();
        const cells: Array<HTMLElement> = row.querySelectorAll('td');
        const longName: string = cells[LIST_CELL_LONG_NAME_INDEX] ? cells[LIST_CELL_LONG_NAME_INDEX].text.trim() : '';
        const description: string = cells[LIST_CELL_DESCRIPTION_INDEX] ? cells[LIST_CELL_DESCRIPTION_INDEX].text.trim() : '';
        const category: string = cells.length > 0 ? cells[cells.length - 1].text.trim() : '';

        return {
            id: id,
            name: name,
            longName: longName || undefined,
            description: description || undefined,
            category: category || undefined
        };
    }

    /**
     * Fetches the details page of a resource and extracts its extra metadata.
     * @param resource The resource to enrich.
     */
    public async getResourceDetails(resource: CommunityResource): Promise<CommunityResource> {
        const params: URLSearchParams = new URLSearchParams();
        params.set('p', 'resources');
        params.set('s', 'details');
        params.set('id', String(resource.id));
        const html: string = await this.fetchText(Utils.buildUrl(MTA_COMMUNITY_BASE_URL, '/index.php', params));
        const root: HTMLElement = parse(html);
        const jsonLdNode: HTMLElement | null = root.querySelector('script[type="application/ld+json"]');
        const jsonLd: string | undefined = jsonLdNode ? jsonLdNode.text.trim() : undefined;
        let details: any = {};

        if (jsonLd) {
            try {
                const parsed: any = JSON.parse(jsonLd);
                const graph: Array<any> = Array.isArray(parsed['@graph']) ? parsed['@graph'] : [parsed];
                details = graph.find((node: any) => node && node['@type'] === 'SoftwareApplication') || parsed;
            } catch {
                details = {};
            }
        }

        const infoRows: Array<HTMLElement> = root.querySelectorAll('#resinfo tr');
        const categoryText: string = this.findInfoValue(infoRows, 'Category:');
        const downloadsText: string = this.findInfoValue(infoRows, 'Downloads:');
        const versionNode: HTMLElement | null = root.querySelector('td.history_newest');
        const versionText: string = versionNode ? versionNode.text.trim() : '';

        resource.longName = resource.longName || (details.name ? String(details.name) : '');
        resource.description = resource.description || (details.description ? String(details.description) : '');
        resource.category = resource.category || (categoryText || details.applicationCategory);
        resource.version = details.softwareVersion ? String(details.softwareVersion) : versionText;
        resource.publishDate = details.dateModified || details.datePublished || '';
        resource.downloads = details.interactionStatistic && details.interactionStatistic.userInteractionCount
            ? parseInt(String(details.interactionStatistic.userInteractionCount), DECIMAL_RADIX)
            : (downloadsText ? parseInt(downloadsText, DECIMAL_RADIX) : undefined);
        resource.rating = details.aggregateRating && details.aggregateRating.ratingValue
            ? parseFloat(String(details.aggregateRating.ratingValue))
            : undefined;

        return resource;
    }

    /**
     * Downloads the latest version archive of a resource from the MTA Community website.
     * @param resource The resource to download.
     * @returns The archive contents.
     */
    public async downloadResource(resource: CommunityResource): Promise<Buffer> {
        const selectionParams: URLSearchParams = new URLSearchParams();
        selectionParams.set('p', 'resources');
        selectionParams.set('s', 'download');
        selectionParams.set('resource', String(resource.id));
        selectionParams.set('selectincludes', MTA_COMMUNITY_SELECT_INCLUDES);
        const selectionUrl: string = Utils.buildUrl(MTA_COMMUNITY_BASE_URL, '/index.php', selectionParams);
        const selectionResponse: Response = await this.fetchResponse(selectionUrl);
        const cookieHeader: string = this.buildCookieHeader(selectionResponse.headers);
        const html: string = await selectionResponse.text();
        const root: HTMLElement = parse(html);
        const downloadLink: HTMLElement | null = root.querySelector('a[href*="doDownload.php"]');
        if (!downloadLink) {
            throw new Error('The resource download link could not be found on the MTA Community website.');
        }

        const fileUrl: string = Utils.buildUrl(MTA_COMMUNITY_BASE_URL, downloadLink.getAttribute('href') ?? '');
        const fileResponse: Response = await this.fetchResponse(fileUrl, cookieHeader, selectionUrl);
        const contentType: string = fileResponse.headers.get('content-type') || '';
        if (contentType.includes('text/html')) {
            throw new Error('The MTA Community website returned an HTML page instead of a resource archive.');
        }

        const buffer: Buffer = Buffer.from(await fileResponse.arrayBuffer());
        if (!this.hasZipSignature(buffer)) {
            throw new Error('The downloaded file is not a valid zip archive.');
        }

        return buffer;
    }

    /**
     * Fetches a URL and returns the response.
     * @param url The URL to fetch.
     * @param cookie Optional cookie header.
     * @param referer Optional referer header.
     */
    private async fetchResponse(url: string, cookie?: string, referer?: string): Promise<Response> {
        const headers: Record<string, string> = {
            'User-Agent': 'lua-mtavscode',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
        };
        if (cookie) {
            headers['Cookie'] = cookie;
        }
        if (referer) {
            headers['Referer'] = referer;
        }

        const response: Response = await fetch(url, {headers: headers});
        if (!response.ok) {
            throw new Error(`Request to ${url} failed with status ${response.status}.`);
        }

        return response;
    }

    /**
     * Fetches a URL and returns its body as text.
     * @param url The URL to fetch.
     */
    private async fetchText(url: string): Promise<string> {
        const response: Response = await this.fetchResponse(url);
        return response.text();
    }

    /**
     * Builds a cookie header from a response's set-cookie headers.
     * @param headers The response headers.
     */
    private buildCookieHeader(headers: Headers): string {
        const withGetSetCookie: any = headers as any;
        if (typeof withGetSetCookie.getSetCookie === 'function') {
            const values: Array<string> = withGetSetCookie.getSetCookie();
            return values
                .filter((value: string) => !!value)
                .map((value: string) => this.extractCookiePair(value))
                .join('; ');
        }

        const single: string | null = headers.get('set-cookie');
        return single ? this.extractCookiePair(single) : '';
    }

    /**
     * Extracts the name=value pair from a single Set-Cookie header value.
     * @param headerValue The raw Set-Cookie header value.
     */
    private extractCookiePair(headerValue: string): string {
        return headerValue.split(';')[COOKIE_PAIR_INDEX] ?? '';
    }

    /**
     * Finds the value of a label in the resource info table.
     * @param rows The rows of the info table.
     * @param label The label text to look for.
     */
    private findInfoValue(rows: Array<HTMLElement>, label: string): string {
        const row: HTMLElement | undefined = rows.find((item: HTMLElement) => {
            const header: HTMLElement | null = item.querySelector('th');
            return header ? header.text.trim() === label : false;
        });
        const value: HTMLElement | null | undefined = row ? row.querySelector('td') : undefined;
        return value ? value.text.trim() : '';
    }

    /**
     * Checks whether a buffer starts with a zip local file header signature.
     * @param buffer The downloaded archive contents.
     */
    private hasZipSignature(buffer: Buffer): boolean {
        if (buffer.length < ZIP_LOCAL_FILE_HEADER_SIGNATURE.length) {
            return false;
        }
        return ZIP_LOCAL_FILE_HEADER_SIGNATURE.every((byte: number, index: number) => buffer[index] === byte);
    }
}