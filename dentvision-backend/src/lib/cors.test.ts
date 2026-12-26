import { describe, expect, it, vi } from 'vitest';

vi.mock('../config.js', () => ({
  env: {
    NODE_ENV: 'test',
    CORS_ORIGIN: 'https://dent-vision1.vercel.app',
    FRONTEND_URL: undefined,
    VERCEL_TEAM_SLUG: undefined,
  },
}));

import { CORS_HEADERS, isOriginAllowedByPolicy, resolveSseCorsHeaders } from './cors.js';

describe('isOriginAllowedByPolicy', () => {
  const production = {
    production: true,
    origins: ['https://dent-vision1.vercel.app'],
    vercelTeamSlug: 'team-dentvision',
  };

  it('allows an exact configured production origin', () => {
    expect(isOriginAllowedByPolicy('https://dent-vision1.vercel.app', production)).toBe(true);
  });

  it('rejects unrelated Vercel projects and lookalike origins', () => {
    expect(isOriginAllowedByPolicy('https://attacker.vercel.app', production)).toBe(false);
    expect(isOriginAllowedByPolicy('https://dent-vision1.vercel.app.attacker.example', production)).toBe(false);
  });

  it('allows only generated Vercel previews ending in the configured team slug', () => {
    expect(isOriginAllowedByPolicy('https://dentvision-git-security-team-dentvision.vercel.app', production)).toBe(true);
    expect(isOriginAllowedByPolicy('https://dentvision-git-security-other-team.vercel.app', production)).toBe(false);
  });

  it('rejects localhost, HTTP and missing origin in production', () => {
    expect(isOriginAllowedByPolicy('http://localhost:5173', production)).toBe(false);
    expect(isOriginAllowedByPolicy('https://localhost', production)).toBe(false);
    expect(isOriginAllowedByPolicy('http://dent-vision1.vercel.app', production)).toBe(false);
    expect(isOriginAllowedByPolicy(undefined, production)).toBe(false);
  });

  it('fails closed on missing preview team slug and wildcard origins', () => {
    expect(isOriginAllowedByPolicy('https://dentvision-git-main-team-dentvision.vercel.app', {
      ...production,
      vercelTeamSlug: undefined,
    })).toBe(false);
    expect(isOriginAllowedByPolicy('https://attacker.vercel.app', {
      ...production,
      origins: ['*'],
    })).toBe(false);
  });

  it('allows only explicit development localhost exceptions', () => {
    expect(isOriginAllowedByPolicy('http://localhost:5173', { production: false, origins: [] })).toBe(true);
    expect(isOriginAllowedByPolicy('http://localhost:3000', { production: false, origins: [] })).toBe(true);
    expect(isOriginAllowedByPolicy('http://127.0.0.1:3000', { production: false, origins: [] })).toBe(true);
    expect(isOriginAllowedByPolicy('http://localhost:9999', { production: false, origins: [] })).toBe(false);
    expect(isOriginAllowedByPolicy('http://127.0.0.1:9999', { production: false, origins: [] })).toBe(false);
    expect(isOriginAllowedByPolicy('https://attacker.vercel.app', { production: false, origins: [] })).toBe(false);
  });
});


describe('CORS idempotency request header', () => {
  it('allows browser clients to send retry-safe payout request keys', () => {
    expect(CORS_HEADERS).toContain('Idempotency-Key');
  });
});

describe('resolveSseCorsHeaders', () => {
  const allowOrigin = (origin: string | undefined) => origin === 'https://dentvision.example.kz';

  it('echoes only the exact trusted origin and includes the SSE request headers', () => {
    expect(resolveSseCorsHeaders('https://dentvision.example.kz', allowOrigin)).toEqual(expect.objectContaining({
      'Access-Control-Allow-Origin': 'https://dentvision.example.kz',
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': expect.stringContaining('Idempotency-Key'),
      Vary: 'Origin',
    }));
  });

  it('rejects an untrusted origin instead of falling back to a configured origin', () => {
    expect(resolveSseCorsHeaders('https://attacker.example', allowOrigin)).toBeNull();
  });

  it('does not synthesize an allow-origin header for non-browser requests', () => {
    expect(resolveSseCorsHeaders(undefined, allowOrigin)).toEqual({});
  });
});
