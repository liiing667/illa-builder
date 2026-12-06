import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type {
  ActionContent,
  ActionItem,
  Agent,
  Resource,
  ResourceContent,
} from "@illa-public/public-types"
import {
  generateDuplicateName,
  planAppInstantiation,
  rewriteActionReferences,
} from "../planInstantiation"

const makeAction = (
  overrides: Partial<ActionItem<ActionContent>>,
): ActionItem<ActionContent> =>
  ({
    actionID: overrides.actionID ?? "action-id",
    displayName: overrides.displayName ?? "action1",
    actionType: overrides.actionType ?? "postgresql",
    resourceID: "resourceID" in overrides ? overrides.resourceID : "resource-1",
    content: overrides.content ?? ({} as ActionContent),
    triggerMode: "manually",
    isVirtualResource: false,
    config: { public: false },
  } as ActionItem<ActionContent>)

const makeResource = (
  overrides: Partial<Resource<ResourceContent>>,
): Resource<ResourceContent> =>
  ({
    resourceID: overrides.resourceID ?? "resource-1",
    resourceName: overrides.resourceName ?? "Orders DB",
    resourceType: overrides.resourceType ?? "postgresql",
    content: overrides.content ?? ({ host: "db.example.com" } as never),
  } as Resource<ResourceContent>)

const makeAgent = (overrides: Partial<Agent>): Agent =>
  ({
    aiAgentID: overrides.aiAgentID ?? "agent-1",
    name: overrides.name ?? "Support agent",
  } as Agent)

describe("planAppInstantiation", () => {
  it("plans one resource copy per distinct referenced resource", () => {
    const plan = planAppInstantiation({
      actions: [
        makeAction({ actionID: "a1", resourceID: "r1" }),
        makeAction({
          actionID: "a2",
          displayName: "action2",
          resourceID: "r1",
        }),
        makeAction({
          actionID: "a3",
          displayName: "action3",
          resourceID: "r2",
        }),
      ],
      resources: [
        makeResource({ resourceID: "r1", resourceName: "DB one" }),
        makeResource({ resourceID: "r2", resourceName: "DB two" }),
      ],
      agents: [],
    })

    assert.equal(plan.resourcePlans.length, 2)
    assert.equal(plan.actionRewritePlans.length, 3)
    assert.deepEqual(
      plan.resourcePlans.map((item) => item.copiedResourceName),
      ["DB one Copy", "DB two Copy"],
    )
  })

  it("keeps virtual actions untouched and never rewrites them", () => {
    const plan = planAppInstantiation({
      actions: [
        makeAction({
          actionID: "g1",
          displayName: "state1",
          actionType: "globalData",
          resourceID: undefined,
          isVirtualResource: true,
        }),
        makeAction({
          actionID: "t1",
          displayName: "transformer1",
          actionType: "transformer",
          resourceID: undefined,
          isVirtualResource: true,
        }),
        makeAction({
          actionID: "d1",
          displayName: "drive1",
          actionType: "illadrive",
          resourceID: undefined,
        }),
      ],
      resources: [],
      agents: [],
    })

    assert.equal(plan.resourcePlans.length, 0)
    assert.equal(plan.actionRewritePlans.length, 0)
    assert.equal(plan.passthroughActions.length, 3)
  })

  it("plans ai agents separately and records the rewrite", () => {
    const plan = planAppInstantiation({
      actions: [
        makeAction({
          actionID: "aa1",
          actionType: "aiagent",
          resourceID: "agent-1",
          isVirtualResource: true,
        }),
      ],
      resources: [],
      agents: [makeAgent({ aiAgentID: "agent-1" })],
    })

    assert.equal(plan.agentPlans.length, 1)
    assert.equal(plan.actionRewritePlans[0].sourceResourceID, "agent-1")
  })

  it("keeps actions pointing at already-deleted resources as passthrough", () => {
    const plan = planAppInstantiation({
      actions: [makeAction({ actionID: "a1", resourceID: "gone" })],
      resources: [],
      agents: [],
    })

    assert.equal(plan.resourcePlans.length, 0)
    assert.equal(plan.passthroughActions.length, 1)
  })

  it("deduplicates copied resource names against existing team resources", () => {
    const plan = planAppInstantiation({
      actions: [makeAction({ resourceID: "r1" })],
      resources: [
        makeResource({
          resourceID: "r1",
          resourceName: "Orders DB",
        }),
        makeResource({
          resourceID: "r2",
          resourceName: "Orders DB Copy",
        }),
      ],
      agents: [],
    })

    assert.equal(plan.resourcePlans[0].copiedResourceName, "Orders DB Copy 2")
  })
})

describe("rewriteActionReferences", () => {
  it("binds every rewritten action to the copied resource identity", () => {
    const plan = planAppInstantiation({
      actions: [
        makeAction({
          actionID: "a1",
          displayName: "query1",
          resourceID: "r1",
        }),
        makeAction({
          actionID: "g1",
          displayName: "state1",
          actionType: "globalData",
          resourceID: undefined,
        }),
      ],
      resources: [makeResource({ resourceID: "r1" })],
      agents: [],
    })

    const created = rewriteActionReferences(plan, { r1: "r1-new" })

    assert.equal(created.length, 2)
    const rewritten = created.find((item) => item.displayName === "query1")
    assert.equal(rewritten?.resourceID, "r1-new")
    assert.equal("actionID" in (rewritten as object), false)
    const passthrough = created.find((item) => item.displayName === "state1")
    assert.equal(passthrough?.resourceID, undefined)
  })

  it("throws when the copied identity for a rewrite is missing", () => {
    const plan = planAppInstantiation({
      actions: [makeAction({ resourceID: "r1" })],
      resources: [makeResource({ resourceID: "r1" })],
      agents: [],
    })

    assert.throws(
      () => rewriteActionReferences(plan, {}),
      /Missing copied identity/,
    )
  })
})

describe("generateDuplicateName", () => {
  it("appends the copy suffix and respects the length limit", () => {
    assert.equal(generateDuplicateName("Billing"), "Billing Copy")
    const longName = "x".repeat(200)
    assert.equal(generateDuplicateName(longName).length, 128)
    assert.ok(generateDuplicateName(longName).endsWith(" Copy"))
  })
})
