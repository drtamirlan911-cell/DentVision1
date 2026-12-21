import { PartnerCashRegister } from './PartnerCashRegister';
import type { TabProps } from './types';

export function PaymentsTab({ config, orgId }: TabProps) {
  return <PartnerCashRegister kind={config.kind} organizationId={orgId} />;
}

export default PaymentsTab;
