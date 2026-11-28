/** Machine-readable error codes. Clients branch on `code`, never on `message`. */
export const ERROR_CODES = [
  'BAD_REQUEST',
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
  'SERVICE_UNAVAILABLE',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** One field-level problem in a VALIDATION_ERROR response. */
export interface ValidationIssue {
  /** Dotted location, e.g. "body.title" or "query.limit". */
  path: string;
  message: string;
}

/** Shape of every error response returned by the API. */
export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    details?: unknown;
    /** Correlates the response with server logs; quote it in bug reports. */
    requestId?: string;
  };
}

/** Cursor-paginated list response. */
export interface Paginated<T> {
  items: T[];
  /** Pass as `?cursor=` to fetch the next page; null on the last page. */
  nextCursor: string | null;
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  database: 'ok' | 'unavailable';
  uptimeSeconds: number;
}
