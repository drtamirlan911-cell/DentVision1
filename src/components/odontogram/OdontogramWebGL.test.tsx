import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { buildOdontogramPoints, buildToothMesh, findNearestToothWithinHitRadius, OdontogramWebGL } from './OdontogramWebGL';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('WebGL odontogram geometry', () => {
  it('builds finite volumetric crown and root meshes for single-, double- and triple-root teeth', () => {
    const single = buildToothMesh(1);
    const double = buildToothMesh(2);
    const triple = buildToothMesh(3);

    expect(single.vertexCount).toBeGreaterThan(0);
    expect(double.vertexCount).toBeGreaterThan(single.vertexCount);
    expect(triple.vertexCount).toBeGreaterThan(double.vertexCount);
    for (const mesh of [single, double, triple]) {
      expect(mesh.data.length).toBe(mesh.vertexCount * 6);
      expect(Array.from(mesh.data).every(Number.isFinite)).toBe(true);
    }
  });

  it('scales crown geometry without changing the root count contract', () => {
    const standard = buildToothMesh(2, 1);
    const narrow = buildToothMesh(2, 0.7);
    expect(narrow.vertexCount).toBe(standard.vertexCount);
    expect(narrow.data).not.toEqual(standard.data);
  });
});

describe('FDI arch mapping', () => {
  it('maps all 32 permanent and all 20 primary teeth into upper and lower 3D arches', () => {
    const permanentUpper = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
    const permanentLower = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];
    const primaryUpper = [55, 54, 53, 52, 51, 61, 62, 63, 64, 65];
    const primaryLower = [85, 84, 83, 82, 81, 71, 72, 73, 74, 75];

    const permanent = buildOdontogramPoints(permanentUpper, permanentLower);
    const primary = buildOdontogramPoints(primaryUpper, primaryLower);

    expect(permanent).toHaveLength(32);
    expect(primary).toHaveLength(20);
    expect(permanent.filter((point) => point.upper)).toHaveLength(16);
    expect(primary.filter((point) => !point.upper)).toHaveLength(10);
    expect(new Set(permanent.map((point) => point.tooth)).size).toBe(32);
    expect(new Set(primary.map((point) => point.tooth)).size).toBe(20);
    expect([...permanent, ...primary].every((point) => Number.isFinite(point.x) && Number.isFinite(point.y))).toBe(true);
  });
});

describe('WebGL odontogram hit testing', () => {
  it('selects a tooth only when the pointer is within the dental arch hit radius', () => {
    const points = buildOdontogramPoints(
      [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28],
      [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38],
    );
    const tooth = points.find((point) => point.tooth === 16)!;

    expect(findNearestToothWithinHitRadius(points, tooth.x, tooth.y)).toBe(16);
  });

  it('does not select a tooth from empty canvas between arches or outside the model', () => {
    const points = buildOdontogramPoints(
      [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28],
      [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38],
    );

    expect(findNearestToothWithinHitRadius(points, 0, 0)).toBeNull();
    expect(findNearestToothWithinHitRadius(points, 100, 100)).toBeNull();
  });
});

describe('WebGL odontogram interaction and fallback', () => {
  it('keeps all permanent FDI teeth accessible and selectable when WebGL is unavailable', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const onToothClick = vi.fn();
    const upper = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
    const lower = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];

    render(
      <OdontogramWebGL
        upperTeeth={upper}
        lowerTeeth={lower}
        patientTeeth={{ 16: { status: 'healthy' } }}
        onToothClick={onToothClick}
      />,
    );

    expect(await screen.findByText('WebGL недоступен в этом браузере')).toBeTruthy();
    const toothButtons = screen.getAllByRole('button', { name: /^Зуб \d+ · (?:Здоров|Не обследован)$/ });
    expect(toothButtons).toHaveLength(32);
    expect(new Set(toothButtons.map((button) => button.getAttribute('aria-label'))).size).toBe(32);
    expect(screen.getByRole('button', { name: 'Зуб 16 · Здоров' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Зуб 18 · Не обследован' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Зуб 16 · Здоров' }));
    expect(onToothClick).toHaveBeenCalledWith(16);
  });
});
