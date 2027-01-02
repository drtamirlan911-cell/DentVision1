import type { APIRequestContext } from '@playwright/test';
import { acceptRequiredPlatformConsents } from './legal-consent';

export type PartnerNetworkServiceVertical =
  | 'DIAGNOSTIC_STUDY'
  | 'MEDICAL_LAB_TEST'
  | 'DENTAL_LAB_SERVICE';

export interface PartnerNetworkFixtureInput {
  request: APIRequestContext;
  baseUrl: string;
  clinicAccessToken: string;
  partnerAccessToken: string;
  platformOpsToken: string;
  clinicOrganizationId: string;
  clinicBranchId: string;
  partnerOrganizationId: string;
  partnerBranchId: string;
  partnerName: string;
  serviceId: string;
  serviceVertical: PartnerNetworkServiceVertical;
  serviceCategory: string;
}

export interface PartnerNetworkFixture {
  connectionId: string;
  workLocationId: string;
  serviceMappingId: string;
  agreementId: string;
  assignmentOption: {
    connectionId: string;
    locationId: string;
    service: { id: string; vertical: PartnerNetworkServiceVertical };
  };
}

function auth(token: string) {
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
}

async function expectApiData(response: Awaited<ReturnType<APIRequestContext['post']>>, expectedStatus: number, operation: string) {
  const body = await response.json().catch(() => null) as any;
  if (response.status() !== expectedStatus || body?.ok === false) {
    throw new Error(`Partner network fixture failed at ${operation}: HTTP ${response.status()} ${JSON.stringify(body)}`);
  }
  if (!body?.data) {
    throw new Error(`Partner network fixture returned no data at ${operation}: ${JSON.stringify(body)}`);
  }
  return body.data as any;
}

/**
 * Prepare an approved partner relationship through the same API lifecycle used
 * by clinics and partner owners. The fixture deliberately does not write rows
 * directly: invitation, location review, scope approval and agreement acceptance
 * must all pass their production authorization and validation paths.
 */
