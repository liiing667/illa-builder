import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type {
  ActionContent,
  ActionItem,
  Agent,
  Resource,
  ResourceContent,
} from "@illa-public/public-types"
import { instantiateApp } from "../instantiateApp"
import type { AppInstantiationGateways } from "../instantiateApp"
import { AppInstantiationError } from "../types"

const action = (
  overrides: Partial<ActionItem<ActionContent>> = {},
): ActionItem<ActionContent> =>
  ({
    actionID: "a-1",
    displayName: "query1",
    actionType: "postgresql",
    resourceID: "r-1",
    content: { query: "select 1" } as never,
    triggerMode: "manually",
    isVirtualResource: false,
    config: { public: false },
    ...overrides,
  } as ActionItem<ActionContent>)

const resource = (): Resource<ResourceContent> =>
  ({
    resourceID: "r-1",
    resourceName: "Orders DB",
    resourceType: "postgresql",
    content: { host: "db" } as never,
  } as Resource<ResourceContent>)

const agent = (): Agent => ({ aiAgentID: "ag-1", name: "Copilot" } as Agent)

type GatewayWithCalls = AppInstantiationGateways & { calls: string[] }

const successfulGateways = (): GatewayWithCalls => {
  const calls: string[] = []
  return {
    calls,
    createApp: async (appName) => {
      calls.push(`createApp:${appName}`)
      return "new-app"
    },
    createResource: async (data) => {
      calls.push(`createResource:${data.resourceName}`)
      return "r-1-copy"
    },
    duplicateAgent: async (aiAgentID) => {
      calls.push(`duplicateAgent:${aiAgentID}`)
      return { ...agent(), aiAgentID: "ag-1-copy" }
    },
    createAction: async (appID, data) => {
      calls.push(`createAction:${appID}:${data.displayName}:${data.resourceID}`)
      return `${data.displayName}-new-id`
    },
    deleteAction: async (appID, actionID) => {
      calls.push(`deleteAction:${appID}:${actionID}`)
    },
    deleteApp: async (id) => {
      calls.push(`deleteApp:${id}`)
    },
    deleteResource: async (id) => {
      calls.push(`deleteResource:${id}`)
    },
    deleteAgent: async (id) => {
      calls.push(`deleteAgent:${id}`)
    },
  }
}

describe("instantiateApp happy path", () => {
  it("creates app, copies resources, rewrites references and reports every step", async () => {
    const gateways = successfulGateways()
    const steps: unknown[] = []
    const result = await instantiateApp({
      sourceAppId: "source-app",
      newAppName: "Billing Copy",
      actions: [action()],
      resources: [resource()],
      agents: [],
      components: { root: { displayName: "root" } } as never,
      onStepChange: (next) => steps.push(next.length),
      gateways,
    })

    assert.equal(result.appId, "new-app")
    assert.equal(result.report.copiedResourceIDs[0], "r-1-copy")
    assert.equal(result.report.createdActionIDs[0], "query1-new-id")
    assert.deepEqual(
      result.report.steps.map((step) => step.kind),
      ["create_app", "copy_resource", "create_action"],
    )
    assert.ok(result.report.steps.every((step) => step.status === "succeeded"))

    const calls = gateways.calls
    assert.deepEqual(calls, [
      "createApp:Billing Copy",
      "createResource:Orders DB Copy",
      "createAction:new-app:query1:r-1-copy",
    ])
    // Progress callbacks were emitted for each step transition.
    assert.ok(steps.length >= 3)
  })

  it("duplicates referenced ai agents and points agent actions at the copy", async () => {
    const gateways = successfulGateways()
    const result = await instantiateApp({
      sourceAppId: "source-app",
      newAppName: "Agent app Copy",
      actions: [
        action({
          actionType: "aiagent",
          resourceID: "ag-1",
          isVirtualResource: true,
        }),
      ],
      resources: [],
      agents: [agent()],
      components: { root: { displayName: "root" } } as never,
      gateways,
    })

    assert.deepEqual(result.report.copiedAgentIDs, ["ag-1-copy"])
    const calls = gateways.calls
    assert.ok(calls.includes("duplicateAgent:ag-1"))
    assert.ok(calls.includes("createAction:new-app:query1:ag-1-copy"))
  })
})

describe("instantiateApp rollback", () => {
  it("rolls back created actions, resources and the half-built app when action creation fails", async () => {
    const gateways = successfulGateways()
    let actionAttempt = 0
    gateways.createAction = async () => {
      actionAttempt += 1
      if (actionAttempt === 2) {
        throw new Error("boom")
      }
      return "created-before-failure"
    }

    await assert.rejects(
      instantiateApp({
        sourceAppId: "source-app",
        newAppName: "Billing Copy",
        actions: [action(), action({ actionID: "a-2", displayName: "query2" })],
        resources: [resource()],
        agents: [],
        components: { root: { displayName: "root" } } as never,
        gateways,
      }),
      (error: unknown) => {
        assert.ok(error instanceof AppInstantiationError)
        const instantiationError = error as AppInstantiationError
        assert.equal(instantiationError.report.newAppId, "new-app")
        const kinds = instantiationError.report.steps.map((step) => step.kind)
        assert.ok(kinds.includes("rollback_delete_action"))
        assert.ok(kinds.includes("rollback_delete_resource"))
        assert.ok(kinds.includes("rollback_delete_app"))
        const calls = gateways.calls
        assert.deepEqual(calls.slice(-3), [
          "deleteAction:new-app:created-before-failure",
          "deleteResource:r-1-copy",
          "deleteApp:new-app",
        ])
        return true
      },
    )
  })

  it("does not leave an app behind when resource copying fails", async () => {
    const gateways = successfulGateways()
    gateways.createResource = async () => {
      throw new Error("resource unavailable")
    }

    await assert.rejects(
      instantiateApp({
        sourceAppId: "source-app",
        newAppName: "Billing Copy",
        actions: [action()],
        resources: [resource()],
        agents: [],
        components: { root: { displayName: "root" } } as never,
        gateways,
      }),
      /Failed to copy a referenced resource/,
    )

    const calls = gateways.calls
    assert.deepEqual(calls, ["createApp:Billing Copy", "deleteApp:new-app"])
  })

  it("fails fast without creating anything when the app identity cannot be created", async () => {
    const gateways = successfulGateways()
    gateways.createApp = async () => {
      throw new Error("quota")
    }

    await assert.rejects(
      instantiateApp({
        sourceAppId: "source-app",
        newAppName: "Billing Copy",
        actions: [action()],
        resources: [resource()],
        agents: [],
        components: { root: { displayName: "root" } } as never,
        gateways,
      }),
      /Failed to create the copied app/,
    )

    const calls = gateways.calls
    assert.deepEqual(calls, [])
  })
})
