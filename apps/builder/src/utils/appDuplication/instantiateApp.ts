import type {
  ActionContent,
  ActionItem,
  Agent,
  Resource,
  ResourceContent,
} from "@illa-public/public-types"
import { duplicateAIAgent, deleteAIAgent } from "@/services/agent"
import { createApp, fetchDeleteApp } from "@/services/apps"
import {
  fetchCreateActionForApp,
  fetchDeleteActionForApp,
} from "@/services/action"
import { fetchCreateResource, fetchDeleteResource } from "@/services/resource"
import store from "@/store"
import { buildTreeByMapNode } from "@/utils/componentNode/flatTree"
import {
  planAppInstantiation,
  rewriteActionReferences,
} from "./planInstantiation"
import { AppInstantiationError } from "./types"
import type {
  AppInstantiationReport,
  AppInstantiationResult,
  AppInstantiationStep,
} from "./types"

/**
 * Injectable network boundary so the whole orchestration can be unit tested
 * deterministically without a backend.
 */
export interface AppInstantiationGateways {
  createApp: (
    appName: string,
    initScheme: ReturnType<typeof buildTreeByMapNode>,
  ) => Promise<string>
  createResource: (data: {
    resourceName: string
    resourceType: Parameters<typeof fetchCreateResource>[0]["resourceType"]
    content: ResourceContent
  }) => Promise<string>
  duplicateAgent: (aiAgentID: string) => Promise<Agent>
  /**
   * The app id is always passed explicitly so instantiation never depends
   * on the current browser route.
   */
  createAction: (
    appID: string,
    data: Omit<ActionItem<ActionContent>, "actionID">,
  ) => Promise<string>
  deleteAction: (appID: string, actionID: string) => Promise<void>
  deleteApp: (appID: string) => Promise<void>
  deleteResource: (resourceID: string) => Promise<void>
  deleteAgent: (aiAgentID: string) => Promise<void>
}

export const defaultGateways: AppInstantiationGateways = {
  createApp,
  createResource: async (data) => {
    const response = await fetchCreateResource(data)
    return response.data.resourceID
  },
  duplicateAgent: async (aiAgentID) => {
    const response = await duplicateAIAgent(aiAgentID)
    return response.data
  },
  createAction: async (appID, data) => {
    const response = await fetchCreateActionForApp(appID, data)
    return response.data.actionID
  },
  deleteAction: async (appID, actionID) => {
    await fetchDeleteActionForApp(appID, actionID)
  },
  deleteApp: async (appID) => {
    await fetchDeleteApp(appID)
  },
  deleteResource: (resourceID) => fetchDeleteResource(resourceID),
  deleteAgent: async (aiAgentID) => {
    await deleteAIAgent(aiAgentID)
  },
}

export interface InstantiateAppParams {
  sourceAppId: string
  newAppName: string
  actions: ActionItem<ActionContent>[]
  resources: Resource<ResourceContent>[]
  agents: Agent[]
  components: Parameters<typeof buildTreeByMapNode>[1]
  onStepChange?: (steps: AppInstantiationStep[]) => void
  gateways?: Partial<AppInstantiationGateways>
}

/**
 * Instantiate a full, independent copy of an app.
 *
 * Invariant: the new app identity owns every page (DSL), action and
 * resource it references. References are rewritten to the freshly created
 * resource ids, and any failure triggers a compensating rollback of every
 * entity already created, so a partially copied app is never observable.
 */
