import type { WorkspaceConfig } from './config'

export interface TabProps {
  config: WorkspaceConfig
  /** Canonical Organization ID used by IAM and branch APIs. */
  orgId: string
  /** Legacy diagnostic-centre ID used only by centre-specific diagnostics APIs. */
  centerId?: string
}
