import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, CheckCircle2, Clock3, FlaskConical, Plus, ShieldCheck, Sparkles, TestTube2, Wallet, XCircle } from 'lucide-react';
import { Card } from '@/components/ui/ds/Card';
import { EmptyState } from '@/components/ui/ds/EmptyState';
import { Badge } from '@/components/ui/ds/Badge';
import { Button } from '@/components/ui/ds/Button';
import { PageHeader, StatCard, type StatTone } from '@/components/ui/ds/StatCard';
import { QueryError } from '@/components/ui/ds/QueryError';
import { ListSkeleton } from '@/components/ui/ds/Skeleton';
import { PaymentQrPanel } from '@/components/payments/PaymentQrPanel';
import { useEcosystemUrlContext } from '@/hooks/useEcosystemUrlContext';
import { useAuth } from '@/store/auth.store';
import EcosystemRelationRail from '@/components/ecosystem/EcosystemRelationRail';
import { PartnerBranchSubscriptionBilling } from '@/components/billing/PartnerBranchSubscriptionBilling';
import { MedicalLabCashRegister } from './MedicalLabCashRegister';
import { PartnerCashRegister } from './workspace/PartnerCashRegister';
import { PartnerFinanceControls } from './PartnerFinanceControls';
import { WorkspaceRoleStart } from '@/components/workspaces/WorkspaceRoleStart';
import WorkflowCoachCard from '@/components/onboarding/WorkflowCoachCard';
import { buildRoleOnboardingContextIdentity, reportRoleOnboardingTaskVerified } from '@/lib/roleOnboardingVerification';
import { resolveWorkspaceTab } from '@/lib/workspaceNavigation';
import { apiRequest, createPayment, confirmPayment, getPayment, listBranches, getPartnerReferralAssignmentOptions } from '@/utils/api';
import { buildMedicalLabWorkspaceCacheScope, filterMedicalLabOrdersByQueue, isMedicalLabWorkspaceScope, resolveMedicalLabDefaultQueue, resolveMedicalLabQueueSelection, resolveMedicalLabQueueViews, resolveMedicalLabRoleGuide } from '@/lib/medicalLabWorkspaceRole';
import { assignMedicalLabOrder, createMedicalLabAliquot, createMedicalLabOrder, createMedicalLabSpecimen, createMedicalLabWalkInIntake, convertMedicalLabDirectIntake, configureMedicalLabDirectOrderingPolicy, getMedicalLabCapabilities, getMedicalLabDirectIntakeCatalog, getMedicalLabFinance, getMedicalLabFinanceLedger, getMedicalLabFinancePeriodCloses, recordMedicalLabFinanceRefund, closeMedicalLabFinancePeriod, getMedicalLabOrder, listMedicalLabAssignmentCandidates, listMedicalLabDirectIntakes, listMedicalLabOrders, performMedicalLabQualityControl, requestMedicalLabPayout, revokeMedicalLabOrderAssignment, saveMedicalLabInterpretation, saveMedicalLabResults, scanMedicalLabSpecimen, updateMedicalLabDirectIntakeStatus, updateMedicalLabStatus, verifyMedicalLabOrder, type MedicalLabAssignmentRole, type MedicalLabDirectIntakeStatus, type MedicalLabOrder, type MedicalLabPayment, type MedicalLabStatus } from '@/utils/medicalLabApi';

const STAGES: Array<{ id: MedicalLabStatus; label: string }> = [
  { id: 'ordered', label: 'Направлено' }, { id: 'sample_collected', label: 'Материал взят' }, { id: 'received', label: 'Принято' }, { id: 'processing', label: 'Исследование' }, { id: 'result_ready', label: 'Результат' }, { id: 'verified', label: 'Проверено' },
];
const NEXT: Partial<Record<MedicalLabStatus, MedicalLabStatus>> = { ordered: 'sample_collected', sample_collected: 'received', received: 'processing' };
const EMPTY_ORDERS: MedicalLabOrder[] = [];

function formatMinor(value: string | number | bigint | null | undefined): string {
  let minor: bigint;
  try { minor = BigInt(String(value ?? '0')); } catch { minor = 0n; }
  const whole = (minor / 100n).toLocaleString('ru-RU');
  const fraction = String(minor % 100n).padStart(2, '0').replace(/0+$/, '');
  return `${whole}${fraction ? `,${fraction}` : ''} ₸`;
}

