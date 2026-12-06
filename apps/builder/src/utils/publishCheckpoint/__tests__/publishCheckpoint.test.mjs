import assert from "node:assert/strict"
import { test } from "node:test"

import {
  IsolatedBrowserContext,
  PublicCacheStore,
  PublicPageGateway,
  PublicVersionStore,
  canonicalStringify,
  freezePublishCheckpoint,
  parsePublicPageMarkers,
  publishAppWithCheckpoint,
  renderPublicAppPage,
  stableFingerprint,
} from "../index.ts"

const APP_ID = "app-69075-unit"
const NEW_ACTION_ID = "new-operation-69075"
const UNSAVED_MARKER = "UNSAVED_DRAFT_69075"

const savedSnapshotV1 = {
  appId: APP_ID,
  appName: "发布检查点单元应用",
  savedRevision: 12,
  savedAt: "2026-12-07T01:00:00.000Z",
  pages: [{ pageId: "home", name: "首页" }],
  actions: [
    {
      actionId: "legacy-operation",
      name: "旧操作",
      actionType: "query",
      savedAt: "2026-12-07T01:00:00.000Z",
      config: { url: "https://example.test/old" },
    },
  ],
}

const savedSnapshotV2 = {
  ...savedSnapshotV1,
  savedRevision: 13,
  savedAt: "2026-12-07T02:00:00.000Z",
  actions: [
    ...savedSnapshotV1.actions,
    {
      actionId: NEW_ACTION_ID,
      name: "新增操作-发布检查点-69075",
      actionType: "transformer",
      savedAt: "2026-12-07T02:00:00.000Z",
      config: { marker: NEW_ACTION_ID },
    },
  ],
}

const pendingChanges = [
  {
    changeId: "pending-unsaved-69075",
    kind: "action",
    targetId: "draft-only-action",
    summary: UNSAVED_MARKER,
    createdAt: "2026-12-07T02:05:00.000Z",
  },
]

function successfulBuilder() {
  return async (checkpoint) => ({
    receiptId: `rcpt-${checkpoint.targetPublicVersion}-unit`,
    builder: "unit-build",
    appId: checkpoint.appId,
    checkpointId: checkpoint.checkpointId,
    targetPublicVersion: checkpoint.targetPublicVersion,
    status: "success",
    startedAt: checkpoint.frozenAt,
    finishedAt: "2026-12-07T02:01:00.000Z",
    durationMs: 12,
    artifactDigest: `sha256:${checkpoint.snapshotFingerprint}`,
    actionCount: checkpoint.includedActionIds.length,
    actionIds: [...checkpoint.includedActionIds],
    pageHtml: renderPublicAppPage(checkpoint),
  })
}

test("freeze excludes unsaved pending changes and targets the next version", () => {
  const checkpoint = freezePublishCheckpoint({
    appId: APP_ID,
    confirmedAt: "2026-12-07T02:06:00.000Z",
    basePublicVersion: 1,
    savedSnapshot: savedSnapshotV2,
    pendingChanges,
    fingerprint: "fixed-fingerprint",
  })

  assert.equal(checkpoint.targetPublicVersion, 2)
  assert.equal(checkpoint.basePublicVersion, 1)
  assert.equal(checkpoint.snapshotFingerprint, "fixed-fingerprint")
  assert.deepEqual(checkpoint.includedActionIds, [
    "legacy-operation",
    NEW_ACTION_ID,
  ])
  assert.deepEqual(checkpoint.excludedPendingChangeIds, ["pending-unsaved-69075"])
  assert.equal(checkpoint.snapshot.actions.length, 2)
  assert.throws(() => {
    checkpoint.snapshot.actions.push({ actionId: "mutated", name: "x", savedAt: "" })
  })
})

test("canonical fingerprints are stable and sensitive to saved content", () => {
  const a = canonicalStringify({ b: 1, a: { y: 2, x: 3 } })
  const b = canonicalStringify({ a: { x: 3, y: 2 }, b: 1 })
  assert.equal(a, b)
  assert.equal(stableFingerprint(a), stableFingerprint(b))
  assert.notEqual(
    stableFingerprint(canonicalStringify(savedSnapshotV1)),
    stableFingerprint(canonicalStringify(savedSnapshotV2)),
  )
})

