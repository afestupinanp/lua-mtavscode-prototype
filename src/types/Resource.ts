/**
 * Resolved paths for a local MTA:SA server installation.
 */
export interface MTAServerPaths {
    serverPath: string;
    resourcesPath: string;
}

/**
 * Metadata extracted from a resource meta.xml file.
 */
export interface LocalResourceInfo {
    name?: string;
    description?: string;
    author?: string;
    type?: string;
    version?: string;
}

/**
 * A resource found in the local MTA resources folder.
 */
export interface LocalResource {
    name: string;
    path: string;
    metaPath: string;
    info: LocalResourceInfo;
}

/**
 * A directory in the local resources hierarchy, including nested group directories.
 */
export interface LocalResourceGroup {
    name: string;
    path: string;
    groups: Array<LocalResourceGroup>;
    resources: Array<LocalResource>;
}

/**
 * A resource listed on the MTA Community website.
 */
export interface CommunityResource {
    id: number;
    name: string;
    longName?: string;
    description?: string;
    category?: string;
    version?: string;
    publishDate?: string;
    downloads?: number;
    rating?: number;
}

/**
 * Query parameters used to search the MTA Community resources listing.
 */
export interface CommunitySearchQuery {
    name?: string;
    description?: string;
    category?: string;
    page?: number;
}

/**
 * A page of results from the MTA Community resources listing.
 */
export interface CommunitySearchResult {
    items: Array<CommunityResource>;
    page: number;
    total: number;
    totalPages: number;
}

/**
 * A possible destination for an installed resource.
 */
export interface DownloadTargetOption {
    label: string;
    description?: string;
    path: string;
}