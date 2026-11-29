import type { ApiErrorBody, ErrorCode, ValidationIssue } from '@devflow/shared';
import { refreshSession, sessionStore } from './session';

export type ClientErrorCode = ErrorCode | 'NETWORK_ERROR';

/** Every failed API call rejects with this. Branch on `code`, show `message`. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ClientErrorCode,
    message: string,
    readonly details?: ValidationIssue[],
    readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** Field errors keyed by body field (`body.email` → `email`). */
  fieldErrors(): Record<string, string> {
    const fields: Record<string, string> = {};
    for (const issue of this.details ?? []) {
      const field = issue.path.replace(/^body\./, '');
      fields[field] ??= issue.message;
    }
    return fields;
  }
}

export const isApiError = (error: unknown): error is ApiError => error instanceof ApiError;

/** A message that is always safe to show the user. */
export function errorMessage(error: unknown): string {
  return isApiError(error) ? error.message : 'Something went wrong. Please try again.';
}

type QueryValue = string | number | boolean | undefined | null | readonly string[];

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  query?: Record<string, QueryValue>;
  signal?: AbortSignal;
  /** Send the access token and refresh it on 401 (default true). */
  auth?: boolean;
  /** A multipart body (file upload); sent as-is instead of JSON. */
  form?: FormData;
}

function buildUrl(path: string, query?: Record<string, QueryValue>): string {
  if (!query) return path;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      if (value.length > 0) params.set(key, value.join(','));
    } else {
      params.set(key, String(value));
    }
  }
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

async function toApiError(res: Response): Promise<ApiError> {
  try {
    const { error } = (await res.json()) as ApiErrorBody;
    return new ApiError(
      res.status,
      error.code,
      error.message,
      Array.isArray(error.details) ? (error.details as ValidationIssue[]) : undefined,
      error.requestId,
    );
  } catch {
    // Not our envelope: a proxy error page, a gateway timeout…
    return new ApiError(
      res.status,
      res.status >= 500 ? 'SERVICE_UNAVAILABLE' : 'BAD_REQUEST',
      res.status >= 500
        ? 'The server is not responding. Please try again in a moment.'
        : 'The request failed.',
    );
  }
}

async function send(url: string, options: RequestOptions, token: string | undefined) {
  const headers: Record<string, string> = {};
  // For FormData the browser sets the multipart Content-Type with its boundary.
  if (options.body !== undefined && !options.form) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    return await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      body: options.form ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
      credentials: 'same-origin',
      signal: options.signal,
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach DevFlow. Check your connection.');
  }
}

/**
 * Calls the API. Authenticated calls carry the in-memory access token; a 401
 * triggers one silent refresh and a retry before giving up.
 */
async function request(path: string, options: RequestOptions): Promise<Response> {
  const url = buildUrl(path, options.query);
  const auth = options.auth ?? true;

  let res = await send(url, options, auth ? sessionStore.get()?.accessToken : undefined);
  if (res.status === 401 && auth) {
    const refreshed = await refreshSession();
    if (refreshed) res = await send(url, options, refreshed.accessToken);
  }
  if (!res.ok) throw await toApiError(res);
  return res;
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const res = await request(path, options);
  if (res.status === 204 || res.status === 202) return undefined as T;
  return (await res.json()) as T;
}

/**
 * Downloads a file that needs the bearer token (attachments). Returns the
 * bytes plus the server's file name from Content-Disposition.
 */
export async function apiBlob(path: string, signal?: AbortSignal) {
  const res = await request(path, { signal });
  const disposition = res.headers.get('Content-Disposition') ?? '';
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  const plain = /filename="([^"]*)"/i.exec(disposition)?.[1];
  return {
    blob: await res.blob(),
    fileName: encoded ? decodeURIComponent(encoded) : (plain ?? 'download'),
  };
}
