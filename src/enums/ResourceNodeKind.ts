/**
 * This enum defines the different kinds of nodes shown in the resources tree view.
 */
enum ResourceNodeKind {
    SET_SERVER_PATH = 'setServerPath',
    LOCAL_ROOT = 'localRoot',
    LOCAL_GROUP = 'localGroup',
    LOCAL_RESOURCE = 'localResource',
    LOCAL_FILE = 'localFile',
    LOCAL_MESSAGE = 'localMessage',
    COMMUNITY_ROOT = 'communityRoot',
    COMMUNITY_SEARCH = 'communitySearch',
    COMMUNITY_RESOURCE = 'communityResource',
    COMMUNITY_MORE = 'communityMore',
    COMMUNITY_MESSAGE = 'communityMessage'
}

export default ResourceNodeKind;