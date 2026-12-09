import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';

import LaboratoryProfileRequired from './LaboratoryProfileRequired';

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}</output>;
}

describe('ambiguous laboratory profile guidance', () => {
  it('explains the two laboratory profiles without opening either workflow', () => {
    render(
      <MemoryRouter initialEntries={['/diagnostics/lab']}>
        <LaboratoryProfileRequired />
        <LocationProbe />
      </MemoryRouter>,
    );

    expect(screen.getByText('Уточните профиль лаборатории')).toBeInTheDocument();
    expect(screen.getByText('Медицинская лаборатория')).toBeInTheDocument();
    expect(screen.getByText('Зуботехническая лаборатория')).toBeInTheDocument();
    expect(screen.getByText(/не будет открывать медицинские или зуботехнические операции наугад/i)).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/diagnostics/lab');
  });

  it('returns the user to the workspace list to switch or review organization access', () => {
    render(
      <MemoryRouter initialEntries={['/diagnostics/lab']}>
        <LaboratoryProfileRequired />
        <LocationProbe />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: /к списку рабочих пространств/i }));
    expect(screen.getByTestId('location')).toHaveTextContent('/workspaces');
  });
});
