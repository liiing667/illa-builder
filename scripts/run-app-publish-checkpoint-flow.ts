import { createHash } from "node:crypto"
import {
  existsSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import {
  IsolatedBrowserContext,
  PublicCacheStore,
  PublicPageGateway,
  PublicVersionStore,
  canonicalStringify,
  publishAppWithCheckpoint,
  renderPublicAppPage,
} from "../apps/builder/src/utils/publishCheckpoint/index.ts"
import type {
  AppCanvasSnapshot,
  BrowserPageObservation,
} from "../apps/builder/src/utils/publishCheckpoint/index.ts"

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, "..")
const artifactRoot = join(
  root,
  "artifacts",
  "app-publish-checkpoint-cache-invalidation",
)
const publicDir = join(artifactRoot, "public")
const receiptDir = join(artifactRoot, "receipts")
const browserDir = join(artifactRoot, "browser")
const cacheDir = join(artifactRoot, "cache")

const UID = "69075"
const APP_ID = `app-${UID}-publish-checkpoint`
const NEW_ACTION_ID = `action-new-operation-${UID}`
const LEGACY_ACTION_ID = `action-legacy-operation-${UID}`
const UNSAVED_CHANGE_ID = `pending-unsaved-${UID}`
const UNSAVED_MARKER = `UNSAVED_EDIT_${UID}_DO_NOT_PUBLISH`

interface CheckRecord {
  name: string
  passed: boolean
  detail?: unknown
}

interface EventRecord {
  at: string
  phase: string
  message: string
}

const checks: CheckRecord[] = []
const events: EventRecord[] = []
const browserObservations: BrowserPageObservation[] = []

const sha256 = (value: string): string =>
  createHash("sha256").update(value).digest("hex")

const writeJson = (path: string, value: unknown): void => {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, "utf8")
}

const event = (phase: string, message: string): void => {
  const record = { at: new Date().toISOString(), phase, message }
  events.push(record)
  console.log(`[${phase}] ${message}`)
}

const check = (
  name: string,
  condition: unknown,
  detail?: unknown,
): asserts condition => {
  const passed = Boolean(condition)
  checks.push({ name, passed, ...(detail !== undefined ? { detail } : {}) })
  console.log(`${passed ? "PASS" : "FAIL"}: ${name}`)
  if (!passed) {
    throw new Error(`Flow check failed: ${name}`)
  }
}

const baselineSnapshot: AppCanvasSnapshot = {
  appId: APP_ID,
  appName: `发布检查点应用-${UID}`,
  savedRevision: 101,
  savedAt: "2026-12-07T01:00:00.000Z",
  pages: [{ pageId: "home", name: "首页", path: "/home" }],
  components: {
    root: {
      id: "root",
      type: "container",
      displayName: "首页画布",
    },
  },
  actions: [
    {
      actionId: LEGACY_ACTION_ID,
      name: "旧操作-发布前版本",
      actionType: "query",
      savedAt: "2026-12-07T01:00:00.000Z",
      config: {
        method: "GET",
        url: "https://api.example.invalid/legacy",
      },
    },
  ],
}

const updatedSavedSnapshot: AppCanvasSnapshot = {
  ...baselineSnapshot,
  savedRevision: 102,
  savedAt: "2026-12-07T07:12:00.000+08:00",
  actions: [
    ...baselineSnapshot.actions,
    {
      actionId: NEW_ACTION_ID,
      name: `新增操作-发布检查点-${UID}`,
      actionType: "transformer",
      savedAt: "2026-12-07T07:12:00.000+08:00",
      fingerprint: sha256(NEW_ACTION_ID),
      config: {
        marker: NEW_ACTION_ID,
        operation: "publish-checkpoint-verify",
        visibleOnPublicPage: true,
      },
    },
  ],
}

const unsavedPendingChanges = [
  {
    changeId: UNSAVED_CHANGE_ID,
    kind: "action" as const,
    targetId: "draft-only-action-not-saved",
    summary: UNSAVED_MARKER,
    createdAt: "2026-12-07T07:13:30.000+08:00",
  },
]