export const instantiateApp = async (
  params: InstantiateAppParams,
): Promise<AppInstantiationResult> => {
  const {
    sourceAppId,
    newAppName,
    actions,
    resources,
    agents,
    components,
    onStepChange,
  } = params
  const gateways: AppInstantiationGateways = {
    ...defaultGateways,
    ...params.gateways,
  }

  const plan = planAppInstantiation({ actions, resources, agents })
  const steps: AppInstantiationStep[] = []
  const notify = () => onStepChange?.(steps.map((step) => ({ ...step })))
  const startStep = (step: AppInstantiationStep) => {
    step.status = "running"
    steps.push(step)
    notify()
  }
  const finishStep = (step: AppInstantiationStep) => {
    step.status = "succeeded"
    notify()
  }
  const failStep = (step: AppInstantiationStep | undefined, error: unknown) => {
    if (step) {
      step.status = "failed"
      step.error = error
    }
    notify()
  }

  const report: AppInstantiationReport = {
    newAppId: "",
    newAppName,
    sourceAppId,
    steps,
    copiedResourceIDs: [],
    copiedAgentIDs: [],
    createdActionIDs: [],
  }

  // 1. Create the new app identity (pages / DSL) first.
  let currentStep: AppInstantiationStep | undefined
  let newAppId = ""
  try {
    currentStep = {
      kind: "create_app",
      key: sourceAppId,
      label: newAppName,
      status: "pending",
    }
    startStep(currentStep)
    newAppId = await gateways.createApp(
      newAppName,
      buildTreeByMapNode("root", components),
    )
    report.newAppId = newAppId
    finishStep(currentStep)
  } catch (error) {
    failStep(currentStep, error)
    throw new AppInstantiationError(
      "Failed to create the copied app",
      report,
      error,
    )
  }

  // 2. Copy every referenced resource / agent under the new identity.
  const identityMapping: Record<string, string> = {}
  try {
    for (const resourcePlan of plan.resourcePlans) {
      const step: AppInstantiationStep = {
        kind: "copy_resource",
        key: resourcePlan.sourceResource.resourceID,
        label: resourcePlan.copiedResourceName,
        status: "pending",
      }
      startStep(step)
      const newResourceID = await gateways.createResource({
        resourceName: resourcePlan.copiedResourceName,
        resourceType: resourcePlan.sourceResource.resourceType,
        content: klonaContent(resourcePlan.sourceResource.content),
      })
      identityMapping[resourcePlan.sourceResource.resourceID] = newResourceID
      report.copiedResourceIDs.push(newResourceID)
      finishStep(step)
    }

    for (const agentPlan of plan.agentPlans) {
      const step: AppInstantiationStep = {
        kind: "copy_agent",
        key: agentPlan.sourceAgent.aiAgentID,
        label: agentPlan.sourceAgent.name,
        status: "pending",
      }
      startStep(step)
      const copiedAgent = await gateways.duplicateAgent(
        agentPlan.sourceAgent.aiAgentID,
      )
      identityMapping[agentPlan.sourceAgent.aiAgentID] = copiedAgent.aiAgentID
      report.copiedAgentIDs.push(copiedAgent.aiAgentID)
      finishStep(step)
    }
  } catch (error) {
    failStep(steps[steps.length - 1], error)
    await rollbackInstantiation(gateways, report, notify)
    throw new AppInstantiationError(
      "Failed to copy a referenced resource",
      report,
      error,
    )
  }

  // 3. Rewrite every action reference to the new resource identity and
  //    create the actions inside the new app.
  const actionsToCreate = rewriteActionReferences(plan, identityMapping)
  try {
    for (const action of actionsToCreate) {
      const step: AppInstantiationStep = {
        kind: "create_action",
        key: action.displayName,
        label: action.displayName,
        status: "pending",
      }
      startStep(step)
      const newActionID = await gateways.createAction(newAppId, action)
      report.createdActionIDs.push(newActionID)
      finishStep(step)
    }
  } catch (error) {
    failStep(steps[steps.length - 1], error)
    await rollbackInstantiation(gateways, report, notify)
    throw new AppInstantiationError(
      "Failed to create an action in the copied app",
      report,
      error,
    )
  }

  return { appId: newAppId, report }
}

/**
 * Compensating rollback: delete actions' resources/agents first, then the
 * half-built app. Rollback failures are recorded on the report instead of
 * masking the original failure.
 */
const rollbackInstantiation = async (
  gateways: AppInstantiationGateways,
  report: AppInstantiationReport,
  notify: () => void,
) => {
  // Delete app-scoped actions first so nothing holds references to the
  // copied resources when those resources are removed afterwards.
  for (const actionID of report.createdActionIDs) {
    const step: AppInstantiationStep = {
      kind: "rollback_delete_action",
      key: actionID,
      label: actionID,
      status: "running",
    }
    report.steps.push(step)
    try {
      await gateways.deleteAction(report.newAppId, actionID)
      step.status = "rolled_back"
    } catch (error) {
      step.status = "failed"
      step.error = error
    }
    notify()
  }

  for (const resourceID of report.copiedResourceIDs) {
    const step: AppInstantiationStep = {
      kind: "rollback_delete_resource",
      key: resourceID,
      label: resourceID,
      status: "running",
    }
    report.steps.push(step)
    try {
      await gateways.deleteResource(resourceID)
      step.status = "rolled_back"
    } catch (error) {
      step.status = "failed"
      step.error = error
    }
    notify()
  }

  for (const aiAgentID of report.copiedAgentIDs) {
    const step: AppInstantiationStep = {
      kind: "rollback_delete_agent",
      key: aiAgentID,
      label: aiAgentID,
      status: "running",
    }
    report.steps.push(step)
    try {
      await gateways.deleteAgent(aiAgentID)
      step.status = "rolled_back"
    } catch (error) {
      step.status = "failed"
      step.error = error
    }
    notify()
  }

  if (report.newAppId) {
    const step: AppInstantiationStep = {
      kind: "rollback_delete_app",
      key: report.newAppId,
      label: report.newAppName,
      status: "running",
    }
    report.steps.push(step)
    try {
      await gateways.deleteApp(report.newAppId)
      step.status = "rolled_back"
    } catch (error) {
      step.status = "failed"
      step.error = error
    }
    notify()
  }
}

const klonaContent = (content: ResourceContent): ResourceContent => {
  return JSON.parse(JSON.stringify(content)) as ResourceContent
}

/** Convenience selector-backed entry point used by the editor UI. */
export const instantiateCurrentApp = async (params: {
  newAppName: string
  onStepChange?: (steps: AppInstantiationStep[]) => void
  gateways?: Partial<AppInstantiationGateways>
}): Promise<AppInstantiationResult> => {
  const state = store.getState()
  const appInfo = state.currentApp.appInfo
  return instantiateApp({
    sourceAppId: appInfo.appId,
    newAppName: params.newAppName,
    actions: state.currentApp.action,
    resources: state.resource,
    agents: state.aiAgent.list,
    components: state.currentApp.components,
    onStepChange: params.onStepChange,
    gateways: params.gateways,
  })
}
