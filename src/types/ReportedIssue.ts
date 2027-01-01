/**
 * An issue reported to the user, optionally deduplicated per key.
 */
export interface ReportedIssue {
    /** Message shown to the user. */
    message: string;
    /** Whether the issue is an error instead of a warning. */
    isError: boolean;
}
