import { describe, expect, it } from 'vitest';
import { resolveSidebarCollapsedPreference } from './sidebarLayout';

describe('responsive sidebar default', () => {
  it('uses the compact rail on tablets and expanded rail on desktop', () => {
    expect(resolveSidebarCollapsedPreference(null, 768)).toBe(true);
    expect(resolveSidebarCollapsedPreference(null, 820)).toBe(true);
    expect(resolveSidebarCollapsedPreference(null, 1023)).toBe(true);
    expect(resolveSidebarCollapsedPreference(null, 1024)).toBe(false);
    expect(resolveSidebarCollapsedPreference(null, 1440)).toBe(false);
  });

  it('preserves explicit saved preferences at every width', () => {
    expect(resolveSidebarCollapsedPreference('0', 820)).toBe(false);
    expect(resolveSidebarCollapsedPreference('1', 1440)).toBe(true);
  });

  it('leaves phone drawer behavior independent', () => {
    expect(resolveSidebarCollapsedPreference(null, 390)).toBe(false);
    expect(resolveSidebarCollapsedPreference(null, 767)).toBe(false);
  });
});
