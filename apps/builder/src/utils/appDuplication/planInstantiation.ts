import type {
  ActionContent,
  ActionItem,
  Agent,
  Resource,
  ResourceContent,
} from "@illa-public/public-types"
import type { AppInstantiationPlan } from "./types"
import { isVirtualResourceAction } from "./types"

const COPY_SUFFIX = " Copy"
const NAME_MAX_LENGTH = 128

export const generateDuplicateName = (name: string = ""): string => {
  const baseName = name || ""
  const trimmedLength = Math.max(0, NAME_MAX_LENGTH - COPY_SUFFIX.length)
  return `${baseName.slice(0, trimmedLength)}${COPY_SUFFIX}`
}

const makeUniqueName = (baseName: string, takenNames: Set<string>): string => {
  let candidate = baseName
  let index = 1
  while (takenNames.has(candidate)) {
    const suffix = index === 1 ? COPY_SUFFIX : ` Copy ${index}`
    const trimmedLength = Math.max(0, NAME_MAX_LENGTH - suffix.length)
    candidate = `${baseName.slice(0, trimmedLength)}${suffix}`
    index += 1
  }
  takenNames.add(candidate)
  return candidate
}

/**
 * Build the full instantiation plan without performing any network request.
 *
 * The plan is the single source of truth for the copy: it records which
 * resources/agents must be duplicated, which action references must be
 * rewritten to the new identities, and which actions are simply carried
 * over. Keeping this function pure makes the reference rewriting testable
 * and guarantees the same inputs always produce the same plan.
 */
export const planAppInstantiation = (params: {
  actions: ActionItem<ActionContent>[]
  resources: Resource<ResourceContent>[]
  agents: Agent[]
}): AppInstantiationPlan => {
  const { actions, resources, agents } = params

  const resourceByID = new Map(
    resources.map((resource) => [resource.resourceID, resource]),
  )
  const agentByID = new Map(agents.map((agent) => [agent.aiAgentID, agent]))

  const resourcePlans: AppInstantiationPlan["resourcePlans"] = []
  const agentPlans: AppInstantiationPlan["agentPlans"] = []
  const plannedResourceIDs = new Set<string>()
  const plannedAgentIDs = new Set<string>()
  const takenResourceNames = new Set(
    resources.map((resource) => resource.resourceName),
  )

  const actionRewritePlans: AppInstantiationPlan["actionRewritePlans"] = []
  const passthroughActions: ActionItem<ActionContent>[] = []

  actions.forEach((action) => {
    if (isVirtualResourceAction(action) || !action.resourceID) {
      passthroughActions.push(action)
      return
    }

    const sourceResourceID = action.resourceID
    const resource = resourceByID.get(sourceResourceID)
    const agent = agentByID.get(sourceResourceID)

    if (resource) {
      if (!plannedResourceIDs.has(sourceResourceID)) {
        plannedResourceIDs.add(sourceResourceID)
        resourcePlans.push({
          sourceResource: resource,
          copiedResourceName: makeUniqueName(
            resource.resourceName,
            takenResourceNames,
          ),
        })
      }
      actionRewritePlans.push({
        action,
        sourceResourceID,
      })
      return
    }

    if (agent) {
      if (!plannedAgentIDs.has(sourceResourceID)) {
        plannedAgentIDs.add(sourceResourceID)
        agentPlans.push({ sourceAgent: agent })
      }
      actionRewritePlans.push({
        action,
        sourceResourceID,
      })
      return
    }

    // The referenced team resource is missing (already deleted). Keep the
    // action untouched so the editor surfaces the missing-resource flow
    // instead of silently dropping the action during instantiation.
    passthroughActions.push(action)
  })

  return {
    resourcePlans,
    agentPlans,
    actionRewritePlans,
    passthroughActions,
  }
}

/**
 * Apply the resolved new resource/agent identities to the planned actions.
 * Every action created for the new app is bound exclusively to resources
 * owned by that app, so renaming or deleting a source resource can never
 * break the copy.
 */
export const rewriteActionReferences = (
  plan: AppInstantiationPlan,
  idMapping: Record<string, string>,
): Omit<ActionItem<ActionContent>, "actionID">[] => {
  const rewrittenActions = plan.actionRewritePlans.map((rewritePlan) => {
    const targetResourceID = idMapping[rewritePlan.sourceResourceID]
    if (!targetResourceID) {
      throw new Error(
        `Missing copied identity for resource ${rewritePlan.sourceResourceID}`,
      )
    }
    const { actionID: _actionID, ...actionWithoutID } = rewritePlan.action
    return {
      ...actionWithoutID,
      resourceID: targetResourceID,
    }
  })

  const passthrough = plan.passthroughActions.map((action) => {
    const { actionID: _actionID, ...actionWithoutID } = action
    return actionWithoutID
  })

  return [...passthrough, ...rewrittenActions]
}
