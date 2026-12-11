import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { STATUS_META } from '@/lib/odontogram';

const { useQueryMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
}));

vi.mock('@tanstack/react-query', () => ({
  useQuery: useQueryMock,
}));

vi.mock('react-i18next', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-i18next')>();
  return {
    ...actual,
    useTranslation: () => ({ t: (key: string) => key }),
  };
});

import { DentitionTab } from './DentitionTab';

describe('patient dental chart', () => {
  it('shows read-only tooth findings and their clinical detail', () => {
    useQueryMock.mockReturnValue({
      data: {
        teeth: {
          '16': {
            status: 'caries',
            diagnosis: 'K02.1',
            notes: 'Осмотрено врачом',
            surfaces: { O: 'caries' },
          },
        },
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    render(<DentitionTab />);

    const tooth = screen.getByRole('button', {
      name: `patientPortal.dentition.tooth 16: ${STATUS_META.caries.label}`,
    });
    expect(tooth).toBeTruthy();
    fireEvent.click(tooth);

    expect(screen.getByText('K02.1')).toBeTruthy();
    expect(screen.getByText('Осмотрено врачом')).toBeTruthy();
    expect(screen.getByText('diagnostics.surface_occl')).toBeTruthy();
    expect(screen.getAllByText(STATUS_META.caries.label).length).toBeGreaterThan(0);
  });

  it('shows a clear empty state when the patient chart has not been recorded', () => {
    useQueryMock.mockReturnValue({
      data: { teeth: {} },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    render(<DentitionTab />);

    expect(screen.getByText('patientPortal.dentition.emptyTitle')).toBeTruthy();
    expect(screen.getByText('patientPortal.dentition.emptyDescription')).toBeTruthy();
  });
});
