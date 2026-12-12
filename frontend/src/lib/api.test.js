import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, query } from './api.js';

const reply = (status, body, headers = {}) => Promise.resolve(
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers }),
);

afterEach(() => vi.unstubAllGlobals());

describe('api', () => {
  it('calls /api/v1 and returns the JSON body', async () => {
    const fetch = vi.fn(() => reply(200, { ok: true }));
    vi.stubGlobal('fetch', fetch);
    await expect(api('/me')).resolves.toEqual({ ok: true });
    expect(fetch.mock.calls[0][0]).toBe('/api/v1/me');
  });

  it('turns the backend error shape into an ApiError', async () => {
    vi.stubGlobal('fetch', vi.fn(() => reply(400, { error: { code: 'VALIDATION', message: 'อีเมลไม่ถูกต้อง', fields: { email: 'x' } } })));
    const error = await api('/auth/login', { method: 'POST', body: {} }).catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 400, code: 'VALIDATION', fields: { email: 'x' } });
  });

  it('reads Retry-After on 429', async () => {
    vi.stubGlobal('fetch', vi.fn(() => reply(429, { error: { code: 'RATE_LIMITED' } }, { 'Retry-After': '30' })));
    const error = await api('/auth/login').catch((e) => e);
    expect(error.retryAfter).toBe(30);
  });

  it('reports NETWORK when the backend is down', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))));
    await expect(api('/me')).rejects.toMatchObject({ status: 0, code: 'NETWORK' });
  });
});

describe('query', () => {
  it('drops empty values', () => {
    expect(query({ page: 1, q: '', result: null, sort: 'new' })).toBe('?page=1&sort=new');
    expect(query({})).toBe('');
  });
});
