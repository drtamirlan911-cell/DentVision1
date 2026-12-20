import { describe, expect, it } from 'vitest';
import { safeSupplierDocumentUrl } from './supplierDocumentUrl';

describe('safe supplier document links', () => {
  it('accepts a concrete HTTPS document URL', () => {
    expect(safeSupplierDocumentUrl('https://files.example.kz/legal/registration.pdf'))
      .toBe('https://files.example.kz/legal/registration.pdf');
  });

  it.each([
    '',
    'javascript:alert(1)',
    'http://files.example.kz/document.pdf',
    'https://user:password@files.example.kz/document.pdf',
    'https://localhost/document.pdf',
    'https://files.local/document.pdf',
    'https://127.0.0.1/document.pdf',
    'https://[::1]/document.pdf',
    'https://files.internal/document.pdf',
    'https://files.example.kz',
    'not a url',
  ])('rejects unsafe or non-document URL %s', (url) => {
    expect(safeSupplierDocumentUrl(url)).toBeNull();
  });
});
