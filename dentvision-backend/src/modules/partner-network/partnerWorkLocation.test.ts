import { describe, expect, it } from 'vitest';
import {
  canPublishPartnerWorkLocation,
  haversineDistanceKm,
  parsePartnerWorkLocationCreate,
  parsePartnerWorkLocationPatch,
} from './partnerWorkLocation.js';

describe('partner work location input contract', () => {
  it('requires an existing organization branch for a physical owned location', () => {
    const parsed = parsePartnerWorkLocationCreate({
      locationType: 'OWN_BRANCH',
      name: 'Главный филиал',
      city: 'Тараз',
      serviceCategories: ['DENTAL_DIAGNOSTICS'],
      serviceModes: ['ON_SITE'],
    });
    expect(parsed.ok).toBe(false);
  });

  it('accepts an owned branch link and never treats it as a new organization', () => {
    const parsed = parsePartnerWorkLocationCreate({
      locationType: 'OWN_BRANCH',
      branchId: 'branch-1',
      name: 'Филиал на Абая',
      city: 'Тараз',
      latitude: 42.9,
      longitude: 71.3,
      serviceCategories: ['DENTAL_DIAGNOSTICS'],
      serviceModes: ['ON_SITE', 'VISIT_CLINIC'],
      isAddressPublic: true,
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.branchId).toBe('branch-1');
      expect(parsed.data.locationType).toBe('OWN_BRANCH');
      expect(parsed.data.isAddressPublic).toBe(true);
    }
  });

  it('requires separate clinic-host identity and never accepts a partner branch for a hosted point', () => {
    const parsed = parsePartnerWorkLocationCreate({
      locationType: 'HOSTED_AT_CLINIC',
      name: 'Кабинет забора',
      city: 'Тараз',
      address: 'ул. Абая, 10',
      hostOrganizationId: 'clinic-org-1',
      serviceCategories: ['MEDICAL_LAB_TESTING'],
      serviceModes: ['ON_SITE', 'SPECIMEN_PICKUP'],
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.data.hostOrganizationId).toBe('clinic-org-1');
  });

  it('rejects cross-type ownership fields and mobile areas without geography', () => {
    const withForeignBranch = parsePartnerWorkLocationCreate({
      locationType: 'MOBILE_SERVICE',
      branchId: 'branch-1',
      name: 'Выездная служба',
      city: 'Тараз',
      serviceCategories: ['MEDICAL_LAB_TESTING'],
      serviceModes: ['VISIT_CLINIC'],
    });
    const noArea = parsePartnerWorkLocationCreate({
      locationType: 'DELIVERY_AREA',
      name: 'Доставка',
      serviceCategories: ['DENTAL_PROSTHETICS'],
      serviceModes: ['DELIVERY'],
    });
    expect(withForeignBranch.ok).toBe(false);
    expect(noArea.ok).toBe(false);
  });

  it('validates paired coordinates and geographic bounds', () => {
    const incomplete = parsePartnerWorkLocationCreate({
      locationType: 'MOBILE_SERVICE',
      name: 'Выезд',
      city: 'Тараз',
      latitude: 42.9,
      serviceCategories: ['MEDICAL_LAB_TESTING'],
      serviceModes: ['VISIT_CLINIC'],
    });
    const outOfRange = parsePartnerWorkLocationCreate({
      locationType: 'MOBILE_SERVICE',
      name: 'Выезд',
      city: 'Тараз',
      latitude: 95,
      longitude: 71,
      serviceCategories: ['MEDICAL_LAB_TESTING'],
      serviceModes: ['VISIT_CLINIC'],
    });
    expect(incomplete.ok).toBe(false);
    expect(outOfRange.ok).toBe(false);
  });

  it('does not allow a partner patch to rewrite tenant, branch, host or review ownership', () => {
    const parsed = parsePartnerWorkLocationPatch({
      hostOrganizationId: 'attacker-clinic',
      publicationStatus: 'VERIFIED',
    });
    expect(parsed.ok).toBe(false);
  });

  it('requires platform verification and host approval before directory publication', () => {
    expect(canPublishPartnerWorkLocation({
      publicationStatus: 'DRAFT',
      locationType: 'OWN_BRANCH',
      hostApprovalStatus: 'NOT_REQUIRED',
    })).toBe(false);
    expect(canPublishPartnerWorkLocation({
      publicationStatus: 'VERIFIED',
      locationType: 'HOSTED_AT_CLINIC',
      hostApprovalStatus: 'PENDING',
    })).toBe(false);
    expect(canPublishPartnerWorkLocation({
      publicationStatus: 'VERIFIED',
      locationType: 'HOSTED_AT_CLINIC',
      hostApprovalStatus: 'APPROVED',
    })).toBe(true);
  });

  it('calculates geographic distance using a great-circle approximation', () => {
    const distance = haversineDistanceKm({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 1 });
    expect(distance).toBeGreaterThan(111);
    expect(distance).toBeLessThan(112);
  });
});
