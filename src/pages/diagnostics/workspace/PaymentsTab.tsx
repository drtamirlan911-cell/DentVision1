import { PartnerCashRegister } from './PartnerCashRegister';
import type { TabProps } from './types';

export function PaymentsTab({ config, orgId, cacheScope }: TabProps) {
  return <PartnerCashRegister kind={config.kind} organizationId={orgId} cacheScope={cacheScope} />;
}

export default PaymentsTab;
