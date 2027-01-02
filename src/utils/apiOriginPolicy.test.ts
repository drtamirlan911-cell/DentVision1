import { describe, expect, it } from 'vitest';
import { resolveApiOrigin } from './apiOriginPolicy.js';

describe('API origin policy', () => {
  it('uses loopback only as the local development default', () => {
    expect(resolveApiOrigin(undefined, true)).toBe('http://localhost:3001');
  });

  it('fails closed when a deployed build has no explicit API origin', () => {
    expect(() => resolveApiOrigin(undefined, false)).toThrow(/VITE_API_URL is required/);
    expect(() => resolveApiOrigin('   ', false)).toThrow(/VITE_API_URL is required/);
  });

  it('normalizes an explicitly configured HTTPS origin', () => {
    expect(resolveApiOrigin('  https://staging-api.example.kz///  ', false))
      .toBe('https://staging-api.example.kz');
  });

  it('allows explicit loopback HTTP for isolated local and CI test backends', () => {
    expect(resolveApiOrigin('http://127.0.0.1:3001/', false)).toBe('http://127.0.0.1:3001');
    expect(resolveApiOrigin('http://localhost:3001', false)).toBe('http://localhost:3001');
  });

  it('rejects external HTTP origins, relative paths and non-HTTP schemes', () => {
    expect(() => resolveApiOrigin('http://api.example.kz', false)).toThrow(/HTTPS/);
    expect(() => resolveApiOrigin('/api', false)).toThrow(/absolute HTTP\(S\) URL/);
    expect(() => resolveApiOrigin('javascript:alert(1)', false)).toThrow(/absolute HTTP\(S\) URL/);
  });

  it('rejects credentials embedded in the configured URL', () => {
    expect(() => resolveApiOrigin('https://user:pass@api.example.kz', false)).toThrow(/credentials/);
  });
});