const createBuilder = (options: { failFirstBuild?: boolean } = {}) => {
  let calls = 0
  return async (checkpoint: import("../apps/builder/src/utils/publishCheckpoint/index.ts").PublishCheckpoint) => {
    calls += 1
    const startedAt = new Date().toISOString()
    await new Promise((resolve) => setTimeout(resolve, 5))

    if (options.failFirstBuild && calls === 1) {
      return {
        receiptId: `build-receipt-${UID}-failed-${calls}`,
        builder: "illa-local-build-checkpoint",
        appId: checkpoint.appId,
        checkpointId: checkpoint.checkpointId,
        targetPublicVersion: checkpoint.targetPublicVersion,
        status: "failure" as const,
        startedAt,
        finishedAt: new Date().toISOString(),
        durationMs: 5,
        artifactDigest: "",
        actionCount: checkpoint.includedActionIds.length,
        actionIds: [...checkpoint.includedActionIds],
        errorCode: `BUILD_CHECKPOINT_FAILED_${UID}`,
        errorMessage:
          "Simulated build receipt failure before public version commit",
      }
    }

    const pageHtml = renderPublicAppPage(checkpoint)
    return {
      receiptId: `build-receipt-${UID}-v${checkpoint.targetPublicVersion}-${calls}`,
      builder: "illa-local-build-checkpoint",
      appId: checkpoint.appId,
      checkpointId: checkpoint.checkpointId,
      targetPublicVersion: checkpoint.targetPublicVersion,
      status: "success" as const,
      startedAt,
      finishedAt: new Date().toISOString(),
      durationMs: 5,
      artifactDigest: `sha256:${sha256(pageHtml)}`,
      actionCount: checkpoint.includedActionIds.length,
      actionIds: [...checkpoint.includedActionIds],
      pageHtml,
    }
  }
}

