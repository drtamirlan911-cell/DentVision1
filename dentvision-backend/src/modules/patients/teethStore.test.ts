import { beforeEach, describe, expect, it, vi } from 'vitest';
import { decryptMedicalHistory } from '../../lib/phi.js';

const TEST_UPDATED_AT = new Date('2026-10-26T12:00:00.000Z');

const { patientFindFirst, patientUpdateMany, toothUpsert, toothDeleteMany, transaction } = vi.hoisted(() => ({
  patientFindFirst: vi.fn(),
  patientUpdateMany: vi.fn(),
  toothUpsert: vi.fn(),
  toothDeleteMany: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock('../../lib/prisma.js', () => ({
  default: {
    patient: { findFirst: patientFindFirst, updateMany: patientUpdateMany },
    tooth: { upsert: toothUpsert, deleteMany: toothDeleteMany },
    $transaction: transaction,
  },
}));

const { applyToothFindings, isValidFdi, normalizeSurfaceFindings, syncTeeth } = await import('./teethStore.js');

/** Decode the persisted envelope before asserting the domain-level teeth map. */
function writtenTeeth(): Record<string, any> {
  const stored = patientUpdateMany.mock.calls[0][0].data.medicalHistory;
  const decoded = decryptMedicalHistory(stored);
  return (decoded as any).teeth;
}

beforeEach(() => {
  patientFindFirst.mockReset().mockResolvedValue({ id: 'p1', medicalHistory: {}, updatedAt: TEST_UPDATED_AT });
  patientUpdateMany.mockReset().mockResolvedValue({ count: 1 });
  toothUpsert.mockReset().mockResolvedValue({});
  toothDeleteMany.mockReset().mockResolvedValue({ count: 0 });
  transaction.mockReset().mockImplementation(async (work: any) => work({
    patient: { updateMany: patientUpdateMany },
    tooth: { upsert: toothUpsert, deleteMany: toothDeleteMany },
  }));
});

describe('isValidFdi', () => {
  it.each([11, 18, 48, 55, 85])('accepts %i', (n) => expect(isValidFdi(n)).toBe(true));
  it.each([10, 19, 56, 90, 0, 5])('rejects %i', (n) => expect(isValidFdi(n)).toBe(false));
});

describe('applyToothFindings', () => {
  it('reports before → after for every tooth it touched', async () => {
    patientFindFirst.mockResolvedValue({ id: 'p1', updatedAt: TEST_UPDATED_AT, medicalHistory: { teeth: { 16: { status: 'healthy' } } } });

    const changes = await applyToothFindings('p1', 'c1', [{ tooth: 16, status: 'caries', surfaces: ['O'] }]);

    expect(changes).toEqual([{ tooth: 16, before: 'healthy', after: 'caries' }]);
  });

  it('leaves teeth it was not told about exactly as they were', async () => {
    patientFindFirst.mockResolvedValue({
      id: 'p1',
      updatedAt: TEST_UPDATED_AT,
      medicalHistory: { teeth: { 16: { status: 'healthy' }, 26: { status: 'crown', surfaces: {} } } },
    });

    await applyToothFindings('p1', 'c1', [{ tooth: 16, status: 'caries' }]);

    expect(writtenTeeth()['26']).toEqual({ status: 'crown', surfaces: {} });
  });

  it('keeps unrelated fields of a tooth it does update', async () => {
    patientFindFirst.mockResolvedValue({
      id: 'p1',
      updatedAt: TEST_UPDATED_AT,
      medicalHistory: { teeth: { 16: { status: 'healthy', diagnosis: 'K02.1' } } },
    });

    await applyToothFindings('p1', 'c1', [{ tooth: 16, status: 'filled' }]);

    expect(writtenTeeth()['16']).toMatchObject({ status: 'filled', diagnosis: 'K02.1' });
  });

  it('merges new surfaces onto existing ones', async () => {
    patientFindFirst.mockResolvedValue({
      id: 'p1',
      updatedAt: TEST_UPDATED_AT,
      medicalHistory: { teeth: { 16: { status: 'caries', surfaces: { M: 'caries' } } } },
    });

    await applyToothFindings('p1', 'c1', [{ tooth: 16, status: 'filled', surfaces: ['O'] }]);

    expect(writtenTeeth()['16'].surfaces).toEqual({ M: 'caries', O: 'filled' });
  });

  it.each(['missing', 'extracted', 'implant'])(
    'clears surface paint when the tooth becomes %s',
    async (status) => {
      // A tooth that is gone cannot keep caries on a surface it no longer has.
      patientFindFirst.mockResolvedValue({
        id: 'p1',
        updatedAt: TEST_UPDATED_AT,
        medicalHistory: { teeth: { 16: { status: 'caries', surfaces: { O: 'caries' } } } },
      });

      await applyToothFindings('p1', 'c1', [{ tooth: 16, status }]);

      expect(writtenTeeth()['16'].surfaces).toEqual({});
    },
  );

  it('ignores an invalid FDI number instead of writing it', async () => {
    const changes = await applyToothFindings('p1', 'c1', [
      { tooth: 99, status: 'caries' },
      { tooth: 16, status: 'caries' },
    ]);

    expect(changes.map((c) => c.tooth)).toEqual([16]);
    expect(writtenTeeth()['99']).toBeUndefined();
  });

  it('drops a surface letter that is not a real surface', async () => {
    await applyToothFindings('p1', 'c1', [{ tooth: 16, status: 'caries', surfaces: ['O', 'Z'] }]);

    expect(writtenTeeth()['16'].surfaces).toEqual({ O: 'caries' });
  });

  it('writes nothing at all when no finding survives validation', async () => {
    const changes = await applyToothFindings('p1', 'c1', [{ tooth: 99, status: 'caries' }]);

    expect(changes).toEqual([]);
    expect(patientUpdateMany).not.toHaveBeenCalled();
    expect(toothUpsert).not.toHaveBeenCalled();
  });

  it('mirrors the map into Tooth rows, so the two shapes cannot diverge', async () => {
    await applyToothFindings('p1', 'c1', [{ tooth: 16, status: 'caries', surfaces: ['O'] }]);

    expect(toothUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { patientId_number: { patientId: 'p1', number: 16 } } }),
    );
  });


  it('rejects a stale chart write without updating the Tooth mirror', async () => {
    patientFindFirst.mockResolvedValue({
      id: 'p1',
      updatedAt: TEST_UPDATED_AT,
      medicalHistory: { teeth: { 16: { status: 'healthy' } } },
    });
    patientUpdateMany.mockResolvedValue({ count: 0 });

    await expect(applyToothFindings('p1', 'c1', [{ tooth: 16, status: 'caries' }])).rejects.toThrow(
      'PATIENT_HISTORY_CONFLICT',
    );
    expect(patientUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'p1', clinicId: 'c1', updatedAt: TEST_UPDATED_AT },
    }));
    expect(toothUpsert).not.toHaveBeenCalled();
  });

  it('refuses a patient from another clinic', async () => {
    patientFindFirst.mockResolvedValue(null);

    await expect(applyToothFindings('p1', 'other', [{ tooth: 16, status: 'caries' }])).rejects.toThrow(
      'PATIENT_NOT_FOUND',
    );
    expect(patientFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'p1', clinicId: 'other' } }),
    );
  });

  it('survives a patient whose medicalHistory has never been set', async () => {
    patientFindFirst.mockResolvedValue({ id: 'p1', updatedAt: TEST_UPDATED_AT, medicalHistory: null });

    await expect(applyToothFindings('p1', 'c1', [{ tooth: 16, status: 'caries' }])).resolves.toEqual([
      { tooth: 16, before: 'healthy', after: 'caries' },
    ]);
  });
});

