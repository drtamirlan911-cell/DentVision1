import { describe, expect, it } from 'vitest';
import {
  buildPublicDiagnosticsSearchParams,
  hasPublicDiagnosticsSearch,
} from './publicDiagnosticsSearch.js';

describe('public diagnostics search parameters', () => {
  it('does not create a filtered search for empty input', () => {
    expect(buildPublicDiagnosticsSearchParams('', '')).toBe('');
    expect(buildPublicDiagnosticsSearchParams('  ', '  ')).toBe('');
    expect(hasPublicDiagnosticsSearch('', '')).toBe(false);
  });

  it('trims and encodes the submitted city and study query', () => {
    expect(buildPublicDiagnosticsSearchParams(' Тараз ', ' КЛКТ верхней челюсти '))
      .toBe('city=%D0%A2%D0%B0%D1%80%D0%B0%D0%B7&q=%D0%9A%D0%9B%D0%9A%D0%A2+%D0%B2%D0%B5%D1%80%D1%85%D0%BD%D0%B5%D0%B9+%D1%87%D0%B5%D0%BB%D1%8E%D1%81%D1%82%D0%B8');
    expect(hasPublicDiagnosticsSearch(' Тараз ', ' ')).toBe(true);
    expect(hasPublicDiagnosticsSearch(' ', ' КЛКТ ')).toBe(true);
  });
});
