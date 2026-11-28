import { beforeEach, describe, expect, it } from 'vitest';
import { errorBody, mockApi, sessionBody } from '../../test/mock-api';
import { api, ApiError } from './client';
import { sessionFromResponse, sessionStore } from './session';

beforeEach(() => {
  sessionStore.set(sessionFromResponse(sessionBody('old-token')));
});

describe('api()', () => {
  it('sends the access token and JSON body', async () => {
    const { calls } = mockApi({ 'POST /api/things': { status: 201, body: { ok: true } } });
    await expect(api('/api/things', { method: 'POST', body: { a: 1 } })).resolves.toEqual({
      ok: true,
    });
    expect(calls[0]?.headers.get('Authorization')).toBe('Bearer old-token');
    expect(calls[0]?.headers.get('Content-Type')).toBe('application/json');
    expect(calls[0]?.body).toEqual({ a: 1 });
  });

  it('serialises query parameters, joining lists and skipping empty values', async () => {
    const { calls } = mockApi({ 'GET /api/tasks': { body: { items: [] } } });
    await api('/api/tasks', {
      query: { status: ['TODO', 'DONE'], q: '', limit: 10, x: undefined },
    });
    expect(calls[0]?.query.toString()).toBe('status=TODO%2CDONE&limit=10');
  });

  it('refreshes once on 401 and retries with the new token', async () => {
    const { calls } = mockApi({
      'GET /api/me': (req) =>
        req.headers.get('Authorization') === 'Bearer new-token'
          ? { body: { me: true } }
          : { status: 401, body: errorBody('UNAUTHORIZED', 'Expired') },
      'POST /api/auth/refresh': { body: sessionBody('new-token') },
    });
    await expect(api('/api/me')).resolves.toEqual({ me: true });
    expect(calls.map((c) => c.path)).toEqual(['/api/me', '/api/auth/refresh', '/api/me']);
    expect(sessionStore.get()?.accessToken).toBe('new-token');
  });

  it('shares one refresh between concurrent 401s', async () => {
    const { calls } = mockApi({
      'GET /api/a': (req) =>
        req.headers.get('Authorization') === 'Bearer new-token'
          ? { body: 'a' }
          : { status: 401, body: errorBody('UNAUTHORIZED', 'Expired') },
      'GET /api/b': (req) =>
        req.headers.get('Authorization') === 'Bearer new-token'
          ? { body: 'b' }
          : { status: 401, body: errorBody('UNAUTHORIZED', 'Expired') },
      'POST /api/auth/refresh': { body: sessionBody('new-token') },
    });
    await expect(Promise.all([api('/api/a'), api('/api/b')])).resolves.toEqual(['a', 'b']);
    expect(calls.filter((c) => c.path === '/api/auth/refresh')).toHaveLength(1);
  });

  it('signs out when the refresh is refused (after one retry for a tab race)', async () => {
    const { calls } = mockApi({
      'GET /api/me': { status: 401, body: errorBody('UNAUTHORIZED', 'Expired') },
      'POST /api/auth/refresh': { status: 401, body: errorBody('UNAUTHORIZED', 'Gone') },
    });
    await expect(api('/api/me')).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
    expect(sessionStore.get()).toBeNull();
    expect(calls.filter((c) => c.path === '/api/auth/refresh')).toHaveLength(2);
  });

  it('turns the error envelope into an ApiError with field errors', async () => {
    mockApi({
      'POST /api/things': {
        status: 400,
        body: errorBody('VALIDATION_ERROR', 'Invalid', [
          { path: 'body.email', message: 'Enter a valid email address.' },
          { path: 'body.email', message: 'second message is ignored' },
          { path: 'query.limit', message: 'Too big' },
        ]),
      },
    });
    const error = await api('/api/things', { method: 'POST', body: {} }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).fieldErrors()).toEqual({
      email: 'Enter a valid email address.',
      'query.limit': 'Too big',
    });
  });

  it('reports a network failure and a non-JSON gateway error clearly', async () => {
    mockApi({ 'GET /api/down': { status: 502, body: undefined } });
    await expect(api('/api/down')).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });

    const { fetchMock } = mockApi({});
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(api('/api/anything')).rejects.toMatchObject({ code: 'NETWORK_ERROR', status: 0 });
  });

  it('does not send the token or refresh for unauthenticated calls', async () => {
    const { calls } = mockApi({
      'POST /api/auth/login': {
        status: 401,
        body: errorBody('UNAUTHORIZED', 'Invalid email or password.'),
      },
    });
    await expect(
      api('/api/auth/login', { method: 'POST', body: {}, auth: false }),
    ).rejects.toMatchObject({ message: 'Invalid email or password.' });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.headers.get('Authorization')).toBeNull();
  });
});