export async function createPartnerNetworkFixture(input: PartnerNetworkFixtureInput): Promise<PartnerNetworkFixture> {
  const {
    request,
    baseUrl,
    clinicAccessToken,
    partnerAccessToken,
    platformOpsToken,
    clinicOrganizationId,
    clinicBranchId,
    partnerOrganizationId,
    partnerBranchId,
    partnerName,
    serviceId,
    serviceVertical,
    serviceCategory,
  } = input;

  // Partner workspace routes are protected by the platform terms gate.
  // Accept only the published general terms/privacy documents, not medical consent.
  await acceptRequiredPlatformConsents(request, baseUrl, clinicAccessToken);
  await acceptRequiredPlatformConsents(request, baseUrl, partnerAccessToken);

  const unique = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const locationResponse = await request.post(`${baseUrl}/api/partner-network/locations`, {
    headers: auth(partnerAccessToken),
    data: {
      organizationId: partnerOrganizationId,
      locationType: 'OWN_BRANCH',
      branchId: partnerBranchId,
      name: `E2E ${partnerName} ${unique}`,
      city: 'Тараз',
      serviceCategories: [serviceCategory],
      serviceModes: ['ON_SITE'],
      isAddressPublic: false,
      isContactPublic: false,
    },
  });
  const location = await expectApiData(locationResponse, 201, 'create work location');
  const workLocationId = String(location.id || '');

  const servicesResponse = await request.put(
    `${baseUrl}/api/partner-network/locations/${encodeURIComponent(workLocationId)}/services`,
    {
      headers: auth(partnerAccessToken),
      data: {
        services: [{
          vertical: serviceVertical,
          serviceId,
          priceMinorOverride: null,
          turnaroundValue: null,
          turnaroundUnit: null,
        }],
      },
    },
  );
  const services = await expectApiData(servicesResponse, 200, 'publish location service');
  const serviceMappingId = String(services.services?.[0]?.id || services[0]?.id || '');
  if (!serviceMappingId) {
    throw new Error(`Partner network fixture could not resolve service mapping: ${JSON.stringify(services)}`);
  }

  const submitLocationResponse = await request.post(
    `${baseUrl}/api/partner-network/locations/${encodeURIComponent(workLocationId)}/submit`,
    { headers: auth(partnerAccessToken), data: {} },
  );
  await expectApiData(submitLocationResponse, 200, 'submit work location for review');

  const reviewLocationResponse = await request.post(
    `${baseUrl}/api/partner-network/locations/${encodeURIComponent(workLocationId)}/review`,
    { headers: auth(platformOpsToken), data: { decision: 'APPROVE' } },
  );
  await expectApiData(reviewLocationResponse, 200, 'approve work location');

  const connectionResponse = await request.post(`${baseUrl}/api/partner-network/connections`, {
    headers: auth(clinicAccessToken),
    data: { fromOrganizationId: clinicOrganizationId, toOrganizationId: partnerOrganizationId, message: 'E2E approved partner workflow' },
  });
  const connection = await expectApiData(connectionResponse, 201, 'request partner connection');
  const connectionId = String(connection.id || '');

  const decisionResponse = await request.post(
    `${baseUrl}/api/partner-network/connections/${encodeURIComponent(connectionId)}/decision`,
    { headers: auth(partnerAccessToken), data: { organizationId: partnerOrganizationId, decision: 'ACCEPT' } },
  );
  await expectApiData(decisionResponse, 200, 'accept partner connection');

  const scopesResponse = await request.post(
    `${baseUrl}/api/partner-network/connections/${encodeURIComponent(connectionId)}/scopes/propose`,
    {
      headers: auth(clinicAccessToken),
      data: {
        organizationId: clinicOrganizationId,
        scopes: [{
          clinicBranchId,
          partnerWorkLocationId: workLocationId,
          serviceCategories: ['*'],
        }],
      },
    },
  );
  const scopeProposal = await expectApiData(scopesResponse, 201, 'propose branch and service scope');

  const scopeDecisionResponse = await request.post(
    `${baseUrl}/api/partner-network/connections/${encodeURIComponent(connectionId)}/scopes/${encodeURIComponent(String(scopeProposal.id))}/decision`,
    {
      headers: auth(partnerAccessToken),
      data: { organizationId: partnerOrganizationId, decision: 'APPROVE' },
    },
  );
  await expectApiData(scopeDecisionResponse, 200, 'approve branch and service scope');

  const agreementResponse = await request.post(
    `${baseUrl}/api/partner-network/connections/${encodeURIComponent(connectionId)}/agreements`,
    {
      headers: auth(clinicAccessToken),
      data: {
        organizationId: clinicOrganizationId,
        terms: {
          currency: 'KZT',
          paymentTermDays: 0,
          commissionBps: 0,
          settlementCycle: 'ON_COMPLETION',
          fulfillmentMethod: 'PICKUP',
          standardTurnaroundValue: null,
          standardTurnaroundUnit: null,
          servicePriceOverrides: {},
          notes: 'E2E agreement; no production payment provider is used.',
        },
      },
    },
  );
  const agreement = await expectApiData(agreementResponse, 201, 'create commercial agreement');
  const agreementId = String(agreement.id || '');

  const submitAgreementResponse = await request.post(
    `${baseUrl}/api/partner-network/connections/${encodeURIComponent(connectionId)}/agreements/${encodeURIComponent(agreementId)}/submit`,
    { headers: auth(clinicAccessToken), data: { organizationId: clinicOrganizationId } },
  );
  await expectApiData(submitAgreementResponse, 200, 'submit commercial agreement');

  const agreementDecisionResponse = await request.post(
    `${baseUrl}/api/partner-network/connections/${encodeURIComponent(connectionId)}/agreements/${encodeURIComponent(agreementId)}/decision`,
    {
      headers: auth(partnerAccessToken),
      data: { organizationId: partnerOrganizationId, decision: 'ACCEPT' },
    },
  );
  await expectApiData(agreementDecisionResponse, 200, 'accept commercial agreement');

  const optionsResponse = await request.get(
    `${baseUrl}/api/partner-network/connections/assignment-options?organizationId=${encodeURIComponent(clinicOrganizationId)}&clinicBranchId=${encodeURIComponent(clinicBranchId)}`,
    { headers: auth(clinicAccessToken) },
  );
  const options = await expectApiData(optionsResponse, 200, 'read clinic assignment options');
  const partnerOption = (options as any[]).find((item) => item.partner?.id === partnerOrganizationId);
  const locationOption = partnerOption?.locations?.find((item: any) => item.locationId === workLocationId);
  const serviceOption = locationOption?.services?.find((item: any) => item.mappingId === serviceMappingId && item.serviceId === serviceId);
  if (!partnerOption || !locationOption || !serviceOption || serviceOption.agreementId !== agreementId) {
    throw new Error(`Partner network fixture was not published in assignment options: ${JSON.stringify(options)}`);
  }

  return {
    connectionId,
    workLocationId,
    serviceMappingId,
    agreementId,
    assignmentOption: {
      connectionId,
      locationId: workLocationId,
      service: { id: serviceId, vertical: serviceVertical },
    },
  };
}
