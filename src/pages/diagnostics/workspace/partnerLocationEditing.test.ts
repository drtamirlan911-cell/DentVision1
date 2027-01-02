import { describe, expect, it } from 'vitest';
import {
  buildPartnerWorkLocationPatch,
  createPartnerLocationEditDraft,
} from './partnerLocationEditing.js';

describe('partner work location editing', () => {
  it('maps the owner location into an editable draft without changing its identity', () => {
    const draft = createPartnerLocationEditDraft({
      locationType: 'MOBILE_SERVICE',
      name: 'Выездная диагностика',
      city: 'Тараз',
      address: null,
      latitude: '42.9000',
      longitude: '71.3667',
      contactPhone: '+77001234567',
      serviceCategories: ['CBCT', 'OPG'],
      serviceModes: ['VISIT_CLINIC', 'COURIER'],
      serviceArea: { cities: ['Тараз', 'Шу'] },
      isAddressPublic: false,
      isContactPublic: true,
    });

    expect(draft).toMatchObject({
      locationType: 'MOBILE_SERVICE',
      name: 'Выездная диагностика',
      serviceCategories: 'CBCT, OPG',
      coverageCities: 'Тараз, Шу',
      serviceModes: ['VISIT_CLINIC', 'COURIER'],
      isAddressPublic: false,
      isContactPublic: true,
    });
  });

  it('builds a bounded PATCH payload and supports clearing an optional coordinate pair', () => {
    const result = buildPartnerWorkLocationPatch({
      locationType: 'OWN_BRANCH',
      name: 'Филиал на Абая',
      city: 'Тараз',
      address: '',
      latitude: '',
      longitude: '',
      contactPhone: '',
      serviceCategories: 'CBCT, OPG, CBCT',
      serviceModes: ['ON_SITE', 'VISIT_CLINIC'],
      coverageCities: '',
      isAddressPublic: true,
      isContactPublic: false,
    });

    expect(result).toEqual({
      ok: true,
      data: {
        name: 'Филиал на Абая',
        city: 'Тараз',
        address: null,
        latitude: null,
        longitude: null,
        contactPhone: null,
        serviceCategories: ['CBCT', 'OPG'],
        serviceModes: ['ON_SITE', 'VISIT_CLINIC'],
        serviceArea: null,
        isAddressPublic: true,
        isContactPublic: false,
      },
    });
  });

  it('rejects incomplete or out-of-range coordinate pairs', () => {
    const base = {
      locationType: 'OWN_BRANCH',
      name: 'Филиал',
      city: 'Тараз',
      address: '',
      contactPhone: '',
      serviceCategories: 'CBCT',
      serviceModes: ['ON_SITE'],
      coverageCities: '',
      isAddressPublic: false,
      isContactPublic: false,
    };

    expect(buildPartnerWorkLocationPatch({ ...base, latitude: '42.9', longitude: '' }).ok).toBe(false);
    expect(buildPartnerWorkLocationPatch({ ...base, latitude: '95', longitude: '71' }).ok).toBe(false);
    expect(buildPartnerWorkLocationPatch({ ...base, latitude: '42', longitude: '181' }).ok).toBe(false);
  });

  it('requires host location identity details and meaningful service delivery coverage', () => {
    const base = {
      locationType: 'HOSTED_AT_CLINIC',
      name: 'Кабинет забора',
      city: '',
      address: '',
      latitude: '',
      longitude: '',
      contactPhone: '',
      serviceCategories: 'MEDICAL_LAB_TESTING',
      serviceModes: ['ON_SITE'],
      coverageCities: '',
      isAddressPublic: false,
      isContactPublic: false,
    };

    expect(buildPartnerWorkLocationPatch(base).ok).toBe(false);
    expect(buildPartnerWorkLocationPatch({
      ...base,
      locationType: 'DELIVERY_AREA',
    }).ok).toBe(false);
  });

  it('preserves existing service-area metadata when the city list is edited', () => {
    const draft = createPartnerLocationEditDraft({
      locationType: 'DELIVERY_AREA',
      name: 'Доставка по области',
      city: '',
      address: '',
      serviceCategories: ['DENTAL_PROSTHETICS'],
      serviceModes: ['DELIVERY'],
      serviceArea: { cities: ['Тараз'], radiusKm: 40, zoneCode: 'ZHO-01' },
    });
    draft.coverageCities = 'Шу, Мерке';

    const result = buildPartnerWorkLocationPatch(draft);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.serviceArea).toEqual({
        cities: ['Шу', 'Мерке'],
        radiusKm: 40,
        zoneCode: 'ZHO-01',
      });
    }
  });

  it('rejects empty categories and unsupported service modes', () => {
    const base = {
      locationType: 'OWN_BRANCH',
      name: 'Филиал',
      city: 'Тараз',
      address: '',
      latitude: '',
      longitude: '',
      contactPhone: '',
      serviceCategories: '',
      serviceModes: ['ON_SITE'],
      coverageCities: '',
      isAddressPublic: false,
      isContactPublic: false,
    };

    expect(buildPartnerWorkLocationPatch(base).ok).toBe(false);
    expect(buildPartnerWorkLocationPatch({ ...base, serviceCategories: 'CBCT', serviceModes: ['UNKNOWN'] }).ok).toBe(false);
  });
});
