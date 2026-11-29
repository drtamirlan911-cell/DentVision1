import { describe, expect, it } from 'vitest';
import { shouldCompleteFirstRunOnNavigation } from './firstRunNavigation';

describe('shouldCompleteFirstRunOnNavigation', () => {
  it.each(['/crm/patients', '/supplier', '/diagnostics/center', '/school/workspace', '/jobs/employer'])(
    'reveals navigation when an authenticated user enters %s',
    (pathname) => expect(shouldCompleteFirstRunOnNavigation(pathname, true)).toBe(true),
  );

  it.each(['/', '/ai', '/login', '/register', '/forgot-password', '/booking'])(
    'keeps the intro active on %s',
    (pathname) => expect(shouldCompleteFirstRunOnNavigation(pathname, true)).toBe(false),
  );

  it('does not complete a first run for an anonymous visitor', () => {
    expect(shouldCompleteFirstRunOnNavigation('/crm/patients', false)).toBe(false);
  });
});
