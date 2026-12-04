import { describe, expect, it } from 'vitest';
import { canViewPersonalAcademyTab } from './personalDataAccess.js';

describe('personal Academy tab access', () => {
  it.each(['certs', 'portfolio', 'homework'])('denies guests access to %s', (tab) => {
    expect(canViewPersonalAcademyTab(false, tab)).toBe(false);
  });

  it.each(['certs', 'portfolio', 'homework'])('allows authenticated learners to open %s', (tab) => {
    expect(canViewPersonalAcademyTab(true, tab)).toBe(true);
  });

  it('does not classify public catalogue tabs as personal data', () => {
    expect(canViewPersonalAcademyTab(false, 'overview')).toBe(false);
    expect(canViewPersonalAcademyTab(true, 'courses')).toBe(false);
  });
});