function parsePayoutAmountMinor(value: string): bigint | null {
  const match = /^(0|[1-9]\d*)(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  return BigInt(match[1]) * 100n + BigInt((match[2] || '').padEnd(2, '0'));
}
const statusLabel: Record<string, string> = { ordered: 'Направлено', sample_collected: 'Материал взят', received: 'Принято', processing: 'В работе', result_ready: 'Результат готов', verified: 'Проверено', cancelled: 'Отменено', draft: 'Черновик' };

export default function MedicalLabWorkspace() {
  const context = useEcosystemUrlContext();
  const { activeWorkspace, user, effectiveRole, role } = useAuth();
  const activeScopeType = String(activeWorkspace?.scopeType || '').toUpperCase();
  const isLaboratoryWorkspace = isMedicalLabWorkspaceScope(activeScopeType);
  const isClinicWorkspace = activeScopeType === 'CLINIC';
  const clinicOrganizationId = String(activeWorkspace?.organizationId || context.organizationId || '');
  const clinicEntityId = String(activeWorkspace?.scopeId || user?.clinicId || '');
  const authenticatedClinicBranchId = String(
    activeWorkspace?.branchId || (user as any)?.branchId || (user as any)?.assignedBranchId || '',
  );
  const [clinicBranchId, setClinicBranchId] = useState(
    String(context.branchId || authenticatedClinicBranchId || ''),
  );
  const clinicBranchesQuery = useQuery({
    queryKey: ['medical-lab-clinic-branches', user?.id, clinicOrganizationId, clinicEntityId],
    queryFn: () => listBranches({
      organizationId: clinicOrganizationId || undefined,
      clinicId: clinicEntityId || undefined,
    }),
    enabled: isClinicWorkspace && Boolean(clinicOrganizationId || clinicEntityId),
  });
  const clinicBranchOptions = useMemo(() => {
    const branches = clinicBranchesQuery.data || [];
    if (branches.length) return branches;
    // ASSIGNED-scope clinicians intentionally cannot enumerate the clinic
    // branch directory. Keep only the branch carried by their authenticated
    // workspace; the server re-verifies that live assignment on order creation.
    return authenticatedClinicBranchId
      ? [{ id: authenticatedClinicBranchId, name: activeWorkspace?.branchName || 'Назначенный филиал' }]
      : [];
  }, [clinicBranchesQuery.data, authenticatedClinicBranchId, activeWorkspace?.branchName]);
  useEffect(() => {
    const branches = clinicBranchOptions;
    if (!branches.length) {
      setClinicBranchId(authenticatedClinicBranchId);
      return;
    }
    setClinicBranchId((current) => {
      if (current && branches.some((branch: any) => String(branch.id) === current)) return current;
      const defaults = branches.filter((branch: any) => branch.isDefault === true);
      if (defaults.length === 1) return String(defaults[0].id);
      if (branches.length === 1) return String(branches[0].id);
      return '';
    });
  }, [clinicBranchOptions, authenticatedClinicBranchId]);
  const clinicPartnerAssignmentsQuery = useQuery({
    queryKey: ['medical-lab-clinic-partner-options', user?.id, clinicOrganizationId, clinicBranchId],
    queryFn: () => getPartnerReferralAssignmentOptions(clinicOrganizationId, clinicBranchId),
    enabled: isClinicWorkspace && Boolean(clinicOrganizationId && clinicBranchId),
    staleTime: 30_000,
  });
  const clinicPartnerChoices = useMemo(() => (
    (clinicPartnerAssignmentsQuery.data || []).flatMap((partner: any) => (
      (partner.locations || []).flatMap((location: any) => (
        (location.services || [])
          .filter((service: any) => service.vertical === 'MEDICAL_LAB_TEST')
          .map((service: any) => {
            const priceLabel = service.priceMinor == null ? ' · цена уточняется' : ` · ${formatMinor(service.priceMinor)}`;
            const cityLabel = location.city ? ` · ${location.city}` : '';
            return {
              value: String(service.mappingId),
              label: `${partner.partner.name} · ${location.locationName}${cityLabel} — ${service.name}${priceLabel}`,
              partner,
              location,
              service,
            };
          })
      ))
    ))
  ), [clinicPartnerAssignmentsQuery.data]);
  const [selectedPartnerServiceId, setSelectedPartnerServiceId] = useState('');
  const selectedPartnerChoice = clinicPartnerChoices.find(
    (choice: any) => choice.value === selectedPartnerServiceId,
  ) || null;
  const medicalLabRoleTokens = String(activeWorkspace?.roleKey || activeWorkspace?.role || '')
    .toLowerCase().split(',').map((value) => value.trim()).filter(Boolean);
  const queryClient = useQueryClient();
  const onboardingContextIdentity = buildRoleOnboardingContextIdentity({ userId: user?.id, workspace: activeWorkspace, effectiveRole, role: String(role || '') });
  const billingOrganizationId = String(activeWorkspace?.organizationId || '');
  // LABORATORY scopeId is the original Laboratory entity ID; organizationId is the canonical IAM ID.
  const laboratoryEntityId = String(activeWorkspace?.scopeId || '');
  const workspaceRoleScope = String(activeWorkspace?.roleKey || activeWorkspace?.role || '');
  const workspaceCacheScope = buildMedicalLabWorkspaceCacheScope(
    user?.id,
    billingOrganizationId,
    String(activeWorkspace?.scopeId || ''),
    String(context.branchId || ''),
    workspaceRoleScope,
  );
  const capabilitiesQuery = useQuery({
    queryKey: ['medical-lab-capabilities', workspaceCacheScope],
    queryFn: getMedicalLabCapabilities,
    enabled: isLaboratoryWorkspace,
  });
  const medicalLabCapabilities = capabilitiesQuery.data?.capabilities ?? [];
  const canReadFinance = medicalLabCapabilities.includes('finance.read');
  const canReadDirectIntakes = medicalLabCapabilities.includes('intake.read');
  const canManageDirectIntakes = medicalLabCapabilities.includes('intake.manage');
  const canManageFinance = medicalLabCapabilities.includes('finance.manage');
  const canReadOperations = medicalLabCapabilities.some((capability) =>
    ['specimen.collect', 'specimen.receive', 'order.process', 'order.cancel', 'result.write', 'result.verify', 'result.interpret', 'quality.perform'].includes(capability),
  );
  const financeQuery = useQuery({
    queryKey: ['medical-lab-finance', workspaceCacheScope],
    queryFn: getMedicalLabFinance,
    enabled: isLaboratoryWorkspace && canReadFinance,
  });
  const [payoutAmount, setPayoutAmount] = useState('');
  const payoutRequestKey = useRef<string | null>(null);
  const [validatorCandidateId, setValidatorCandidateId] = useState('');
  const [doctorCandidateId, setDoctorCandidateId] = useState('');
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeSection, setActiveSection] = useState<'operations' | 'finance'>(() =>
    searchParams.get('tab') === 'finance' || (!canReadOperations && canReadFinance) ? 'finance' : 'operations',
  );
  const selectSection = (section: 'operations' | 'finance') => {
    setActiveSection(section);
    const next = new URLSearchParams(searchParams);
    if (section === 'finance') next.set('tab', 'finance');
    else next.delete('tab');
    setSearchParams(next, { replace: true });
  };
  useEffect(() => {
    const availableSections = [
      ...(canReadOperations ? ['operations'] : []),
      ...(canReadFinance ? ['finance'] : []),
    ];
    const fallbackSection = canReadOperations ? 'operations' : canReadFinance ? 'finance' : 'operations';
    const requestedSection = searchParams.get('tab') === 'finance' ? 'finance' : null;
    const nextSection = resolveWorkspaceTab(requestedSection, availableSections, fallbackSection) as 'operations' | 'finance';
    setActiveSection(nextSection);

    const expectedTab = nextSection === 'finance' ? 'finance' : null;
    if (searchParams.get('tab') !== expectedTab) {
      const nextParams = new URLSearchParams(searchParams);
      if (expectedTab) nextParams.set('tab', expectedTab);
      else nextParams.delete('tab');
      setSearchParams(nextParams, { replace: true });
    }
  }, [workspaceCacheScope, searchParams, canReadOperations, canReadFinance, setSearchParams]);
  const payoutAmountMinor = parsePayoutAmountMinor(payoutAmount);
  const payoutMutation = useMutation({
    mutationFn: () => {
      const idempotencyKey = payoutRequestKey.current ?? (payoutRequestKey.current = crypto.randomUUID());
      return requestMedicalLabPayout(payoutAmount.trim(), idempotencyKey);
    },
    onSuccess: () => {
      payoutRequestKey.current = null;
      setPayoutAmount('');
      queryClient.invalidateQueries({ queryKey: ['medical-lab-finance', workspaceCacheScope] });
    },
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [specimenType, setSpecimenType] = useState('');
  useEffect(() => { setSelectedPartnerServiceId(''); }, [clinicBranchId]);
  const [interpretation, setInterpretation] = useState('');
  const [qualityNote, setQualityNote] = useState('');
  const [containerType, setContainerType] = useState('Вакуумная пробирка');
  const [specimenLocation, setSpecimenLocation] = useState('Приёмка');
  const [barcodeScan, setBarcodeScan] = useState('');
  const [scanNote, setScanNote] = useState('');
  const [resultDrafts, setResultDrafts] = useState<Record<string, string>>({});
  const [intakeCustomerName, setIntakeCustomerName] = useState('');
  const [intakeCustomerPhone, setIntakeCustomerPhone] = useState('');
  const [intakeTestId, setIntakeTestId] = useState('');
  const [intakeBranchId, setIntakeBranchId] = useState('');
  const [intakePrivacyAccepted, setIntakePrivacyAccepted] = useState(false);
  const [directPolicyDrafts, setDirectPolicyDrafts] = useState<Record<string, { directOrderingEnabled: boolean; prescriptionRequired: boolean; preparationInstructions: string }>>({});
  const [conversionIntakeId, setConversionIntakeId] = useState<string | null>(null);
  const [conversionSpecimenType, setConversionSpecimenType] = useState('');
  const [conversionIdentityVerified, setConversionIdentityVerified] = useState(false);
  const [conversionPreparationConfirmed, setConversionPreparationConfirmed] = useState(false);
  const [createdDirectPayment, setCreatedDirectPayment] = useState<MedicalLabPayment | null>(null);
  const [directRefundDrafts, setDirectRefundDrafts] = useState<Record<string, { reason: string; idempotencyKey: string }>>({});
  useEffect(() => {
    setSelectedId(null);
    setValidatorCandidateId('');
    setDoctorCandidateId('');
    setResultDrafts({});
    setInterpretation('');
    setQualityNote('');
    setBarcodeScan('');
    setScanNote('');
    setPayoutAmount('');
    setIntakeCustomerName('');
    setIntakeCustomerPhone('');
    setIntakeTestId('');
    setIntakeBranchId('');
    setIntakePrivacyAccepted(false);
    setDirectPolicyDrafts({});
    setConversionIntakeId(null);
    setConversionSpecimenType('');
    setConversionIdentityVerified(false);
    setConversionPreparationConfirmed(false);
    setCreatedDirectPayment(null);
  }, [workspaceCacheScope]);
  const [creating, setCreating] = useState(false);
  const listQuery = useQuery({ queryKey: ['medical-lab-orders', workspaceCacheScope, context.patientId, context.caseId], queryFn: () => listMedicalLabOrders({ patientId: context.patientId || undefined, caseId: context.caseId || undefined }), enabled: (isLaboratoryWorkspace && canReadOperations) || isClinicWorkspace });
  const detailQuery = useQuery({ queryKey: ['medical-lab-order', workspaceCacheScope, selectedId], queryFn: () => getMedicalLabOrder(selectedId!), enabled: ((isLaboratoryWorkspace && canReadOperations) || isClinicWorkspace) && !!selectedId });
  const directIntakeCatalogQuery = useQuery({ queryKey: ['medical-lab-direct-intake-catalog', workspaceCacheScope], queryFn: getMedicalLabDirectIntakeCatalog, enabled: isLaboratoryWorkspace && canReadDirectIntakes });
  const directIntakesQuery = useQuery({ queryKey: ['medical-lab-direct-intakes', workspaceCacheScope], queryFn: listMedicalLabDirectIntakes, enabled: isLaboratoryWorkspace && canReadDirectIntakes });
  const canConfigureDirectOrders = medicalLabCapabilities.includes('intake.configure');
  useEffect(() => {
    const tests = directIntakeCatalogQuery.data?.tests || [];
    if (!tests.length) return;
    setDirectPolicyDrafts((current) => {
      const next = { ...current };
      tests.forEach((test) => {
        if (!next[test.id]) next[test.id] = {
          directOrderingEnabled: test.directOrderingEnabled,
          prescriptionRequired: test.prescriptionRequired,
          preparationInstructions: test.preparationInstructions || '',
        };
      });
      return next;
    });
  }, [directIntakeCatalogQuery.data?.tests, workspaceCacheScope]);
  const canAssignOrders = medicalLabCapabilities.includes('order.assign');
  const validatorCandidatesQuery = useQuery({
    queryKey: ['medical-lab-assignment-candidates', workspaceCacheScope, 'validator'],
    queryFn: () => listMedicalLabAssignmentCandidates('validator'),
    enabled: isLaboratoryWorkspace && canAssignOrders && !!selectedId && detailQuery.data?.order.status === 'result_ready',
  });
  const doctorCandidatesQuery = useQuery({
    queryKey: ['medical-lab-assignment-candidates', workspaceCacheScope, 'doctor'],
    queryFn: () => listMedicalLabAssignmentCandidates('doctor'),
    enabled: isLaboratoryWorkspace && canAssignOrders && !!selectedId && detailQuery.data?.order.status === 'verified' && !detailQuery.data?.order.interpretation?.trim(),
  });
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['medical-lab-orders', workspaceCacheScope] });
    queryClient.invalidateQueries({ queryKey: ['medical-lab-finance', workspaceCacheScope] });
    queryClient.invalidateQueries({ queryKey: ['medical-lab-cash-register', workspaceCacheScope] });
    if (selectedId) queryClient.invalidateQueries({ queryKey: ['medical-lab-order', workspaceCacheScope, selectedId] });
  };

  const createDirectOrderPaymentMutation = useMutation({
    mutationFn: ({ orderId, amountMinor, title }: { orderId: string; amountMinor: string; title: string }) =>
      createPayment({
        amountMinor,
        refType: 'medical_lab_order',
        refId: orderId,
        meta: { title },
      }),
    onSuccess: (result: any, variables) => {
      const payment = result?.data?.payment || result?.data || result?.payment || result;
      setCreatedDirectPayment(payment);
      queryClient.invalidateQueries({ queryKey: ['medical-lab-order', workspaceCacheScope, variables.orderId] });
    },
    onError: (_error, variables) => {
      // A provider timeout returns a reserved payment id. Refetch the exact
      // order before enabling another invoice; the server deliberately keeps
      // the intent pending for operator reconciliation.
      queryClient.invalidateQueries({ queryKey: ['medical-lab-order', workspaceCacheScope, variables.orderId] });
      queryClient.invalidateQueries({ queryKey: ['medical-lab-orders', workspaceCacheScope] });
    },
  });
  const confirmDirectOrderPaymentMutation = useMutation({
    mutationFn: async () => {
      const paymentId = String(createdDirectPayment?.id || selected?.payment?.id || '');
      if (!paymentId) throw new Error('Не найден идентификатор платежа');
      return confirmPayment(paymentId);
    },
    onSuccess: (result: any) => {
      const payment = result?.data?.payment || result?.data || result?.payment || result;
      if (payment?.settled || payment?.status === 'paid') setCreatedDirectPayment(null);
      else if (payment?.id) setCreatedDirectPayment((current: any) => ({ ...(current || {}), ...payment }));
      refresh();
    },
  });

  const refreshDirectOrderPaymentMutation = useMutation({
    mutationFn: (paymentId: string) => getPayment(paymentId),
    onSuccess: (result: any) => {
      const payment = result?.data?.payment || result?.data || result?.payment || result;
      if (payment?.id) {
        setCreatedDirectPayment({
          id: String(payment.id),
          status: String(payment.status || 'pending'),
          amountMinor: String(payment.amountMinor ?? payment.amount ?? ''),
          qr: typeof payment.qr === 'string' ? payment.qr : payment.meta?.qr || null,
          externalId: payment.externalId || null,
          createdAt: payment.createdAt,
          providerStatus: payment.providerStatus || null,
          providerProvisioning: payment.providerProvisioning || payment.meta?.providerProvisioning || null,
        });
      }
      refresh();
    },
  });
  const refundDirectOrderPaymentMutation = useMutation({
    mutationFn: ({ paymentId, reason, idempotencyKey }: {
      paymentId: string; reason: string; idempotencyKey: string;
    }) => apiRequest(`/api/payments/${encodeURIComponent(paymentId)}/refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ reason }),
    }),
    onSuccess: (_result, variables) => {
      setDirectRefundDrafts((current) => {
        const next = { ...current };
        delete next[variables.paymentId];
        return next;
      });
      setCreatedDirectPayment(null);
      refresh();
    },
  });
  const assignmentMutation = useMutation({
    mutationFn: ({ id, role, assigneeUserId }: { id: string; role: MedicalLabAssignmentRole; assigneeUserId: string }) =>
      assignMedicalLabOrder(id, role, assigneeUserId),
    onSuccess: () => { setValidatorCandidateId(''); setDoctorCandidateId(''); refresh(); },
  });
  const revokeAssignmentMutation = useMutation({
    mutationFn: ({ id, assignmentId }: { id: string; assignmentId: string }) =>
      revokeMedicalLabOrderAssignment(id, assignmentId),
    onSuccess: refresh,
  });
  const statusMutation = useMutation({ mutationFn: ({ id, status }: { id: string; status: MedicalLabStatus }) => updateMedicalLabStatus(id, status), onSuccess: refresh });
  const verifyMutation = useMutation({ mutationFn: (id: string) => verifyMedicalLabOrder(id), onSuccess: () => { reportRoleOnboardingTaskVerified('lab.results', onboardingContextIdentity); refresh(); } });
  const interpretationMutation = useMutation({ mutationFn: ({ id, text }: { id: string; text: string }) => saveMedicalLabInterpretation(id, text, 'human'), onSuccess: () => { setInterpretation(''); refresh(); } });
  const resultMutation = useMutation({
    mutationFn: ({ id, results }: { id: string; results: Array<{ id: string; result: string }> }) => saveMedicalLabResults(id, results),
    onSuccess: refresh,
  });
  const qualityMutation = useMutation({
    mutationFn: ({ id, decision, note }: { id: string; decision: 'passed' | 'failed'; note?: string }) => performMedicalLabQualityControl(id, decision, note),
    onSuccess: () => { setQualityNote(''); refresh(); },
  });
  const specimenMutation = useMutation({
    mutationFn: ({ id, specimenType, containerType, location }: { id: string; specimenType?: string; containerType?: string; location?: string }) =>
      createMedicalLabSpecimen(id, { specimenType, containerType, location }),
    onSuccess: (specimen) => {
      setContainerType('Вакуумная пробирка');
      refresh();
      if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(specimen.accessionNumber).catch(() => undefined);
    },
  });
  const scanMutation = useMutation({
    mutationFn: ({ id, barcode, note }: { id: string; barcode: string; note?: string }) =>
      scanMedicalLabSpecimen(id, { barcode, action: 'received', location: specimenLocation, note }),
    onSuccess: () => { setBarcodeScan(''); setScanNote(''); refresh(); },
  });
  const aliquotMutation = useMutation({
    mutationFn: ({ id, specimenId }: { id: string; specimenId: string }) =>
      createMedicalLabAliquot(id, specimenId, { containerType: 'Пробирка аликвоты', location: specimenLocation }),
    onSuccess: refresh,
  });
  const refreshDirectIntakes = () => queryClient.invalidateQueries({ queryKey: ['medical-lab-direct-intakes', workspaceCacheScope] });
  const walkInIntakeMutation = useMutation({
    mutationFn: () => createMedicalLabWalkInIntake({
      customerName: intakeCustomerName.trim(),
      customerPhone: intakeCustomerPhone.trim(),
      testId: intakeTestId,
      branchId: intakeBranchId || directIntakeCatalogQuery.data?.defaultBranchId || undefined,
      privacyNoticeAccepted: true,
    }),
    onSuccess: () => {
      setIntakeCustomerName('');
      setIntakeCustomerPhone('');
      setIntakeTestId('');
      setIntakePrivacyAccepted(false);
      refreshDirectIntakes();
    },
  });
  const directIntakeStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: Exclude<MedicalLabDirectIntakeStatus, 'pending' | 'converted'> }) =>
      updateMedicalLabDirectIntakeStatus(id, status),
    onSuccess: refreshDirectIntakes,
  });
  const directPolicyMutation = useMutation({
    mutationFn: ({ testId, policy }: { testId: string; policy: { directOrderingEnabled: boolean; prescriptionRequired: boolean; preparationInstructions: string } }) =>
      configureMedicalLabDirectOrderingPolicy(testId, policy),
    onSuccess: (saved) => {
      setDirectPolicyDrafts((current) => ({ ...current, [saved.id]: {
        directOrderingEnabled: saved.directOrderingEnabled,
        prescriptionRequired: saved.prescriptionRequired,
        preparationInstructions: saved.preparationInstructions || '',
      } }));
      queryClient.invalidateQueries({ queryKey: ['medical-lab-direct-intake-catalog', workspaceCacheScope] });
    },
  });
  const directOrderConversionMutation = useMutation({
    mutationFn: ({ intakeId, specimenType, identityVerified, preparationConfirmed }: { intakeId: string; specimenType: string; identityVerified: true; preparationConfirmed: boolean }) =>
      convertMedicalLabDirectIntake(intakeId, { specimenType, identityVerified, preparationConfirmed }),
    onSuccess: (order) => {
      reportRoleOnboardingTaskVerified('lab.direct-channel', onboardingContextIdentity);
      setConversionIntakeId(null);
      setConversionSpecimenType('');
      setConversionIdentityVerified(false);
      setConversionPreparationConfirmed(false);
      setCreatedDirectPayment(null);
      setSelectedId(order.id);
      refreshDirectIntakes();
      refresh();
    },
  });
  const createMutation = useMutation({
    mutationFn: () => {
      if (!selectedPartnerChoice || !clinicBranchId) {
        throw new Error('Выберите филиал клиники, лабораторию и опубликованный анализ.');
      }
      if (!context.patientId && !context.caseId) {
        throw new Error('Откройте направление из карточки пациента или клинического кейса.');
      }
      return createMedicalLabOrder({
        patientId: context.patientId || undefined,
        treatmentCaseId: context.caseId || undefined,
        clinicBranchId,
        labId: String(selectedPartnerChoice.partner.partner.legacyId),
        partnerConnectionId: String(selectedPartnerChoice.partner.connectionId),
        partnerWorkLocationId: String(selectedPartnerChoice.location.locationId),
        partnerServiceMappingId: String(selectedPartnerChoice.service.mappingId),
        category: String(selectedPartnerChoice.service.category || ''),
        studyType: String(selectedPartnerChoice.service.name || ''),
        specimenType: specimenType.trim() || undefined,
      });
    },
    onSuccess: (order) => {
      setSelectedId(order.id);
      setSpecimenType('');
      setSelectedPartnerServiceId('');
      setCreating(false);
      refresh();
    },
  });
  const orders = listQuery.data ?? EMPTY_ORDERS;
  const selected = detailQuery.data;
  const capabilities = selected?.capabilities || [];
  const hasCapability = (capability: string) => capabilities.includes(capability);
  const hasActiveAssignment = (role: MedicalLabAssignmentRole) =>
    (selected?.assignments || []).some((assignment) =>
      assignment.assignmentRole === role && assignment.assigneeUserId === user?.id,
    );
  const activeLabScope = selected?.isLaboratoryWorkspace ?? isLaboratoryWorkspace;

  const directOrder = Boolean(selected?.order && !selected.order.clinicId
    && selected.order.source && selected.order.source !== 'CLINIC_REFERRAL' && activeLabScope);
  const directOrderAmountMinor = useMemo(() => {
    if (!selected?.tests?.length || selected.tests.some((test) => test.priceMinor === null || test.priceMinor === undefined)) return null;
    try {
      return selected.tests.reduce((sum, test) => sum + BigInt(String(test.priceMinor)), 0n).toString();
    } catch {
      return null;
    }
  }, [selected?.tests]);
  const directOrderTitle = selected?.tests?.map((test) => test.name).filter(Boolean).join(', ') || 'Лабораторное исследование';
  const displayedDirectPayment = createdDirectPayment || selected?.payment || null;
  const qualityControl = selected?.order?.metadata && typeof selected.order.metadata === 'object'
    ? (selected.order.metadata as Record<string, any>).qualityControl
    : null;
  useEffect(() => {
    if (!selected) return;
    setResultDrafts(Object.fromEntries(selected.tests.map((test) => [test.id, test.result ?? test.resultText ?? ''])));
    setInterpretation(selected.order.interpretation || '');
  }, [selected]);
  const counts = useMemo(() => orders.reduce<Record<string, number>>((acc, item) => { acc[item.status] = (acc[item.status] || 0) + 1; return acc; }, {}), [orders]);
  const availableBalanceMinor = financeQuery.data ? BigInt(financeQuery.data.availableBalanceMinor || '0') : 0n;
  const currentNext = selected?.order.status
    ? (selected.order.accessionRequired && (selected.order.status === 'ordered' || selected.order.status === 'sample_collected')
      ? undefined
      : NEXT[selected.order.status])
    : undefined;
  const currentNextCapability = selected?.order.status === 'ordered' ? 'specimen.collect'
    : selected?.order.status === 'sample_collected' ? 'specimen.receive'
      : selected?.order.status === 'received' ? 'order.process' : null;
  const canAdvanceCurrentStage = Boolean(currentNext && currentNextCapability
    && (!activeLabScope || hasCapability(currentNextCapability)));
  const roleGuide = resolveMedicalLabRoleGuide(
    activeWorkspace?.roleKey || activeWorkspace?.role,
    canReadFinance,
  );
  const isFinanceRole = roleGuide.kind === 'finance';
  const queueViews = isLaboratoryWorkspace
    ? resolveMedicalLabQueueViews(activeWorkspace?.roleKey || activeWorkspace?.role, medicalLabCapabilities)
    : [];
  const defaultQueue = resolveMedicalLabDefaultQueue(activeWorkspace?.roleKey || activeWorkspace?.role, queueViews);
  const requestedQueueId = searchParams.get('queue');
  const activeQueue = resolveMedicalLabQueueSelection(requestedQueueId, queueViews, defaultQueue?.id);
  const visibleOrders = filterMedicalLabOrdersByQueue(orders, activeQueue, user?.id);
  const selectQueue = (queueId: string) => {
    if (!queueViews.some((view) => view.id === queueId)) return;
    setSelectedId(null);
    const next = new URLSearchParams(searchParams);
    next.delete('tab');
    next.set('queue', queueId);
    setSearchParams(next);
  };

  // Queue deep links are presentation-only. A stale or unauthorized value is
  // replaced with the active membership's safe default; API capabilities still
  // authorize every order read and mutation independently.
  useEffect(() => {
    if (!isLaboratoryWorkspace || capabilitiesQuery.isPending || !requestedQueueId) return;
    const safeQueueId = activeQueue?.id || null;
    if (requestedQueueId === safeQueueId) return;
    const next = new URLSearchParams(searchParams);
    if (safeQueueId) next.set('queue', safeQueueId);
    else next.delete('queue');
    setSearchParams(next, { replace: true });
  }, [isLaboratoryWorkspace, capabilitiesQuery.isPending, requestedQueueId, activeQueue?.id, searchParams, setSearchParams]);

  useEffect(() => {
    setSelectedId(null);
  }, [activeQueue?.id, workspaceCacheScope]);

  if (listQuery.isError) return <QueryError error={listQuery.error as Error} onRetry={() => listQuery.refetch()} />;
  return (
    <div data-onboarding="medical-lab-workspace" className="mx-auto w-full max-w-[1680px] min-w-0 space-y-5 overflow-x-hidden p-3 sm:p-5 xl:p-6">
      <PageHeader
        eyebrow="ПАРТНЁРСКИЙ КАБИНЕТ · МЕДИЦИНСКАЯ ЛАБОРАТОРИЯ"
        title="Медицинская лаборатория"
        subtitle="Направление → биоматериал → исследование → результат → верификация → клиническая интерпретация"
        icon={<FlaskConical size={20} />}
        actions={activeWorkspace?.name ? (
          <Badge variant="outline" className="max-w-[240px] whitespace-normal break-words leading-4">
            {activeWorkspace.name}
          </Badge>
        ) : undefined}
      />
      {isLaboratoryWorkspace && (
        <WorkspaceRoleStart
          compact
          roleLabel={roleGuide.role}
          heading={roleGuide.heading}
          description={roleGuide.description}
          steps={roleGuide.steps}
        />
      )}
      {isLaboratoryWorkspace && activeSection === 'operations' && canReadDirectIntakes && (
        <section id="medical-lab-direct-intake" data-onboarding="medical-lab-direct-intakes" aria-label="Прямой приём лаборатории" className="space-y-3">
          <WorkflowCoachCard
            topic="medicalLabDirect"
            title="Прямое обращение клиента — ещё не заказ на анализ"
            summary="Walk-in обращение позволяет лаборатории получать клиентов напрямую, но не отменяет проверку медицинских требований к конкретному тесту."
            steps={[
              { title: "Зарегистрируйте обращение", detail: "Проверьте контакт, выбранный анализ и филиал. На этом этапе создаётся обращение, а не разрешение на проведение исследования." },
              { title: "Проверьте правила выбранного теста", detail: "Убедитесь, что прямой заказ включён для этого анализа и что не требуется назначение врача. Если назначение обязательно, остановите конвертацию и запросите документ." },
              { title: "Свяжитесь с клиентом и уточните подготовку", detail: "После фактического контакта проверьте подготовку, идентификацию и пригодность обращения. Не переводите запись в заказ только ради закрытия очереди." },
              { title: "Создайте заказ и свяжите образец", detail: "При подтверждённой допустимости укажите тип биоматериала, оформите заказ и проследите, чтобы каждый образец был связан именно с ним." },
            ]}
            warning="PENDING → CONTACTED → CONVERTED — разные состояния. Прямое обращение и согласие на связь не заменяют врачебное назначение, когда оно требуется."
          />
          <Card className="space-y-4 rounded-2xl border border-bdr-subtle bg-surface-raised p-4 shadow-elev-1 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-txt-primary">Прямые обращения клиентов</div>
                <p className="mt-1 text-xs text-txt-muted">Отдельная очередь лаборатории для клиентов без направления из клиники. Канал: приём на стойке (WALK_IN).</p>
              </div>
              <Badge>{(directIntakesQuery.data || []).length} обращений</Badge>
            </div>
            <div className="rounded-lg border border-bdr-subtle bg-surface-2 p-3 text-xs text-txt-secondary">
              Регистрация обращения не создаёт медицинское направление и не разрешает проведение анализа. Перед оформлением заказа сотрудник обязан проверить требования к назначению врача, подготовке и клинической допустимости выбранного теста.
            </div>
            {canManageDirectIntakes && (
              <div className="grid gap-3 md:grid-cols-2">
                <label className="space-y-1 text-xs text-txt-secondary">
                  <span>ФИО клиента</span>
                  <input value={intakeCustomerName} onChange={(event) => setIntakeCustomerName(event.target.value)} maxLength={120} autoComplete="name" className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" placeholder="Имя и фамилия" />
                </label>
                <label className="space-y-1 text-xs text-txt-secondary">
                  <span>Телефон для связи</span>
                  <input value={intakeCustomerPhone} onChange={(event) => setIntakeCustomerPhone(event.target.value)} maxLength={24} type="tel" autoComplete="tel" className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" placeholder="+7 7xx xxx xx xx" />
                </label>
                <label className="space-y-1 text-xs text-txt-secondary">
                  <span>Тест из активного каталога</span>
                  <select value={intakeTestId} onChange={(event) => setIntakeTestId(event.target.value)} className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary">
                    <option value="">Выберите анализ</option>
                    {(directIntakeCatalogQuery.data?.tests || []).map((test) => (
                      <option key={test.id} value={test.id}>{test.name} · {formatMinor(test.priceMinor)}</option>
                    ))}
                  </select>
                </label>
                {(directIntakeCatalogQuery.data?.branches || []).length > 1 && (
                  <label className="space-y-1 text-xs text-txt-secondary">
                    <span>Филиал</span>
                    <select value={intakeBranchId || directIntakeCatalogQuery.data?.defaultBranchId || ''} onChange={(event) => setIntakeBranchId(event.target.value)} className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary">
                      <option value="">Выберите филиал</option>
                      {(directIntakeCatalogQuery.data?.branches || []).map((branch) => (
                        <option key={branch.id} value={branch.id}>{branch.name}{branch.isDefault ? ' · основной' : ''}</option>
                      ))}
                    </select>
                  </label>
                )}
                {(directIntakeCatalogQuery.data?.branches || []).length === 0 && !directIntakeCatalogQuery.isPending && (
                  <p className="text-xs text-error">Нет активного филиала. Создайте филиал в настройках организации перед регистрацией обращений.</p>
                )}
                <label className="flex min-h-11 items-center gap-3 text-xs text-txt-secondary md:col-span-2">
                  <input type="checkbox" checked={intakePrivacyAccepted} onChange={(event) => setIntakePrivacyAccepted(event.target.checked)} className="h-9 w-9 min-h-9 min-w-9 shrink-0" />
                  <span className="min-w-0 leading-6">Клиент уведомлён об обработке контактных данных. <a href="/privacy" className="inline-flex min-h-9 min-w-9 items-center justify-center rounded px-1 underline">Политика конфиденциальности</a>.</span>
                </label>
                <div className="md:col-span-2">
                  <Button
                    disabled={!intakeCustomerName.trim() || !intakeCustomerPhone.trim() || !intakeTestId || !intakePrivacyAccepted
                      || walkInIntakeMutation.isPending
                      || !(intakeBranchId || directIntakeCatalogQuery.data?.defaultBranchId)}
                    onClick={() => walkInIntakeMutation.mutate()}
                  >
                    {walkInIntakeMutation.isPending ? 'Регистрируем…' : 'Зарегистрировать прямое обращение'}
                  </Button>
                  {walkInIntakeMutation.isError && <p role="alert" className="mt-2 text-xs text-error">{walkInIntakeMutation.error instanceof Error ? walkInIntakeMutation.error.message : 'Не удалось зарегистрировать обращение.'}</p>}
                  {directIntakeCatalogQuery.isError && <p role="alert" className="mt-2 text-xs text-error">Не удалось загрузить каталог услуг и филиалы лаборатории.</p>}
                </div>
              </div>
            )}
            {canConfigureDirectOrders && (
              <div className="border-t border-bdr-subtle pt-3 space-y-3">
                <div>
                  <div className="text-xs font-semibold text-txt-secondary">Правила самостоятельного заказа по анализам</div>
                  <p className="mt-1 text-xs text-txt-muted">По умолчанию самостоятельный заказ запрещён. Включайте его только для анализов, для которых не требуется назначение врача и это подтверждено правилами лаборатории.</p>
                </div>
                {(directIntakeCatalogQuery.data?.tests || []).map((test) => {
                  const draft = directPolicyDrafts[test.id] || {
                    directOrderingEnabled: test.directOrderingEnabled,
                    prescriptionRequired: test.prescriptionRequired,
                    preparationInstructions: test.preparationInstructions || '',
                  };
                  return (
                    <div key={test.id} className="rounded-lg border border-bdr-subtle p-3 space-y-2">
                      <div className="text-sm font-medium text-txt-primary">{test.name}</div>
                      <div className="flex flex-wrap gap-4 text-xs text-txt-secondary">
                        <label className="flex items-center gap-2">
                          <input type="checkbox" checked={draft.prescriptionRequired} onChange={(event) => setDirectPolicyDrafts((current) => ({ ...current, [test.id]: { ...draft, prescriptionRequired: event.target.checked } }))} />
                          Требуется назначение врача
                        </label>
                        <label className="flex items-center gap-2">
                          <input type="checkbox" checked={draft.directOrderingEnabled} onChange={(event) => setDirectPolicyDrafts((current) => ({ ...current, [test.id]: { ...draft, directOrderingEnabled: event.target.checked } }))} />
                          Разрешить самостоятельный заказ
                        </label>
                      </div>
                      <label className="block space-y-1 text-xs text-txt-secondary">
                        <span>Инструкция по подготовке клиента</span>
                        <textarea value={draft.preparationInstructions} maxLength={1500} onChange={(event) => setDirectPolicyDrafts((current) => ({ ...current, [test.id]: { ...draft, preparationInstructions: event.target.value } }))} className="min-h-16 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 py-2 text-sm text-txt-primary" placeholder="Например, натощак 8 часов. Оставьте пустым, если подготовка не нужна." />
                      </label>
                      <Button size="sm" disabled={directPolicyMutation.isPending || (draft.directOrderingEnabled && draft.prescriptionRequired)} onClick={() => directPolicyMutation.mutate({ testId: test.id, policy: draft })}>Сохранить правила анализа</Button>
                      {draft.directOrderingEnabled && draft.prescriptionRequired && <p className="text-xs text-error">Нельзя разрешить самостоятельный заказ, пока требуется назначение врача.</p>}
                    </div>
                  );
                })}
                {directPolicyMutation.isError && <p role="alert" className="text-xs text-error">{directPolicyMutation.error instanceof Error ? directPolicyMutation.error.message : 'Не удалось сохранить политику анализа.'}</p>}
              </div>
            )}
            <div className="border-t border-bdr-subtle pt-3">
              <div className="mb-2 text-xs font-semibold text-txt-secondary">Очередь обращений</div>
              {directIntakesQuery.isPending ? (
                <p className="text-xs text-txt-muted">Загружаем обращения…</p>
              ) : directIntakesQuery.isError ? (
                <p role="alert" className="text-xs text-error">Не удалось загрузить очередь прямых обращений.</p>
              ) : (directIntakesQuery.data || []).length === 0 ? (
                <p className="text-xs text-txt-muted">Пока нет обращений, зарегистрированных напрямую в лаборатории.</p>
              ) : (
                <div className="space-y-2">
                  {(directIntakesQuery.data || []).map((intake) => {
                    const directEligible = intake.directOrderingEnabled === true && intake.prescriptionRequired === false;
                    const preparationRequired = Boolean(intake.preparationInstructions?.trim());
                    const isConverting = conversionIntakeId === intake.id;
                    return (
                      <div key={intake.id} className="rounded-xl border border-bdr-subtle p-3 space-y-3">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-medium text-txt-primary">{intake.customerName}</span>
                              <Badge variant={intake.status === 'contacted' || intake.status === 'converted' ? 'success' : intake.status === 'pending' ? 'warning' : 'error'}>
                                {intake.status === 'pending' ? 'Новое' : intake.status === 'contacted' ? 'Связались' : intake.status === 'converted' ? 'Заказ оформлен' : intake.status === 'rejected' ? 'Отклонено' : 'Отменено'}
                              </Badge>
                            </div>
                            <div className="mt-1 text-xs text-txt-muted">{intake.customerPhone} · {intake.testNameSnapshot}</div>
                            <div className="mt-1 text-xs text-txt-muted">{intake.branchName || 'Филиал'} · {formatMinor(intake.priceMinorSnapshot || '0')} · {new Date(intake.createdAt).toLocaleString('ru-RU')}</div>
                          </div>
                          {canManageDirectIntakes && intake.status === 'pending' && (
                            <div className="flex shrink-0 flex-wrap gap-2">
                              <Button size="sm" disabled={directIntakeStatusMutation.isPending} onClick={() => directIntakeStatusMutation.mutate({ id: intake.id, status: 'contacted' })}>Связались</Button>
                              <Button size="sm" variant="outline" disabled={directIntakeStatusMutation.isPending} onClick={() => directIntakeStatusMutation.mutate({ id: intake.id, status: 'rejected' })}>Отклонить</Button>
                            </div>
                          )}
                          {canManageDirectIntakes && intake.status === 'contacted' && directEligible && (
                            <Button size="sm" onClick={() => {
                              setConversionIntakeId(isConverting ? null : intake.id);
                              setConversionSpecimenType('');
                              setConversionIdentityVerified(false);
                              setConversionPreparationConfirmed(false);
                            }}>Оформить заказ</Button>
                          )}
                          {canManageDirectIntakes && intake.status === 'contacted' && !directEligible && (
                            <span className="text-xs text-txt-muted">Самостоятельный заказ закрыт: требуется назначение врача или настройка владельца лаборатории.</span>
                          )}
                          {intake.status === 'converted' && intake.convertedOrderId && (
                            <Button size="sm" variant="outline" onClick={() => { setCreatedDirectPayment(null); setSelectedId(intake.convertedOrderId!); }}>Открыть заказ</Button>
                          )}
                        </div>
                        {isConverting && directEligible && (
                          <div className="rounded-lg bg-surface-2 p-3 space-y-3">
                            {preparationRequired && (
                              <div className="text-xs text-txt-secondary">
                                <div className="font-semibold">Подготовка</div>
                                <p className="mt-1">{intake.preparationInstructions}</p>
                              </div>
                            )}
                            <label className="block space-y-1 text-xs text-txt-secondary">
                              <span>Тип биоматериала</span>
                              <input value={conversionSpecimenType} maxLength={120} onChange={(event) => setConversionSpecimenType(event.target.value)} className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" placeholder="Например, венозная кровь" />
                            </label>
                            <label className="flex items-start gap-2 text-xs text-txt-secondary">
                              <input type="checkbox" checked={conversionIdentityVerified} onChange={(event) => setConversionIdentityVerified(event.target.checked)} className="mt-0.5 h-4 w-4" />
                              Личность клиента сверена сотрудником с документом. Реквизиты документа в приложении не сохраняются.
                            </label>
                            {preparationRequired && (
                              <label className="flex items-start gap-2 text-xs text-txt-secondary">
                                <input type="checkbox" checked={conversionPreparationConfirmed} onChange={(event) => setConversionPreparationConfirmed(event.target.checked)} className="mt-0.5 h-4 w-4" />
                                Клиент ознакомлен с требованиями подготовки.
                              </label>
                            )}
                            <Button size="sm" disabled={!conversionSpecimenType.trim() || !conversionIdentityVerified || (preparationRequired && !conversionPreparationConfirmed) || directOrderConversionMutation.isPending} onClick={() => directOrderConversionMutation.mutate({
                              intakeId: intake.id, specimenType: conversionSpecimenType.trim(),
                              identityVerified: true, preparationConfirmed: conversionPreparationConfirmed,
                            })}>{directOrderConversionMutation.isPending ? 'Оформляем…' : 'Подтвердить и создать заказ'}</Button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              {directIntakeStatusMutation.isError && <p role="alert" className="mt-2 text-xs text-error">{directIntakeStatusMutation.error instanceof Error ? directIntakeStatusMutation.error.message : 'Не удалось изменить статус обращения.'}</p>}
              {directOrderConversionMutation.isError && <p role="alert" className="mt-2 text-xs text-error">{directOrderConversionMutation.error instanceof Error ? directOrderConversionMutation.error.message : 'Не удалось оформить заказ.'}</p>}
            </div>
          </Card>
        </section>
      )}
      {isLaboratoryWorkspace && canReadOperations && activeSection === 'operations' && queueViews.length > 0 && (
        <div role="group" aria-label="Рабочие очереди медицинской лаборатории" className="flex flex-wrap gap-2">
          {queueViews.map((view) => {
            const count = filterMedicalLabOrdersByQueue(orders, view, user?.id).length;
            return (
              <Button
                key={view.id}
                id={`medical-lab-queue-${view.id}`}
                aria-pressed={activeQueue?.id === view.id}
                variant={activeQueue?.id === view.id ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => selectQueue(view.id)}
              >
                {view.label}
                <span className="ml-2 rounded-full bg-surface-3 px-1.5 py-0.5 text-[10px] tabular-nums">{count}</span>
              </Button>
            );
          })}
        </div>
      )}
      {(!isLaboratoryWorkspace || (canReadOperations && activeSection === 'operations')) && (
        <section id="medical-lab-operations-panel" aria-label="Операции и образцы" tabIndex={0} className="space-y-6">
      {isLaboratoryWorkspace && (
        <WorkflowCoachCard
          topic="medicalLabRelease"
          title="Результат лаборатории: готовность, QC и независимая валидация"
          summary="Сохранённый результат не должен автоматически становиться выданным. Между вводом данных и передачей есть обязательные контрольные точки."
          steps={[
            { title: "Убедитесь, что образец принят", detail: "Сверьте маркировку, материал и заказ. При несоответствии или проблеме с образцом остановите обработку и используйте предусмотренный маршрут уточнения или повторного забора." },
            { title: "Выполните исследование и QC", detail: "Внесите результат и завершите контроль качества. При отклонении укажите причину и верните материал на повторное исследование по установленной процедуре." },
            { title: "Передайте результат валидатору", detail: "Уполномоченный валидатор независимо сверяет полноту и согласованность результата. Технический исполнитель не должен выпускать результат без нужной роли и назначения." },
            { title: "Выпустите и передайте проверенный результат", detail: "После успешной валидации выполните предусмотренный выпуск. Врачебная интерпретация, если она нужна, остаётся отдельным этапом." },
          ]}
          warning="RESULT_READY не равно VERIFIED. Не выпускайте результат до QC и независимой проверки уполномоченным сотрудником."
        />
      )}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 xl:grid-cols-6">
        {([
          { id: 'ordered', label: 'Направлено', icon: <Activity size={16} />, tone: 'info' },
          { id: 'sample_collected', label: 'Материал', icon: <TestTube2 size={16} />, tone: 'warning' },
          { id: 'processing', label: 'В работе', icon: <FlaskConical size={16} />, tone: 'gold' },
          { id: 'result_ready', label: 'Результаты', icon: <Clock3 size={16} />, tone: 'info' },
          { id: 'verified', label: 'Проверено', icon: <ShieldCheck size={16} />, tone: 'success' },
          { id: 'cancelled', label: 'Отменено', icon: <XCircle size={16} />, tone: 'error' },
        ] as Array<{ id: string; label: string; icon: React.ReactNode; tone: StatTone }>).map((metric) => (
          <StatCard
            key={metric.id}
            label={metric.label}
            value={counts[metric.id] || 0}
            icon={metric.icon}
            tone={metric.tone}
            className="h-full"
          />
        ))}
      </div>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
        <Card data-onboarding="medical-lab-orders" className="overflow-hidden rounded-2xl border border-bdr-subtle bg-surface-raised shadow-elev-1">
          <div className="flex items-center justify-between gap-3 border-b border-bdr-subtle px-5 py-4"><div className="min-w-0"><div className="text-sm font-semibold text-txt-primary">{activeQueue && activeQueue.id !== 'all' ? activeQueue.label : 'Поток исследований'}</div><div className="text-xs text-txt-muted">{listQuery.isLoading ? 'Загружаем направления…' : visibleOrders.length === orders.length ? orders.length : `${visibleOrders.length} из ${orders.length}`} направлений в текущем контексте</div></div>{isClinicWorkspace && <Button className="min-h-11 shrink-0" onClick={() => setCreating((v) => !v)}><Plus className="mr-2 h-4 w-4" />Новое направление</Button>}</div>
          {creating && isClinicWorkspace && <div className="border-b border-bdr-subtle bg-surface-2 p-5 space-y-3">
            <div className="grid gap-3 md:grid-cols-2">
              <label className="space-y-1 text-xs text-txt-secondary">
                <span>Филиал клиники</span>
                <select value={clinicBranchId} onChange={(event) => setClinicBranchId(event.target.value)} disabled={clinicBranchesQuery.isLoading} className="min-h-11 w-full rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary">
                  <option value="">Выберите филиал</option>
                  {clinicBranchOptions.map((branch: any) => <option key={branch.id} value={branch.id}>{branch.name}{branch.city ? ` · ${branch.city}` : ''}</option>)}
                </select>
              </label>
              <label className="space-y-1 text-xs text-txt-secondary">
                <span>Лаборатория и опубликованный анализ</span>
                <select value={selectedPartnerServiceId} onChange={(event) => setSelectedPartnerServiceId(event.target.value)} disabled={!clinicBranchId || clinicPartnerAssignmentsQuery.isLoading} className="min-h-11 w-full rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary">
                  <option value="">Выберите партнёра и анализ</option>
                  {clinicPartnerChoices.map((choice: any) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
                </select>
              </label>
              <label className="space-y-1 text-xs text-txt-secondary md:col-span-2">
                <span>Тип биоматериала</span>
                <input value={specimenType} onChange={(event) => setSpecimenType(event.target.value)} maxLength={120} placeholder="Например, венозная кровь" className="min-h-11 w-full rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" />
              </label>
            </div>
            {clinicBranchesQuery.isError && <p role="alert" className="text-xs text-status-danger">Не удалось загрузить филиалы клиники. Повторите загрузку или проверьте доступ.</p>}
            {!clinicBranchesQuery.isLoading && clinicBranchOptions.length === 0 && <p className="text-xs text-txt-muted">У клиники нет доступных активных филиалов. Создайте или активируйте филиал, прежде чем оформлять направление.</p>}
            {clinicPartnerAssignmentsQuery.isLoading && clinicBranchId && <p role="status" className="text-xs text-txt-muted">Проверяем подтверждённые связи, рабочие точки и опубликованные анализы…</p>}
            {clinicPartnerAssignmentsQuery.isError && <p role="alert" className="text-xs text-status-danger">Не удалось загрузить согласованные услуги партнёров.</p>}
            {!clinicPartnerAssignmentsQuery.isLoading && clinicBranchId && clinicPartnerChoices.length === 0 && <p className="text-xs text-txt-muted">Для выбранного филиала пока нет активных медицинских лабораторий с опубликованными и согласованными услугами.</p>}
            {!context.patientId && !context.caseId && <p className="text-xs text-status-warning">Откройте этот раздел из карточки пациента или клинического кейса, чтобы привязать направление к медицинской записи.</p>}
            {selectedPartnerChoice && <p className="text-xs text-txt-secondary">Зафиксируем согласованную цену: {selectedPartnerChoice.service.priceMinor == null ? 'по действующему тарифу лаборатории' : formatMinor(selectedPartnerChoice.service.priceMinor)}. Снимок партнёрского соглашения сохранится в направлении.</p>}
            <div className="flex justify-end">
              <Button disabled={!clinicBranchId || !selectedPartnerChoice || (!context.patientId && !context.caseId) || createMutation.isPending} onClick={() => createMutation.mutate()}>Создать направление</Button>
            </div>
          </div>}
          <div className="divide-y divide-bdr-subtle">
            {listQuery.isLoading ? (
              <div
                role="status"
                aria-label="Загрузка направлений медицинской лаборатории"
                aria-busy="true"
                className="space-y-2 p-4"
              >
                <ListSkeleton count={4} />
              </div>
            ) : visibleOrders.length === 0 ? (
              <EmptyState
                icon={<TestTube2 size={22} />}
                title={orders.length === 0 ? 'Нет направлений' : 'В этой очереди пока нет задач'}
                description={orders.length === 0
                  ? 'Создайте направление из текущего пациента или клинического кейса.'
                  : 'На этом этапе сейчас нет направлений. Выберите другую разрешённую очередь или вернитесь позже.'}
                action={!isLaboratoryWorkspace && orders.length === 0 ? <Button size="sm" onClick={() => setCreating(true)}><Plus className="mr-2 h-4 w-4" />Создать направление</Button> : undefined}
                className="py-10"
              />
            ) : null}
            {!listQuery.isLoading && visibleOrders.map((order) => <button key={order.id} type="button" aria-pressed={selectedId === order.id} onClick={() => { setCreatedDirectPayment(null); setSelectedId(order.id); setValidatorCandidateId(''); setDoctorCandidateId(''); }} className={`group w-full px-4 py-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-dv-gold/50 sm:px-5 ${selectedId === order.id ? 'bg-dv-gold/8 ring-1 ring-inset ring-dv-gold/20' : 'hover:bg-surface-2/70'}`}><div className="flex items-start justify-between gap-4"><div className="min-w-0"><div className="truncate text-sm font-medium text-txt-primary">{order.specimenType || 'Биоматериал не указан'}</div><div className="mt-1 text-xs text-txt-muted">{order.patientId ? `Пациент ${order.patientId.slice(0, 8)}` : 'Без пациента'}{order.treatmentCaseId ? ` · Кейс ${order.treatmentCaseId.slice(0, 8)}` : ''}</div></div><Badge>{statusLabel[order.status] || order.status}</Badge></div><div className="mt-3 flex gap-1">{STAGES.map((stage) => <span key={stage.id} className={`h-1.5 flex-1 rounded-full ${STAGES.findIndex((s) => s.id === order.status) >= STAGES.findIndex((s) => s.id === stage.id) ? 'bg-dv-gold' : 'bg-surface-3'}`} />)}</div></button>)}
          </div>
        </Card>
        <div className="space-y-4">
          {selected ? <>
            <Card className="rounded-2xl border border-bdr-subtle bg-surface-raised p-4 shadow-elev-1 sm:p-5"><div className="flex items-start justify-between gap-3"><div><div className="text-xs font-semibold uppercase tracking-[0.1em] text-txt-muted">Направление</div><div className="mt-1 font-semibold text-txt-primary">{selected.order.id}</div></div><Badge>{statusLabel[selected.order.status]}</Badge></div><div className="mt-5 grid grid-cols-2 gap-3 text-xs"><div><div className="text-txt-muted">{selected.order.source && selected.order.source !== 'CLINIC_REFERRAL' ? 'Клиент (прямой заказ)' : 'Пациент'}</div><div className="mt-1 text-txt-primary">{selected.order.source && selected.order.source !== 'CLINIC_REFERRAL' ? [selected.order.directCustomerName, selected.order.directCustomerPhone].filter(Boolean).join(' · ') : (selected.order.patientId || '—')}</div></div><div><div className="text-txt-muted">Case</div><div className="mt-1 text-txt-primary">{selected.order.treatmentCaseId || '—'}</div></div></div>{canAdvanceCurrentStage && currentNext && <Button className="mt-5 w-full" disabled={statusMutation.isPending} onClick={() => statusMutation.mutate({ id: selected.order.id, status: currentNext })}>{statusLabel[currentNext]} <span className="ml-auto">→</span></Button>}{selected.order.status === 'result_ready' && qualityControl?.decision && <div className="mt-3 rounded-lg border border-bdr-subtle bg-surface-2 p-3 text-xs text-txt-secondary">Контроль качества: <strong>{qualityControl.decision === 'passed' ? 'Пройден' : 'Отклонён'}</strong>{qualityControl.note ? ` · ${qualityControl.note}` : ''}</div>}
              {selected.order.status === 'result_ready' && hasCapability('quality.perform') && !qualityControl?.performedAt && <div className="mt-3 space-y-2"><textarea value={qualityNote} onChange={(e) => setQualityNote(e.target.value)} placeholder="Комментарий по контролю качества (обязателен при отклонении)" className="min-h-16 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 py-2 text-sm text-txt-primary" /><div className="grid grid-cols-2 gap-2"><Button className="w-full" disabled={qualityMutation.isPending} onClick={() => qualityMutation.mutate({ id: selected.order.id, decision: 'passed', note: qualityNote.trim() || undefined })}><ShieldCheck className="mr-2 h-4 w-4" />Проверка качества пройдена</Button><Button className="w-full" variant="outline" disabled={qualityMutation.isPending || !qualityNote.trim()} onClick={() => qualityMutation.mutate({ id: selected.order.id, decision: 'failed', note: qualityNote.trim() })}><XCircle className="mr-2 h-4 w-4" />Отклонить проверку качества</Button></div></div>}
              {selected.order.status === 'result_ready' && qualityControl?.decision === 'failed' && hasCapability('order.process') && <Button className="mt-2 w-full" variant="outline" disabled={statusMutation.isPending} onClick={() => statusMutation.mutate({ id: selected.order.id, status: 'processing' })}>Вернуть на повторное исследование</Button>}
              {selected.order.status === 'result_ready' && qualityControl?.decision === 'passed' && hasCapability('result.verify') && hasActiveAssignment('validator') && <Button className="mt-2 w-full" variant="outline" disabled={verifyMutation.isPending} onClick={() => verifyMutation.mutate(selected.order.id)}><CheckCircle2 className="mr-2 h-4 w-4" />Независимо выпустить результат</Button>}

              {directOrder && canManageFinance && (
                <Card className="border-bdr-subtle bg-surface-1 p-5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-txt-primary">Оплата прямого заказа</div>
                      <p className="mt-1 text-xs text-txt-muted">Сумма берётся из сохранённых цен заказа; клиент и лаборатория не могут изменить её в платёжном запросе.</p>
                    </div>
                    <Badge variant={displayedDirectPayment?.status === 'paid' ? 'success' : 'outline'}>
                      {displayedDirectPayment?.status === 'paid' ? 'Оплачено' : displayedDirectPayment?.status === 'pending' ? 'Ожидает оплаты' : displayedDirectPayment?.status === 'refunded' ? 'Возвращено' : displayedDirectPayment?.status === 'expired' ? 'Истёк срок' : displayedDirectPayment?.status === 'failed' ? 'Ошибка платежа' : selected.order.status === 'cancelled' ? 'Заказ отменён' : 'Не выставлено'}
                    </Badge>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-3 text-sm">
                    <span className="text-txt-secondary">{directOrderTitle}</span>
                    <strong className="tabular-nums text-txt-primary">
                      {directOrderAmountMinor !== null ? formatMinor(directOrderAmountMinor) : 'Цена не сохранена'}
                    </strong>
                  </div>
                  {displayedDirectPayment?.status === 'pending'
                    && selected.order.status !== 'cancelled'
                    && Boolean(displayedDirectPayment.qr) && (
                    <div className="mt-4">
                      <PaymentQrPanel
                        payment={displayedDirectPayment}
                        title={`Оплата лабораторного исследования · ${directOrderTitle}`}
                        amount={Number(displayedDirectPayment.amountMinor || directOrderAmountMinor || 0) / 100}
                        busy={confirmDirectOrderPaymentMutation.isPending}
                        onConfirm={() => confirmDirectOrderPaymentMutation.mutate()}
                                                hint="После подтверждения сумма будет отражена в финансовом учёте медицинской лаборатории."
                      />
                    </div>
                  )}
                  {displayedDirectPayment?.status === 'paid' && (
                    <p className="mt-3 text-sm text-emerald-600">Платёж подтверждён и связан с этим прямым заказом.</p>
                  )}

                  {displayedDirectPayment?.status === 'pending' && (
                    <div className="mt-2 flex justify-end">
                      <Button size="sm" variant="outline" disabled={refreshDirectOrderPaymentMutation.isPending}
                        onClick={() => refreshDirectOrderPaymentMutation.mutate(displayedDirectPayment.id)}>
                        {refreshDirectOrderPaymentMutation.isPending ? 'Проверяем…' : 'Обновить статус платежа'}
                      </Button>
                    </div>
                  )}
                  {displayedDirectPayment?.status === 'pending'
                    && !displayedDirectPayment.qr
                    && (
                    <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700">
                      {displayedDirectPayment.providerProvisioning?.state === 'UNKNOWN'
                        ? 'Провайдер не подтвердил создание QR. Платёж зарезервирован; не создавайте новый счёт. Используйте «Обновить статус» и передайте платёж оператору на сверку.'
                        : 'Счёт зарезервирован. Ожидается ответ платёжного провайдера; не создавайте повторный QR.'}
                    </p>
                  )}
                  {selected.order.status === 'cancelled' && displayedDirectPayment?.status === 'pending' && (
                    <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700">
                      Заказ отменён, но платёж ещё ожидает ответа провайдера. Не создавайте новый счёт. Проверьте статус платежа и выполните сверку.
                    </p>
                  )}
                  {displayedDirectPayment?.status === 'paid' && selected.order.status === 'cancelled' && (
                    <div className="mt-3 space-y-3 rounded-lg border border-bdr-subtle bg-surface-2 p-3">
                      <p className="text-sm text-txt-secondary">Заказ отменён, платёж получен. Полный возврат разрешён только после проверки, что услуга не была оказана.</p>
                      {(() => {
                        const draft = directRefundDrafts[displayedDirectPayment.id];
                        return draft ? (
                          <>
                            <label className="block space-y-1 text-xs text-txt-muted">
                              Причина возврата
                              <textarea
                                value={draft.reason}
                                onChange={(event) => setDirectRefundDrafts((current) => ({
                                  ...current,
                                  [displayedDirectPayment.id]: { ...draft, reason: event.target.value },
                                }))}
                                rows={2}
                                maxLength={500}
                                className="w-full rounded-lg border border-bdr-subtle bg-surface-1 p-3 text-sm text-txt-primary"
                                placeholder="Укажите основание полного возврата…"
                              />
                            </label>
                            <div className="flex justify-end gap-2">
                              <Button size="sm" variant="secondary" disabled={refundDirectOrderPaymentMutation.isPending}
                                onClick={() => setDirectRefundDrafts((current) => {
                                  const next = { ...current };
                                  delete next[displayedDirectPayment.id];
                                  return next;
                                })}>Отмена</Button>
                              <Button size="sm" disabled={refundDirectOrderPaymentMutation.isPending || draft.reason.trim().length < 10}
                                onClick={() => refundDirectOrderPaymentMutation.mutate({
                                  paymentId: displayedDirectPayment.id,
                                  reason: draft.reason.trim(),
                                  idempotencyKey: draft.idempotencyKey,
                                })}>
                                {refundDirectOrderPaymentMutation.isPending ? 'Возвращаем…' : 'Подтвердить полный возврат'}
                              </Button>
                            </div>
                          </>
                        ) : (
                          <Button size="sm" variant="outline"
                            onClick={() => setDirectRefundDrafts((current) => ({
                              ...current,
                              [displayedDirectPayment.id]: {
                                reason: '',
                                idempotencyKey: window.crypto.randomUUID(),
                              },
                            }))}>Оформить полный возврат</Button>
                        );
                      })()}
                    </div>
                  )}
                  {displayedDirectPayment?.status === 'refunded' && (
                    <p className="mt-3 text-sm text-txt-secondary">Полный возврат подтверждён и отражён в платёжном реестре.</p>
                  )}
                  {(!displayedDirectPayment || ['expired', 'failed'].includes(displayedDirectPayment.status)) && selected.order.status !== 'cancelled' && directOrderAmountMinor !== null && BigInt(directOrderAmountMinor) > 0n && (
                    <Button
                      className="mt-4 w-full"
                      disabled={createDirectOrderPaymentMutation.isPending}
                      onClick={() => createDirectOrderPaymentMutation.mutate({
                        orderId: selected.order.id,
                        amountMinor: directOrderAmountMinor,
                        title: `Оплата лабораторного исследования · ${directOrderTitle}`,
                      })}
                    >
                      {createDirectOrderPaymentMutation.isPending ? 'Создаём счёт…' : 'Выставить QR на оплату'}
                    </Button>
                  )}
                  {directOrderAmountMinor === null && (
                    <p className="mt-3 text-xs text-amber-600">Не удалось прочитать сохранённую цену каждой позиции. Выставление счёта заблокировано до проверки снимка заказа.</p>
                  )}
                  {(createDirectOrderPaymentMutation.isError || confirmDirectOrderPaymentMutation.isError || refundDirectOrderPaymentMutation.isError || refreshDirectOrderPaymentMutation.isError) && (
                    <p className="mt-3 text-sm text-red-500">
                      {(createDirectOrderPaymentMutation.error || confirmDirectOrderPaymentMutation.error || refundDirectOrderPaymentMutation.error || refreshDirectOrderPaymentMutation.error) instanceof Error
                        ? (createDirectOrderPaymentMutation.error || confirmDirectOrderPaymentMutation.error || refundDirectOrderPaymentMutation.error || refreshDirectOrderPaymentMutation.error)?.message
                        : 'Не удалось обработать оплату прямого заказа'}
                    </p>
                  )}
                </Card>
              )}

              </Card>

            {activeLabScope && hasCapability('order.assign') && (
              <Card className="space-y-4 rounded-2xl border border-bdr-subtle bg-surface-raised p-4 shadow-elev-1 sm:p-5">
                <div>
                  <div className="text-sm font-semibold text-txt-primary">Ответственные специалисты</div>
                  <p className="mt-1 text-xs text-txt-muted">Назначения привязаны к этой лаборатории и проверяются сервером при каждом чтении и действии.</p>
                </div>
                {(['validator', 'doctor'] as const).map((role) => {
                  const currentAssignment = (selected.assignments || []).find((assignment) => assignment.assignmentRole === role);
                  const eligible = role === 'validator'
                    ? selected.order.status === 'result_ready' && qualityControl?.decision === 'passed'
                    : selected.order.status === 'verified' && !selected.order.interpretation?.trim();
                  const candidates = role === 'validator' ? validatorCandidatesQuery.data || [] : doctorCandidatesQuery.data || [];
                  const candidateId = role === 'validator' ? validatorCandidateId : doctorCandidateId;
                  const setCandidateId = role === 'validator' ? setValidatorCandidateId : setDoctorCandidateId;
                  const candidatesLoading = role === 'validator' ? validatorCandidatesQuery.isPending : doctorCandidatesQuery.isPending;
                  const candidatesError = role === 'validator' ? validatorCandidatesQuery.isError : doctorCandidatesQuery.isError;
                  return (
                    <div key={role} className="rounded-xl border border-bdr-subtle p-3 space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-xs font-semibold text-txt-primary">{role === 'validator' ? 'Валидатор результата' : 'Врач для интерпретации'}</div>
                          <div className="mt-1 text-xs text-txt-muted">
                            {currentAssignment
                              ? `${currentAssignment.assigneeFirstName || ''} ${currentAssignment.assigneeLastName || ''}`.trim() || currentAssignment.assigneeUserId
                              : 'Пока не назначен'}
                          </div>
                        </div>
                        {currentAssignment && <Badge variant="success">Назначен</Badge>}
                      </div>
                      {eligible ? (
                        <>
                          <select
                            aria-label={role === 'validator' ? 'Выбрать валидатора' : 'Выбрать врача'}
                            value={candidateId}
                            onChange={(event) => setCandidateId(event.target.value)}
                            className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary"
                          >
                            <option value="">{candidatesLoading ? 'Загружаем список…' : 'Выберите сотрудника'}</option>
                            {candidates.map((candidate) => (
                              <option key={candidate.userId} value={candidate.userId}>
                                {`${candidate.firstName || ''} ${candidate.lastName || ''}`.trim() || candidate.userId}
                              </option>
                            ))}
                          </select>
                          {candidatesError && <p role="alert" className="text-xs text-error">Не удалось загрузить сотрудников с нужной ролью.</p>}
                          {candidates.length === 0 && !candidatesLoading && !candidatesError && (
                            <p className="text-xs text-txt-muted">В этой организации пока нет сотрудника с соответствующей ролью.</p>
                          )}
                          <Button
                            className="w-full"
                            disabled={!candidateId || assignmentMutation.isPending}
                            onClick={() => assignmentMutation.mutate({ id: selected.order.id, role, assigneeUserId: candidateId })}
                          >
                            {assignmentMutation.isPending ? 'Сохраняем назначение…' : currentAssignment ? 'Изменить назначение' : 'Назначить специалиста'}
                          </Button>
                        </>
                      ) : (
                        <p className="text-xs text-txt-muted">
                          {role === 'validator'
                            ? 'Назначение валидатора станет доступно после успешной независимой проверки качества.'
                            : 'Назначение врача станет доступно после верификации результата.'}
                        </p>
                      )}
                      {currentAssignment && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="w-full"
                          disabled={revokeAssignmentMutation.isPending}
                          onClick={() => revokeAssignmentMutation.mutate({ id: selected.order.id, assignmentId: currentAssignment.id })}
                        >
                          Снять назначение
                        </Button>
                      )}
                    </div>
                  );
                })}
                {assignmentMutation.isError && (
                  <p role="alert" className="text-xs text-error">
                    {assignmentMutation.error instanceof Error ? assignmentMutation.error.message : 'Не удалось назначить специалиста.'}
                  </p>
                )}
                {revokeAssignmentMutation.isError && (
                  <p role="alert" className="text-xs text-error">
                    {revokeAssignmentMutation.error instanceof Error ? revokeAssignmentMutation.error.message : 'Не удалось снять назначение.'}
                  </p>
                )}
              </Card>
            )}

            {selected.order.accessionRequired && activeLabScope && (
              <Card className="space-y-4 rounded-2xl border border-bdr-subtle bg-surface-raised p-4 shadow-elev-1 sm:p-5">
                <div>
                  <div className="text-sm font-semibold text-txt-primary">Accession и прослеживаемость образцов</div>
                  <p className="mt-1 text-xs text-txt-muted">Каждая физическая пробирка получает собственный штрихкод. Приёмка фиксирует сотрудника, время и место.</p>
                </div>
                {hasCapability('specimen.collect') && (selected.order.status === 'ordered' || selected.order.status === 'sample_collected') && (
                  <div className="rounded-xl border border-bdr-subtle bg-surface-2 p-3 space-y-2">
                    <div className="text-xs font-medium text-txt-secondary">Регистрация новой пробирки</div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <input aria-label="Тип контейнера" value={containerType} onChange={(event) => setContainerType(event.target.value)} className="min-h-11 rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" placeholder="Тип контейнера" />
                      <input aria-label="Место регистрации образца" value={specimenLocation} onChange={(event) => setSpecimenLocation(event.target.value)} className="min-h-11 rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" placeholder="Место / стойка" />
                    </div>
                    <Button className="w-full" disabled={specimenMutation.isPending} onClick={() => specimenMutation.mutate({ id: selected.order.id, specimenType: selected.order.specimenType || undefined, containerType, location: specimenLocation })}>
                      {specimenMutation.isPending ? 'Регистрируем…' : 'Создать штрихкод пробирки'}
                    </Button>
                  </div>
                )}
                {hasCapability('specimen.receive') && selected.order.status === 'sample_collected' && (
                  <div className="rounded-xl border border-bdr-subtle p-3 space-y-2">
                    <div className="text-xs font-medium text-txt-secondary">Сканирование при приёмке</div>
                    <input aria-label="Штрихкод образца" value={barcodeScan} onChange={(event) => setBarcodeScan(event.target.value)} className="min-h-12 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm font-mono text-txt-primary" placeholder="Сканируйте или введите DVL-…" />
                    <input aria-label="Комментарий при приёмке" value={scanNote} onChange={(event) => setScanNote(event.target.value)} className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" placeholder="Комментарий (необязательно)" />
                    <Button className="w-full" disabled={!barcodeScan.trim() || scanMutation.isPending} onClick={() => scanMutation.mutate({ id: selected.order.id, barcode: barcodeScan, note: scanNote || undefined })}>
                      {scanMutation.isPending ? 'Проверяем штрихкод…' : 'Подтвердить приёмку сканированием'}
                    </Button>
                  </div>
                )}
                {(selected.specimens || []).length === 0 ? (
                  <p className="text-xs text-txt-muted">Физические образцы ещё не зарегистрированы.</p>
                ) : (
                  <div className="space-y-2">
                    {(selected.specimens || []).map((specimen) => (
                      <div key={specimen.id} className="rounded-xl border border-bdr-subtle p-3 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <code className="font-mono text-sm font-semibold text-txt-primary">{specimen.accessionNumber}</code>
                          <Badge variant={specimen.status === 'received' || specimen.status === 'processing' || specimen.status === 'consumed' ? 'success' : specimen.status === 'rejected' ? 'error' : 'warning'}>{specimen.status}</Badge>
                        </div>
                        <div className="text-xs text-txt-muted">
                          {specimen.specimenType} · {specimen.containerType || 'Контейнер не указан'}{specimen.volume ? ' · ' + specimen.volume + ' ' + (specimen.volumeUnit || '') : ''}
                        </div>
                        {specimen.parentSpecimenId && <p className="text-xs text-txt-secondary">Аликвота родительского образца {specimen.parentSpecimenId.slice(0, 8)}</p>}
                        {hasCapability('specimen.collect') && specimen.status === 'received' && (
                          <Button size="sm" variant="outline" disabled={aliquotMutation.isPending} onClick={() => aliquotMutation.mutate({ id: selected.order.id, specimenId: specimen.id })}>
                            Создать аликвоту
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {(selected.specimenEvents || []).length > 0 && (
                  <div className="border-t border-bdr-subtle pt-3">
                    <div className="mb-2 text-xs font-semibold text-txt-secondary">Цепочка движения образца</div>
                    <ol className="space-y-2">
                      {(selected.specimenEvents || []).map((event) => (
                        <li key={event.id} className="text-xs text-txt-secondary">
                          <span className="font-medium text-txt-primary">{event.eventType}</span>
                          {event.note ? ' · ' + event.note : ''}
                          {event.location ? ' · ' + event.location : ''}
                          <span className="ml-1 text-txt-muted">{new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Almaty' }).format(new Date(event.createdAt))}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </Card>
            )}
            <Card className="border-bdr-subtle bg-surface-1 p-5"><div className="mb-4 flex items-center justify-between gap-3"><div className="text-sm font-semibold text-txt-primary">Результаты</div>{selected.order.status === 'processing' && hasCapability('result.write') && <Badge>Ввод результата</Badge>}</div><div className="space-y-3">{selected.tests.map((test) => <div key={test.id} className="rounded-xl border border-bdr-subtle p-3"><div className="text-sm font-medium text-txt-primary">{test.name}</div><div className="mt-2 flex gap-2">{selected.order.status === 'processing' && hasCapability('result.write') ? <input value={resultDrafts[test.id] ?? ''} onChange={(e) => setResultDrafts((prev) => ({ ...prev, [test.id]: e.target.value }))} placeholder="Значение результата" className="min-w-0 flex-1 rounded-lg border border-bdr-subtle bg-surface-1 px-3 py-2 text-sm text-txt-primary" /> : <div className="min-w-0 flex-1 rounded-lg bg-surface-2 px-3 py-2 text-sm text-txt-primary">{test.result || test.resultText || 'Результат ещё не внесён'}</div>}<span className="flex items-center text-xs text-txt-muted">{test.unit || ''}</span></div>{test.referenceRange && <div className="mt-2 text-xs text-txt-muted">Референс: {test.referenceRange}</div>}</div>)}</div>{selected.order.status === 'processing' && hasCapability('result.write') && <Button className="mt-4 w-full" disabled={resultMutation.isPending || selected.tests.length === 0 || selected.tests.some((test) => !(resultDrafts[test.id] || '').trim())} onClick={() => resultMutation.mutate({ id: selected.order.id, results: selected.tests.map((test) => ({
                id: test.id,
                result: (resultDrafts[test.id] || '').trim(),
                unit: test.unit || undefined,
                referenceRange: test.referenceRange || undefined,
                flag: test.flag || undefined,
              })) })}>{resultMutation.isPending ? 'Сохраняем результаты…' : 'Сохранить полный набор результатов'}</Button>}</Card>
            {selected.order.status === 'verified' && hasCapability('result.interpret') && hasActiveAssignment('doctor') && <Card className="border-bdr-subtle bg-surface-1 p-5"><div className="flex items-center gap-2 text-sm font-semibold text-txt-primary"><Sparkles className="h-4 w-4 text-dv-gold" />Клиническая интерпретация</div><textarea value={interpretation} onChange={(e) => setInterpretation(e.target.value)} placeholder="Клиническая интерпретация для врача..." className="mt-3 min-h-28 w-full resize-y rounded-xl border border-bdr-subtle bg-surface-1 px-3 py-2 text-sm text-txt-primary" /><Button className="mt-3 w-full" disabled={!interpretation.trim() || interpretationMutation.isPending} onClick={() => interpretationMutation.mutate({ id: selected.order.id, text: interpretation.trim() })}>Подписать интерпретацию</Button></Card>}
            {selected.events.length > 0 && <Card className="border-bdr-subtle bg-surface-1 p-5"><div className="mb-3 text-sm font-semibold text-txt-primary">История движения образца и решений</div><ol className="space-y-3">{selected.events.map((event) => <li key={event.id} className="flex gap-2 text-xs"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-dv-gold" /><div className="min-w-0"><p className="text-txt-primary">{event.note || statusLabel[event.toStatus] || event.toStatus}</p><p className="mt-0.5 text-txt-muted">{new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Almaty' }).format(new Date(event.createdAt))}</p></div></li>)}</ol></Card>}

            <EcosystemRelationRail node={{ type: 'medical-analysis', id: selected.order.id, label: 'Медицинский анализ' }} patientId={selected.order.patientId || undefined} caseId={selected.order.treatmentCaseId || undefined} />
          </> : <Card className="border-bdr-subtle bg-surface-1 p-8 text-sm text-txt-muted">Выберите направление, чтобы открыть полный lifecycle.</Card>}
        </div>
      </div>
        </section>
      )}

      {isLaboratoryWorkspace && canReadFinance && activeSection === 'finance' && (
        <section id="medical-lab-finance-panel" aria-label="Финансы медицинской лаборатории" tabIndex={0} className="space-y-4">
          <PageHeader
            eyebrow="ФИНАНСЫ · РАСЧЁТЫ И ВЫПЛАТЫ"
            title="Финансы медицинской лаборатории"
            subtitle="Оборот по подтверждённым оплатам, комиссия DentVision и средства, фактически доступные к выплате."
            icon={<Wallet size={20} />}
          />
          <MedicalLabCashRegister cacheScope={workspaceCacheScope} />
          {laboratoryEntityId && <PartnerCashRegister kind="LAB" organizationId={laboratoryEntityId} cacheScope={workspaceCacheScope} />}
          <PartnerFinanceControls
            cacheKey={`medical-lab:${workspaceCacheScope}`}
            title="Возвраты, сверка ledger и закрытие периодов"
            canManage={canManageFinance}
            branchId={financeQuery.data?.scope.kind === 'branch' ? financeQuery.data.scope.branchId : undefined}
            loadLedger={(branchId, period) => getMedicalLabFinanceLedger({ ...period, branchId: branchId || undefined })}
            loadPeriodCloses={(branchId) => getMedicalLabFinancePeriodCloses(branchId || undefined)}
            recordRefund={(payload) => recordMedicalLabFinanceRefund(payload)}
            closePeriod={(payload) => closeMedicalLabFinancePeriod(payload)}
          />

          {financeQuery.isError ? (
            <QueryError what="финансы медицинской лаборатории" onRetry={() => financeQuery.refetch()} />
          ) : financeQuery.isPending ? (
            <Card padding="lg"><div className="h-24 animate-pulse rounded-xl bg-surface-2" /></Card>
          ) : financeQuery.data ? (
            <div className="space-y-4">
              <div className={`grid grid-cols-2 gap-2 sm:gap-3 ${financeQuery.data.scope.kind === 'organization' ? 'xl:grid-cols-5' : 'xl:grid-cols-3'}`}>
                {financeQuery.data.scope.kind === 'organization' && financeQuery.data.wallet && (
                  <StatCard
                    label="Учётный баланс организации"
                    value={formatMinor(financeQuery.data.wallet.balance)}
                    hint="Включает расчётные записи"
                    icon={<Wallet size={16} />}
                    className="h-full"
                  />
                )}
                {financeQuery.data.scope.kind === 'organization' && (
                  <StatCard
                    label="Доступно к выплате"
                    value={formatMinor(financeQuery.data.availableBalanceMinor)}
                    hint="После резервов и прямых сборов"
                    icon={<CheckCircle2 size={16} />}
                    tone="success"
                    className="h-full"
                  />
                )}
                <StatCard
                  label="Оплаченный оборот"
                  value={formatMinor(financeQuery.data.economics.totals.grossMinor)}
                  hint={`${financeQuery.data.economics.totals.operations} операций`}
                  icon={<Activity size={16} />}
                  className="h-full"
                />
                <StatCard
                  label="Комиссия DentVision"
                  value={formatMinor(financeQuery.data.economics.totals.commissionMinor)}
                  hint="По правилам медицинской лаборатории"
                  icon={<FlaskConical size={16} />}
                  tone="warning"
                  className="h-full"
                />
                <StatCard
                  label="Доля лаборатории"
                  value={formatMinor(financeQuery.data.economics.totals.partnerPayoutMinor)}
                  hint="До внешних удержаний"
                  icon={<ShieldCheck size={16} />}
                  tone="info"
                  className="h-full"
                />
              </div>

              {financeQuery.data.scope.kind === 'organization' ? <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
                {canManageFinance && financeQuery.data.canRequestPayout && (
                  <Card className="space-y-3 p-5">
                    <div>
                      <h3 className="text-sm font-semibold text-txt-primary">Запрос выплаты</h3>
                      <p className="mt-1 text-xs text-txt-muted">Платформенные поступления доступны после подтверждения платежа. Прямые оплаты лаборатории не считаются средствами DentVision к выплате.</p>
                    </div>
                    <label className="block space-y-1 text-xs text-txt-secondary">
                      <span>Сумма, ₸</span>
                      <input
                        inputMode="decimal"
                        value={payoutAmount}
                        disabled={payoutMutation.isPending}
                        onChange={(event) => { payoutRequestKey.current = null; setPayoutAmount(event.target.value); }}
                        placeholder="Например, 25000.00"
                        className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary"
                      />
                    </label>
                    {payoutMutation.isError && (
                      <p role="alert" className="text-xs text-error">{payoutMutation.error instanceof Error ? payoutMutation.error.message : 'Не удалось создать запрос выплаты'}</p>
                    )}
                    <Button
                      className="w-full"
                      disabled={!payoutAmountMinor || payoutAmountMinor <= 0n || payoutAmountMinor > availableBalanceMinor || payoutMutation.isPending}
                      loading={payoutMutation.isPending}
                      onClick={() => payoutMutation.mutate()}
                    >
                      Запросить выплату
                    </Button>
                    <p className="text-[11px] text-txt-muted">Заявленная сумма резервируется до решения финансовой службы.</p>
                  </Card>
                )}

                <Card className="space-y-3 p-5">
                  <h3 className="text-sm font-semibold text-txt-primary">История выплат</h3>
                  <div className="divide-y divide-bdr-subtle">
                    {financeQuery.data.payouts.map((payout) => (
                      <div key={payout.id} className="flex items-center justify-between gap-3 py-3">
                        <div>
                          <p className="text-sm font-medium text-txt-primary">{formatMinor(payout.amount)}</p>
                          <p className="text-xs text-txt-muted">{new Date(payout.createdAt).toLocaleString('ru-RU')}</p>
                        </div>
                        <Badge variant={payout.status === 'paid' ? 'success' : payout.status === 'rejected' ? 'error' : 'outline'}>
                          {({ requested: 'Заявлена', approved: 'Одобрена', paid: 'Выплачена', rejected: 'Отклонена' } as Record<string, string>)[payout.status]}
                        </Badge>
                      </div>
                    ))}
                    {financeQuery.data.payouts.length === 0 && <p className="py-5 text-center text-xs text-txt-muted">Запросов на выплату пока нет.</p>}
                  </div>
                </Card>
              </div> : (
                <Card padding="md"><p className="text-xs text-txt-muted">Вы просматриваете финансовые операции активного филиала. Общий баланс организации, история выплат и управление выплатами доступны только финансовым и руководящим ролям организации.</p></Card>
              )}

              <Card className="space-y-3 p-5">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold text-txt-primary">Расчёты по анализам</h3>
                  <Badge variant="outline">{financeQuery.data.economics.totals.operations} операций</Badge>
                </div>
                {financeQuery.data.economics.rows.length ? (
                  <div className="divide-y divide-bdr-subtle">
                    {financeQuery.data.economics.rows.slice(0, 12).map((row) => (
                      <div key={row.transactionId} className="grid grid-cols-2 gap-2 py-3 text-xs sm:grid-cols-4">
                        <div><p className="text-txt-muted">Заказ</p><p className="mt-1 truncate font-medium text-txt-primary">{row.operationId.slice(0, 12)}</p></div>
                        <div><p className="text-txt-muted">Оплачено</p><p className="mt-1 font-medium text-txt-primary">{formatMinor(row.grossMinor)}</p></div>
                        <div><p className="text-txt-muted">Комиссия</p><p className="mt-1 font-medium text-txt-primary">{formatMinor(row.commissionMinor)}</p></div>
                        <div><p className="text-txt-muted">Доля лаборатории</p><p className="mt-1 font-medium text-txt-primary">{formatMinor(row.partnerPayoutMinor)}</p></div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="py-5 text-center text-xs text-txt-muted">Подтверждённых оплат пока нет.</p>
                )}
                {financeQuery.data.economics.discrepancies > 0 && (
                  <p className="text-xs text-error">Обнаружены расхождения в финансовых записях: {financeQuery.data.economics.discrepancies}.</p>
                )}
              </Card>
            </div>
          ) : null}
          {billingOrganizationId && financeQuery.data?.scope.kind === 'organization' && (
            <PartnerBranchSubscriptionBilling
              key={billingOrganizationId}
              organizationId={billingOrganizationId}
              canReadBilling={canReadFinance}
              canManageBilling={canManageFinance}
            />
          )}
        </section>
      )}
    </div>
  );
}