async function main(): Promise<void> {
  rmSync(artifactRoot, { recursive: true, force: true })
  mkdirSync(publicDir, { recursive: true })
  mkdirSync(receiptDir, { recursive: true })
  mkdirSync(browserDir, { recursive: true })
  mkdirSync(cacheDir, { recursive: true })

  event("flow-start", "应用发布检查点与公开缓存失效流程开始")

  const cache = new PublicCacheStore()
  const store = new PublicVersionStore()
  const gateway = new PublicPageGateway(store, cache)
  const secondBrowser = new IsolatedBrowserContext(
    `browser-second-${UID}`,
    "第二浏览器（独立浏览器上下文）",
    gateway,
    `Mozilla/5.0 (X11; Linux x86_64) CodexPublishCheckpoint/${UID} Chrome/120 Headless`,
  )

  const baselineFingerprint = sha256(canonicalStringify(baselineSnapshot))
  const baselinePublish = await publishAppWithCheckpoint({
    appId: APP_ID,
    confirmedAt: "2026-12-07T07:10:00.000+08:00",
    basePublicVersion: 0,
    savedSnapshot: baselineSnapshot,
    fingerprint: baselineFingerprint,
    store,
    cache,
    builder: createBuilder(),
  })

  check("baseline-publish-succeeded", baselinePublish.outcome === "published", {
    receiptId: baselinePublish.receipt.receiptId,
    version: baselinePublish.release?.version,
  })
  check("baseline-public-version-is-1", store.getCurrentVersion(APP_ID) === 1)
  check("baseline-build-receipt-version-1", baselinePublish.receipt.targetPublicVersion === 1)

  writeFileSync(
    join(publicDir, "public-app-v1.html"),
    baselinePublish.release?.pageHtml ?? "",
    "utf8",
  )

  const secondBeforeFirstLoad = await secondBrowser.openPublicPage(APP_ID, {
    requestedAt: "2026-12-07T07:10:05.000+08:00",
    newOperationActionId: NEW_ACTION_ID,
    unsavedLeakMarker: UNSAVED_MARKER,
  })
  browserObservations.push(secondBeforeFirstLoad)
  check("second-browser-initial-page-v1", secondBeforeFirstLoad.publicVersion === 1, secondBeforeFirstLoad)
  check(
    "second-browser-initial-page-has-legacy-action",
    secondBeforeFirstLoad.actionIds.includes(LEGACY_ACTION_ID),
    secondBeforeFirstLoad.actionIds,
  )
  check(
    "second-browser-initial-page-missing-new-action",
    !secondBeforeFirstLoad.actionIds.includes(NEW_ACTION_ID),
  )
  check("second-browser-initial-cache-miss", secondBeforeFirstLoad.servedFromCache === false)

  const secondBeforeReload = await secondBrowser.openPublicPage(APP_ID, {
    requestedAt: "2026-12-07T07:10:06.000+08:00",
    newOperationActionId: NEW_ACTION_ID,
    unsavedLeakMarker: UNSAVED_MARKER,
  })
  browserObservations.push(secondBeforeReload)
  check("second-browser-reload-hits-v1-cache", secondBeforeReload.servedFromCache === true)
  check("second-browser-reload-still-v1", secondBeforeReload.publicVersion === 1)

  check(
    "new-operation-is-in-saved-snapshot",
    updatedSavedSnapshot.actions.some((action) => action.actionId === NEW_ACTION_ID),
  )
  check(
    "unsaved-marker-is-not-in-saved-snapshot",
    !canonicalStringify(updatedSavedSnapshot).includes(UNSAVED_MARKER),
  )
  check(
    "unsaved-pending-change-carries-marker",
    unsavedPendingChanges[0].summary === UNSAVED_MARKER,
  )

  const candidateCheckpoint = await publishAppWithCheckpoint({
    appId: APP_ID,
    confirmedAt: "2026-12-07T07:14:00.000+08:00",
    basePublicVersion: 1,
    savedSnapshot: updatedSavedSnapshot,
    pendingChanges: unsavedPendingChanges,
    fingerprint: sha256(canonicalStringify(updatedSavedSnapshot)),
    store,
    cache,
    builder: createBuilder({ failFirstBuild: true }),
  })

  check("failed-attempt-outcome-is-failed", candidateCheckpoint.outcome === "failed", {
    errorCode: candidateCheckpoint.failedAttempt?.errorCode,
  })
  check(
    "failed-build-receipt-records-error",
    candidateCheckpoint.receipt.status === "failure" &&
      candidateCheckpoint.receipt.errorCode === `BUILD_CHECKPOINT_FAILED_${UID}`,
    candidateCheckpoint.receipt,
  )
  check("failed-attempt-targeted-v2", candidateCheckpoint.checkpoint.targetPublicVersion === 2)
  check(
    "failed-checkpoint-froze-new-action",
    candidateCheckpoint.checkpoint.includedActionIds.includes(NEW_ACTION_ID),
  )
  check(
    "failed-checkpoint-excluded-unsaved-change",
    candidateCheckpoint.checkpoint.excludedPendingChangeIds.includes(UNSAVED_CHANGE_ID),
  )
  check("version-stays-1-after-failed-build", store.getCurrentVersion(APP_ID) === 1)
  check("no-v2-release-after-failed-build", store.getRelease(APP_ID, 2) === undefined)
  check(
    "failed-attempt-marked-version-not-advanced",
    candidateCheckpoint.failedAttempt?.versionAdvanced === false,
  )
  check(
    "cache-was-not-invalidated-by-failure",
    cache.get(`public-page:${APP_ID}`)?.version === 1 &&
      candidateCheckpoint.cacheInvalidation === undefined,
  )

  const secondAfterFailure = await secondBrowser.openPublicPage(APP_ID, {
    requestedAt: "2026-12-07T07:14:02.000+08:00",
    newOperationActionId: NEW_ACTION_ID,
    unsavedLeakMarker: UNSAVED_MARKER,
  })
  browserObservations.push(secondAfterFailure)
  check("second-browser-after-failure-still-v1", secondAfterFailure.publicVersion === 1)
  check("second-browser-after-failure-cache-hit", secondAfterFailure.servedFromCache === true)
  check(
    "second-browser-after-failure-still-missing-new-action",
    !secondAfterFailure.actionIds.includes(NEW_ACTION_ID),
  )

  event("publish-retry", "构建失败未推进版本；修复构建后使用同一冻结快照重试发布 v2")

  const successfulPublish = await publishAppWithCheckpoint({
    appId: APP_ID,
    confirmedAt: "2026-12-07T07:15:00.000+08:00",
    basePublicVersion: 1,
    savedSnapshot: updatedSavedSnapshot,
    pendingChanges: unsavedPendingChanges,
    fingerprint: sha256(canonicalStringify(updatedSavedSnapshot)),
    store,
    cache,
    builder: createBuilder(),
  })

  check("successful-publish-outcome", successfulPublish.outcome === "published", {
    receiptId: successfulPublish.receipt.receiptId,
  })
  check("successful-build-receipt-status", successfulPublish.receipt.status === "success")
  check("successful-build-receipt-version-2", successfulPublish.receipt.targetPublicVersion === 2)
  check(
    "successful-build-receipt-contains-new-operation",
    successfulPublish.receipt.actionIds.includes(NEW_ACTION_ID),
    successfulPublish.receipt.actionIds,
  )
  check("public-version-advanced-to-2", store.getCurrentVersion(APP_ID) === 2)
  check(
    "committed-release-matches-checkpoint",
    successfulPublish.release?.version === 2 &&
      successfulPublish.release.checkpointId === successfulPublish.checkpoint.checkpointId,
  )
  check(
    "cache-invalidation-report-exists",
    Boolean(successfulPublish.cacheInvalidation),
    successfulPublish.cacheInvalidation,
  )
  check(
    "canonical-public-cache-key-purged",
    successfulPublish.cacheInvalidation?.cacheKeys.includes(`public-page:${APP_ID}`) === true &&
      successfulPublish.cacheInvalidation.purgedKeyCount >= 1,
  )
  check(
    "app-cache-tags-purged",
    successfulPublish.cacheInvalidation?.cacheTags.includes(`app:${APP_ID}`) === true &&
      successfulPublish.cacheInvalidation?.cacheTags.includes(`public-app:${APP_ID}`) === true,
  )
  check("canonical-cache-miss-after-invalidation", cache.has(`public-page:${APP_ID}`) === false)

  const v2Html = successfulPublish.release?.pageHtml ?? ""
  writeFileSync(join(publicDir, "public-app-v2.html"), v2Html, "utf8")
  check("v2-html-file-has-version-marker", v2Html.includes('data-public-version="2"'))
  check("v2-html-file-has-new-operation", v2Html.includes(`data-action-id="${NEW_ACTION_ID}"`))
  check("v2-html-file-has-new-operation-label", v2Html.includes(`新增操作-发布检查点-${UID}`))
  check("v2-html-file-keeps-legacy-operation", v2Html.includes(`data-action-id="${LEGACY_ACTION_ID}"`))
  check("v2-html-file-excludes-unsaved-marker", !v2Html.includes(UNSAVED_MARKER))

  const secondAfterPublish = await secondBrowser.openPublicPage(APP_ID, {
    requestedAt: "2026-12-07T07:15:01.000+08:00",
    newOperationActionId: NEW_ACTION_ID,
    unsavedLeakMarker: UNSAVED_MARKER,
  })
  browserObservations.push(secondAfterPublish)
  check("second-browser-after-publish-sees-v2", secondAfterPublish.publicVersion === 2, secondAfterPublish)
  check(
    "second-browser-after-publish-checkpoint-matches-receipt",
    secondAfterPublish.checkpointId === successfulPublish.checkpoint.checkpointId,
  )
  check(
    "second-browser-after-publish-action-list",
    secondAfterPublish.actionIds.includes(LEGACY_ACTION_ID) &&
      secondAfterPublish.actionIds.includes(NEW_ACTION_ID) &&
      secondAfterPublish.actionIds.length === 2,
    secondAfterPublish.actionIds,
  )
  check("second-browser-detects-new-operation", secondAfterPublish.hasNewOperation === true)
  check("second-browser-no-unsaved-leak", secondAfterPublish.hasUnsavedLeakMarker === false)
  check("second-browser-cache-miss-after-purge", secondAfterPublish.servedFromCache === false)

  const secondAfterPublishReload = await secondBrowser.openPublicPage(APP_ID, {
    requestedAt: "2026-12-07T07:15:02.000+08:00",
    newOperationActionId: NEW_ACTION_ID,
    unsavedLeakMarker: UNSAVED_MARKER,
  })
  browserObservations.push(secondAfterPublishReload)
  check("second-browser-reload-after-publish-stays-v2", secondAfterPublishReload.publicVersion === 2)
  check("second-browser-reload-uses-repopulated-cache", secondAfterPublishReload.servedFromCache === true)
  check("second-browser-reload-still-has-new-operation", secondAfterPublishReload.hasNewOperation)

  const receiptEnvelope = {
    flow: "应用发布检查点与公开缓存失效",
    uid: UID,
    appId: APP_ID,
    generatedAt: new Date().toISOString(),
    buildReceipt: successfulPublish.receipt,
    publicVersion: successfulPublish.release?.version,
    checkpoint: {
      checkpointId: successfulPublish.checkpoint.checkpointId,
      frozenAt: successfulPublish.checkpoint.frozenAt,
      snapshotFingerprint: successfulPublish.checkpoint.snapshotFingerprint,
      includedActionIds: successfulPublish.checkpoint.includedActionIds,
      excludedPendingChangeIds: successfulPublish.checkpoint.excludedPendingChangeIds,
    },
    cacheInvalidation: successfulPublish.cacheInvalidation,
    secondBrowserVerification: secondAfterPublish,
  }
  writeJson(join(receiptDir, "build-receipt-v2.json"), receiptEnvelope)
  writeJson(join(receiptDir, "checkpoint-v2.json"), successfulPublish.checkpoint)
  writeJson(join(cacheDir, "cache-invalidation-v2.json"), successfulPublish.cacheInvalidation)
  writeJson(join(browserDir, "second-browser-observations.json"), browserObservations)

  const summary = {
    flow: "app-publish-checkpoint-cache-invalidation",
    uid: UID,
    executedAt: new Date().toISOString(),
    result: "PASS",
    checksPassed: checks.filter((item) => item.passed).length,
    checksTotal: checks.length,
    appId: APP_ID,
    initialPublicVersion: 1,
    failedAttemptTargetVersion: 2,
    finalPublicVersion: store.getCurrentVersion(APP_ID),
    newOperationActionId: NEW_ACTION_ID,
    unsavedMarkerExcluded: UNSAVED_MARKER,
    buildReceiptPath: join(receiptDir, "build-receipt-v2.json"),
    publicPagePath: join(publicDir, "public-app-v2.html"),
    secondBrowser: {
      id: secondBrowser.browserId,
      name: secondBrowser.browserName,
      afterPublish: secondAfterPublish,
      afterPublishReload: secondAfterPublishReload,
      observations: browserObservations,
    },
    cacheInvalidation: successfulPublish.cacheInvalidation,
    checks,
    events,
    artifacts: {
      root: artifactRoot,
      buildReceipt: join(receiptDir, "build-receipt-v2.json"),
      checkpoint: join(receiptDir, "checkpoint-v2.json"),
      publicPageV1: join(publicDir, "public-app-v1.html"),
      publicPageV2: join(publicDir, "public-app-v2.html"),
      browserObservations: join(browserDir, "second-browser-observations.json"),
      cacheInvalidation: join(cacheDir, "cache-invalidation-v2.json"),
    },
  }
  writeJson(join(artifactRoot, "flow-summary.json"), summary)

  event(
    "flow-ok",
    `FLOW_OK: ${checks.length} checks passed; public version ${summary.initialPublicVersion} -> ${summary.finalPublicVersion}; second browser verified v2`,
  )
  console.log(`REPORT: ${join(artifactRoot, "flow-summary.json")}`)
}

main().catch((error: unknown) => {
  const failure = {
    flow: "app-publish-checkpoint-cache-invalidation",
    uid: UID,
    executedAt: new Date().toISOString(),
    result: "FAIL",
    checks,
    events,
    error: error instanceof Error ? { name: error.name, message: error.message, stack: error.stack } : String(error),
  }
  mkdirSync(artifactRoot, { recursive: true })
  writeJson(join(artifactRoot, "flow-summary.failed.json"), failure)
  console.error(error)
  process.exitCode = 1
})
