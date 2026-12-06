import type {
  ActionContent,
  ActionItem,
  Agent,
  Resource,
  ResourceContent,
} from "@illa-public/public-types"

/**
 * Action types that do not rely on a team level database/API resource.
 * globalData / transformer actions are virtual actions owned by the app,
 * while illadrive actions resolve against the built-in ILLA Drive service.
 * None of them must be rewritten when an app is instantiated.
 */
export const VIRTUAL_RESOURCE_ACTION_TYPES = [
  "globalData",
  "transformer",
  "illadrive",
] as const

export type VirtualResourceActionType =
  (typeof VIRTUAL_RESOURCE_ACTION_TYPES)[number]

export const isVirtualResourceAction = (
  action: ActionItem<ActionContent>,
): boolean =>
  VIRTUAL_RESOURCE_ACTION_TYPES.includes(
    action.actionType as VirtualResourceActionType,
  )

export interface ResourceCopyPlan {
  sourceResource: Resource<ResourceContent>
  copiedResourceName: string
}

export interface AgentCopyPlan {
  sourceAgent: Agent
}

export interface ActionRewritePlan {
  action: ActionItem<ActionContent>
  sourceResourceID: string
}

/**
 * The complete, deterministic description of one app instantiation.
 * Every page, action and referenced resource is enumerated up front so
 * that callers can persist the plan, observe its progress and roll back
 * whenever any single step fails.
 */
export interface AppInstantiationPlan {
  resourcePlans: ResourceCopyPlan[]
  agentPlans: AgentCopyPlan[]
  actionRewritePlans: ActionRewritePlan[]
  /**
   * Actions that are owned by the app itself (global data, transformers,
   * ILLA Drive actions). They are copied as-is and never rewritten.
   */
  passthroughActions: ActionItem<ActionContent>[]
}

export type AppInstantiationStepKind =
  | "create_app"
  | "copy_resource"
  | "copy_agent"
  | "create_action"
  | "rollback_delete_action"
  | "rollback_delete_app"
  | "rollback_delete_resource"
  | "rollback_delete_agent"

export interface AppInstantiationStep {
  kind: AppInstantiationStepKind
  /** Stable identifier of the entity being processed (resource/action id...). */
  key: string
  /** Human readable name, used for progress and failure diagnostics. */
  label: string
  status: "pending" | "running" | "succeeded" | "failed" | "rolled_back"
  error?: unknown
}

export interface AppInstantiationReport {
  newAppId: string
  newAppName: string
  sourceAppId: string
  steps: AppInstantiationStep[]
  copiedResourceIDs: string[]
  copiedAgentIDs: string[]
  createdActionIDs: string[]
}

export interface AppInstantiationResult {
  appId: string
  report: AppInstantiationReport
}

export class AppInstantiationError extends Error {
  readonly report: AppInstantiationReport
  readonly cause?: unknown

  constructor(
    message: string,
    report: AppInstantiationReport,
    cause?: unknown,
  ) {
    super(message)
    this.name = "AppInstantiationError"
    this.report = report
    this.cause = cause
  }
}
