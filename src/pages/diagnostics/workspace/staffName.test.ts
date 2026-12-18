import { describe, expect, it } from 'vitest';
import { splitStaffDisplayName } from './staffName';

describe('splitStaffDisplayName', () => {
  it('splits a first and last name', () => {
    expect(splitStaffDisplayName('Алия Садыкова')).toEqual({ firstName: 'Алия', lastName: 'Садыкова' });
  });

  it('normalizes repeated spaces, tabs and line breaks', () => {
    expect(splitStaffDisplayName('  Иван\tИванов\nПетров  ')).toEqual({
      firstName: 'Иван',
      lastName: 'Иванов Петров',
    });
  });

  it('keeps a single-token name as the first name', () => {
    expect(splitStaffDisplayName('Тамерлан')).toEqual({ firstName: 'Тамерлан', lastName: '' });
  });

  it('returns empty values for an empty or missing name', () => {
    expect(splitStaffDisplayName('   ')).toEqual({ firstName: '', lastName: '' });
    expect(splitStaffDisplayName(undefined)).toEqual({ firstName: '', lastName: '' });
  });
});