describe('normalizeSurfaceFindings', () => {
  it('keeps a well-formed surface finding', () => {
    expect(normalizeSurfaceFindings([{ tooth: 16, status: 'caries', surfaces: ['O'] }])).toEqual([
      { tooth: 16, status: 'caries', surfaces: ['O'] },
    ]);
  });

  it('drops a whole-tooth-only status — a per-surface edit cannot blank the other four surfaces', () => {
    expect(normalizeSurfaceFindings([{ tooth: 16, status: 'missing', surfaces: ['O'] }])).toEqual([]);
  });

  it('drops a finding with no surfaces — that is a whole-tooth edit, not this route', () => {
    expect(normalizeSurfaceFindings([{ tooth: 16, status: 'caries', surfaces: [] }])).toEqual([]);
  });

  it('drops an invalid FDI number', () => {
    expect(normalizeSurfaceFindings([{ tooth: 99, status: 'caries', surfaces: ['O'] }])).toEqual([]);
  });

  it('drops an unknown status instead of writing it verbatim', () => {
    expect(normalizeSurfaceFindings([{ tooth: 16, status: 'sparkly', surfaces: ['O'] }])).toEqual([]);
  });

  it('is not fooled by a non-array body', () => {
    expect(normalizeSurfaceFindings('not an array')).toEqual([]);
    expect(normalizeSurfaceFindings(undefined)).toEqual([]);
  });

  it('keeps the valid entries out of a mixed batch', () => {
    const findings = normalizeSurfaceFindings([
      { tooth: 16, status: 'caries', surfaces: ['O'] },
      { tooth: 99, status: 'caries', surfaces: ['O'] },
      { tooth: 26, status: 'healthy', surfaces: ['M', 'D'] },
    ]);
    expect(findings.map((f) => f.tooth)).toEqual([16, 26]);
  });
});

describe('syncTeeth', () => {
  it('encodes surfaces into notes, the shape the rest of the backend reads', async () => {
    await syncTeeth('p1', { 16: { status: 'caries', surfaces: { O: 'caries' } } });

    const call = toothUpsert.mock.calls[0][0];
    expect(call.create.condition).toBe('caries');
    expect(JSON.parse(call.create.notes)).toEqual({ surfaces: { O: 'caries' }, note: null });
  });

  it('accepts the legacy plain-string form of a tooth', async () => {
    await syncTeeth('p1', { 16: 'crown' });

    expect(toothUpsert.mock.calls[0][0].create.condition).toBe('crown');
  });

  it('skips a key that is not a tooth number without wiping existing rows', async () => {
    await syncTeeth('p1', { notATooth: { status: 'caries' } });

    expect(toothUpsert).not.toHaveBeenCalled();
    expect(toothDeleteMany).not.toHaveBeenCalled();
  });

  it('removes relational rows for teeth cleared from the canonical map', async () => {
    await syncTeeth('p1', { 16: { status: 'caries' }, 26: { status: 'crown' } });

    expect(toothDeleteMany).toHaveBeenCalledWith({
      where: { patientId: 'p1', number: { notIn: [16, 26] } },
    });
  });

  it('removes every relational tooth row when the canonical chart is explicitly empty', async () => {
    await syncTeeth('p1', {});

    expect(toothDeleteMany).toHaveBeenCalledWith({ where: { patientId: 'p1' } });
    expect(toothUpsert).not.toHaveBeenCalled();
  });
});
