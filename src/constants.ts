/** Configuration keyword for the vscode extension settings. */
export const CONFIG_KEYWORD: string = 'lua-mtavscode';
/** Configuration setting for the MTA:SA server installation directory. */
export const CONFIG_MTA_SERVER_PATH: string = `${CONFIG_KEYWORD}.mtaServerPath`;
/** Configuration setting for the folders excluded when scanning for meta.xml files. */
export const CONFIG_IGNORED_FOLDERS: string = `${CONFIG_KEYWORD}.ignoredFolders`;
/** Configuration setting that enables reading .gitignore files when scanning for meta.xml files. */
export const CONFIG_USE_GITIGNORE: string = `${CONFIG_KEYWORD}.useGitignore`;

/** Relative path segments from the MTA:SA server directory to the resources folder. */
export const MTA_RESOURCES_PATH_SEGMENTS: Array<string> = ['mods', 'deathmatch', 'resources'];
/** Base URL of the MTA Community website. */
export const MTA_COMMUNITY_BASE_URL: string = 'https://community.multitheftauto.com';
/** Number of resources returned per page by the MTA Community listing. */
export const MTA_COMMUNITY_RESOURCE_PAGE_SIZE: number = 20;
/** Identifier used by the MTA Community download page to select a resource version. */
export const MTA_COMMUNITY_SELECT_INCLUDES: string = '1';
/** MTA Community resource category values used in listing queries. */
export const MTA_COMMUNITY_CATEGORY_ALL: string = '';
export const MTA_COMMUNITY_CATEGORY_GAMEMODE: string = '1';
export const MTA_COMMUNITY_CATEGORY_MAP: string = '2';
export const MTA_COMMUNITY_CATEGORY_SCRIPT: string = '3';
export const MTA_COMMUNITY_CATEGORY_MISC: string = '4';
/** Maximum size of an extracted resource archive (200 MiB). */
export const MAX_RESOURCE_ARCHIVE_SIZE_BYTES: number = 200 * 1024 * 1024;
/** Local file header signature of a zip archive ("PK\x03\x04"). */
export const ZIP_LOCAL_FILE_HEADER_SIGNATURE: Array<number> = [0x50, 0x4b, 0x03, 0x04];
/** Maximum characters shown for a local resource description in the tree view. */
export const RESOURCE_DESCRIPTION_MAX_LENGTH: number = 60;
/** Maximum characters shown for a community resource long name in the tree view. */
export const RESOURCE_LONG_NAME_MAX_LENGTH: number = 40;
/** Suffix appended when a display string is truncated. */
export const TEXT_ELLIPSIS: string = '...';
/** Radix used when parsing decimal numbers from strings. */
export const DECIMAL_RADIX: number = 10;
/** Length of the leading "~/" or "~\\" home-directory prefix. */
export const TILDE_PREFIX_LENGTH: number = 2;
/** Index of the long name cell in MTA Community resource list rows. */
export const LIST_CELL_LONG_NAME_INDEX: number = 1;
/** Index of the description cell in MTA Community resource list rows. */
export const LIST_CELL_DESCRIPTION_INDEX: number = 2;
/** Index of the name=value pair in a Set-Cookie header value. */
export const COOKIE_PAIR_INDEX: number = 0;

/** View identifier for the resources activity bar view. */
export const VIEW_RESOURCES: string = `${CONFIG_KEYWORD}.resources`;
/** Command for setting the MTA:SA server path. */
export const COMMAND_SET_SERVER_PATH: string = `${CONFIG_KEYWORD}.set-server-path`;
/** Command for refreshing the resources view. */
export const COMMAND_REFRESH_RESOURCES: string = `${CONFIG_KEYWORD}.refresh-resources`;
/** Command for searching resources on the MTA Community website. */
export const COMMAND_SEARCH_RESOURCES: string = `${CONFIG_KEYWORD}.search-resources`;
/** Command for downloading and installing a resource. */
export const COMMAND_DOWNLOAD_RESOURCE: string = `${CONFIG_KEYWORD}.download-resource`;
/** Command for loading the next page of community resources. */
export const COMMAND_LOAD_MORE_RESOURCES: string = `${CONFIG_KEYWORD}.load-more-resources`;
/** Command for opening a local resource meta.xml. */
export const COMMAND_OPEN_RESOURCE: string = `${CONFIG_KEYWORD}.open-resource`;
/** Command for adding an include tag for a resource to the active meta.xml. */
export const COMMAND_INCLUDE_RESOURCE: string = `${CONFIG_KEYWORD}.include-resource`;
/** Command for revealing a local resource in the OS file explorer. */
export const COMMAND_REVEAL_RESOURCE: string = `${CONFIG_KEYWORD}.reveal-resource`;
/** Command for deleting a local resource. */
export const COMMAND_DELETE_RESOURCE: string = `${CONFIG_KEYWORD}.delete-resource`;
/** Command for opening a community resource page in the browser. */
export const COMMAND_OPEN_COMMUNITY_RESOURCE: string = `${CONFIG_KEYWORD}.open-community-resource`;

/** Name of the MTA resource metadata file. */
export const META_XML_FILE_NAME: string = 'meta.xml';
/** XML tag used to include another resource from a meta.xml. */
export const META_XML_INCLUDE_TAG: string = 'include';
/** XML attribute that names the included resource. */
export const META_XML_INCLUDE_RESOURCE_ATTRIBUTE: string = 'resource';
/** XML tag that declares a script file in a meta.xml. */
export const META_XML_SCRIPT_TAG: string = 'script';
/** XML attribute that holds the script file path (or glob pattern) in a meta.xml. */
export const META_XML_SCRIPT_SRC_ATTRIBUTE: string = 'src';
/** XML attribute that holds the scriptside of a script in a meta.xml. */
export const META_XML_SCRIPT_TYPE_ATTRIBUTE: string = 'type';
/** Pattern matching the glob characters supported by meta.xml script src attributes. */
export const META_XML_GLOB_PATTERN: RegExp = /[*?]/;
/** Debounce delay before re-reading meta.xml files after a change. */
export const META_XML_REFRESH_DEBOUNCE_MS: number = 200;
/** Name of the git ignore file read when scanning for meta.xml files. */
export const GITIGNORE_FILE_NAME: string = '.gitignore';
/** Folders excluded from the meta.xml scan regardless of configuration. */
export const DEFAULT_IGNORED_FOLDERS: Array<string> = ['node_modules', '.git'];

/**
 * Template client lua file, for project scaffolding
 */
export const CLIENT_LUA_FILE = ``;

/**
 * Template server lua file, for project scaffolding
 */
export const SERVER_LUA_FILE = `addEventHandler("onPlayerJoin", root, function ()
	local playerName = getPlayerName(source)
	outputChatBox(string.format("%s joined the server!", playerName))
	spawnPlayer(source, 0, 0, 5, 0, math.random(0,288), 0, 0)
	fadeCamera(source, true)
	setCameraTarget(source, source)
end)

addEventHandler('onPlayerQuit', root, function ()
	local playerName = getPlayerName(source)
	outputChatBox(string.format("%s has left the server!", playerName))
end)
`;

/**
 * Template meta.xml file, for project scaffolding
 */
export const META_XML_FILE = `<meta>
	<info author="{author}" description="{description}" name="{name}" type="{resourceType}" />
	<script src="server.lua" type="server" />
	<script src="client.lua" type="client" />
	<script src="shared.lua" type="shared" />
</meta>
`;

// k2 digital
// clientes nacionales