test("failed build does not advance version or invalidate cache", async () => {
  const cache = new PublicCacheStore()
  const store = new PublicVersionStore()
  const oldCheckpoint = freezePublishCheckpoint({
    appId: APP_ID,
    confirmedAt: "2026-12-07T01:30:00.000Z",
    basePublicVersion: 1,
    savedSnapshot: savedSnapshotV1,
  })
  const oldHtml = renderPublicAppPage(oldCheckpoint)
  const oldResponse = {
    cacheKey: `public-page:${APP_ID}`,
    appId: APP_ID,
    version: 1,
    checkpointId: oldCheckpoint.checkpointId,
    snapshotFingerprint: oldCheckpoint.snapshotFingerprint,
    status: 200,
    headers: {},
    body: oldHtml,
    storedAt: 1,
  }
  cache.set(oldResponse.cacheKey, oldResponse, {
    tags: [`app:${APP_ID}`, `public-app:${APP_ID}`],
    now: 1,
  })
  store.commitRelease({
    appId: APP_ID,
    version: 1,
    checkpointId: oldCheckpoint.checkpointId,
    snapshotFingerprint: oldCheckpoint.snapshotFingerprint,
    receiptId: "rcpt-v1",
    artifactDigest: "sha256-old",
    status: "committed",
    publishedAt: "2026-12-07T01:01:00.000Z",
    actionIds: ["legacy-operation"],
    pageHtml: oldHtml,
    cacheTags: [`app:${APP_ID}`, `public-app:${APP_ID}`, "version:1"],
    response: oldResponse,
  })

  const result = await publishAppWithCheckpoint({
    appId: APP_ID,
    confirmedAt: "2026-12-07T02:10:00.000Z",
    basePublicVersion: 1,
    savedSnapshot: savedSnapshotV2,
    pendingChanges,
    store,
    cache,
    now: () => 10_000,
    builder: async () => ({
      receiptId: "rcpt-failed",
      builder: "unit-build",
      appId: APP_ID,
      checkpointId: "ignored",
      targetPublicVersion: 2,
      status: "failure",
      startedAt: "2026-12-07T02:10:00.000Z",
      finishedAt: "2026-12-07T02:10:01.000Z",
      durationMs: 1000,
      artifactDigest: "",
      actionCount: 2,
      actionIds: ["legacy-operation", NEW_ACTION_ID],
      errorCode: "BUILD_FAILED_69075",
      errorMessage: "simulated build failure",
    }),
  })

  assert.equal(result.outcome, "failed")
  assert.equal(store.getCurrentVersion(APP_ID), 1)
  assert.equal(store.getRelease(APP_ID, 2), undefined)
  assert.equal(store.getFailedAttempts(APP_ID).length, 1)
  assert.equal(cache.has(`public-page:${APP_ID}`), true)
  assert.equal(cache.get(`public-page:${APP_ID}`)?.version, 1)
})

test("successful publish advances version, purges cache, and second browser sees new action", async () => {
  const cache = new PublicCacheStore()
  const store = new PublicVersionStore()
  const gateway = new PublicPageGateway(store, cache)
  const secondBrowser = new IsolatedBrowserContext(
    "browser-second-69075",
    "第二浏览器",
    gateway,
  )

  const v1Checkpoint = freezePublishCheckpoint({
    appId: APP_ID,
    confirmedAt: "2026-12-07T01:00:00.000Z",
    basePublicVersion: 0,
    savedSnapshot: savedSnapshotV1,
  })
  const v1Html = renderPublicAppPage(v1Checkpoint)
  const v1Release = {
    appId: APP_ID,
    version: 1,
    checkpointId: v1Checkpoint.checkpointId,
    snapshotFingerprint: v1Checkpoint.snapshotFingerprint,
    receiptId: "rcpt-v1",
    artifactDigest: "sha256-old",
    status: "committed",
    publishedAt: "2026-12-07T01:01:00.000Z",
    actionIds: ["legacy-operation"],
    pageHtml: v1Html,
    cacheTags: [`app:${APP_ID}`, `public-app:${APP_ID}`, "version:1"],
    response: {
      cacheKey: `public-page:${APP_ID}`,
      appId: APP_ID,
      version: 1,
      checkpointId: v1Checkpoint.checkpointId,
      snapshotFingerprint: v1Checkpoint.snapshotFingerprint,
      status: 200,
      headers: {},
      body: v1Html,
      storedAt: 1,
    },
  }
  store.commitRelease(v1Release)
  cache.set(v1Release.response.cacheKey, v1Release.response, {
    tags: v1Release.cacheTags,
    now: 1,
  })

  const beforePublish = await secondBrowser.openPublicPage(APP_ID, {
    requestedAt: "2026-12-07T02:00:30.000Z",
    now: 2,
    newOperationActionId: NEW_ACTION_ID,
    unsavedLeakMarker: UNSAVED_MARKER,
  })
  assert.equal(beforePublish.publicVersion, 1)
  assert.equal(beforePublish.servedFromCache, true)
  assert.equal(beforePublish.hasNewOperation, false)

  const result = await publishAppWithCheckpoint({
    appId: APP_ID,
    confirmedAt: "2026-12-07T02:06:00.000Z",
    basePublicVersion: 1,
    savedSnapshot: savedSnapshotV2,
    pendingChanges,
    store,
    cache,
    builder: successfulBuilder(),
    now: () => 20_000,
  })

  assert.equal(result.outcome, "published")
  assert.equal(store.getCurrentVersion(APP_ID), 2)
  assert.equal(result.receipt.status, "success")
  assert.equal(result.receipt.targetPublicVersion, 2)
  assert.equal(result.release?.version, 2)
  assert.ok(result.cacheInvalidation)
  assert.ok(result.cacheInvalidation.purgedKeyCount >= 1)
  assert.equal(cache.has(`public-page:${APP_ID}`), false)

  const afterPublish = await secondBrowser.openPublicPage(APP_ID, {
    requestedAt: "2026-12-07T02:06:01.000Z",
    now: 20_001,
    newOperationActionId: NEW_ACTION_ID,
    unsavedLeakMarker: UNSAVED_MARKER,
  })
  assert.equal(afterPublish.publicVersion, 2)
  assert.equal(afterPublish.servedFromCache, false)
  assert.equal(afterPublish.checkpointId, result.checkpoint.checkpointId)
  assert.deepEqual(afterPublish.actionIds, [
    "legacy-operation",
    NEW_ACTION_ID,
  ])
  assert.equal(afterPublish.hasNewOperation, true)
  assert.equal(afterPublish.hasUnsavedLeakMarker, false)

  const parsed = parsePublicPageMarkers(result.release.pageHtml)
  assert.equal(parsed.publicVersion, 2)
  assert.ok(parsed.actionIds.includes(NEW_ACTION_ID))
  assert.ok(!result.release.pageHtml.includes(UNSAVED_MARKER))
})
