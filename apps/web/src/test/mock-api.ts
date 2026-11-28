import { vi } from 'vitest';

export interface MockRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
  headers: Headers;
}

type Reply =
  { status?: number; body?: unknown } | ((req: MockRequest) => { status?: number; body?: unknown });

/**
 * Replaces global fetch with a tiny router keyed by "METHOD /path".
 * Unmatched requests fail loudly so a test never silently hits nothing.
 */
export function mockApi(routes: Record<string, Reply>) {
  const calls: MockRequest[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, 'http://localhost');
    const method = (init?.method ?? 'GET').toUpperCase();
    const req: MockRequest = {
      method,
      path: url.pathname,
      query: url.searchParams,
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
      headers: new Headers(init?.headers),
    };
    calls.push(req);
    const route = routes[`${method} ${url.pathname}`];
    if (!route) throw new Error(`Unmocked request: ${method} ${url.pathname}`);
    await Promise.resolve();
    const { status = 200, body } = typeof route === 'function' ? route(req) : route;
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock, routes };
}

export const errorBody = (code: string, message: string, details?: unknown) => ({
  error: { code, message, ...(details === undefined ? {} : { details }), requestId: 'test' },
});

export const authUser = {
  id: '01936f6e-7b1a-7c00-8000-00000000000a',
  email: 'ava@devflow.dev',
  name: 'Ava Chen',
  avatarUrl: null,
  createdAt: '2026-01-01T00:00:00.000Z',
};

export const sessionBody = (token = 'access-1') => ({
  user: authUser,
  accessToken: token,
  expiresIn: 900,
});

export function workspace(
  overrides: Partial<{ id: string; name: string; slug: string; role: string }> = {},
) {
  return {
    id: '01936f6e-7b1a-7c00-8000-0000000000w1',
    name: 'Acme Product',
    slug: 'acme',
    role: 'OWNER',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}
