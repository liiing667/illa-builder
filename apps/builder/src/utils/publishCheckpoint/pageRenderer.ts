import type {
  PublishCheckpoint,
  PublishRelease,
  PublicPageResponse,
} from "./types"

export const PUBLIC_PAGE_CACHE_CONTROL = "no-cache, no-store, must-revalidate"

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

export function publicPageCacheKey(appId: string): string {
  return `public-page:${appId}`
}

export function renderPublicAppPage(
  checkpoint: Pick<
    PublishCheckpoint,
    "appId" | "checkpointId" | "targetPublicVersion" | "snapshotFingerprint" | "snapshot" | "includedActionIds"
  >,
): string {
  const { snapshot } = checkpoint
  const actions = snapshot.actions ?? []
  const actionItems = actions
    .map((action) => {
      const isNewCheckpointAction = checkpoint.includedActionIds.includes(
        action.actionId,
      )
      return `      <button type="button"
        class="published-action"
        data-action-id="${escapeHtml(action.actionId)}"
        data-action-name="${escapeHtml(action.name)}"
        data-action-type="${escapeHtml(action.actionType ?? "action")}"
        data-in-checkpoint="${isNewCheckpointAction ? "true" : "false"}">
        ${escapeHtml(action.name)}
      </button>`
    })
    .join("\n")

  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="public-app-id" content="${escapeHtml(checkpoint.appId)}" />
    <meta name="public-version" content="${checkpoint.targetPublicVersion}" />
    <meta name="publish-checkpoint-id" content="${escapeHtml(checkpoint.checkpointId)}" />
    <meta name="snapshot-fingerprint" content="${escapeHtml(checkpoint.snapshotFingerprint)}" />
    <title>${escapeHtml(snapshot.appName)} · 公开页 v${checkpoint.targetPublicVersion}</title>
  </head>
  <body
    data-public-app-id="${escapeHtml(checkpoint.appId)}"
    data-public-version="${checkpoint.targetPublicVersion}"
    data-publish-checkpoint-id="${escapeHtml(checkpoint.checkpointId)}"
    data-snapshot-fingerprint="${escapeHtml(checkpoint.snapshotFingerprint)}"
    data-action-count="${actions.length}"
  >
    <main id="public-app">
      <header>
        <h1>${escapeHtml(snapshot.appName)}</h1>
        <p class="public-version-line" id="public-version-marker">
          PUBLIC_VERSION=${checkpoint.targetPublicVersion}
          CHECKPOINT=${escapeHtml(checkpoint.checkpointId)}
        </p>
      </header>
      <section id="published-actions" aria-label="已发布操作">
        <h2>已发布操作</h2>
${actionItems}
      </section>
      <footer>
        <p>由应用发布检查点生成；版本号仅在构建回执成功并提交公开版本后递增。</p>
      </footer>
    </main>
  </body>
</html>
`
}

export function createPublicPageResponse(
  release: Pick<
    PublishRelease,
    | "appId"
    | "version"
    | "checkpointId"
    | "snapshotFingerprint"
    | "pageHtml"
    | "publishedAt"
  >,
  now: number,
): PublicPageResponse {
  const cacheKey = publicPageCacheKey(release.appId)
  return {
    cacheKey,
    appId: release.appId,
    version: release.version,
    checkpointId: release.checkpointId,
    snapshotFingerprint: release.snapshotFingerprint,
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": PUBLIC_PAGE_CACHE_CONTROL,
      "x-public-version": String(release.version),
      "x-publish-checkpoint-id": release.checkpointId,
      "x-snapshot-fingerprint": release.snapshotFingerprint,
      "x-published-at": release.publishedAt,
    },
    body: release.pageHtml,
    storedAt: now,
  }
}

export function extractMetaContent(html: string, name: string): string {
  const patterns = [
    new RegExp(
      `<meta[^>]+name=["']${name}["'][^>]*content=["']([^"']*)["']`,
      "i",
    ),
    new RegExp(
      `<meta[^>]+content=["']([^"']*)["'][^>]+name=["']${name}["']`,
      "i",
    ),
  ]
  for (const pattern of patterns) {
    const match = html.match(pattern)
    if (match?.[1] !== undefined) {
      return match[1]
    }
  }
  return ""
}

export function extractBodyDataAttribute(
  html: string,
  attribute: string,
): string {
  const pattern = new RegExp(
    `<body[^>]+${attribute}=["']([^"']*)["']`,
    "i",
  )
  return html.match(pattern)?.[1] ?? ""
}

export function extractPublishedActionIds(html: string): string[] {
  const ids = new Set<string>()
  const pattern = /<button[^>]+data-action-id=["']([^"']+)["'][^>]*>/gi
  let match: RegExpExecArray | null
  while ((match = pattern.exec(html)) !== null) {
    if (match[1]) {
      ids.add(match[1])
    }
  }
  return [...ids]
}

export function parsePublicPageMarkers(html: string): {
  publicVersion: number
  checkpointId: string
  snapshotFingerprint: string
  appId: string
  actionIds: string[]
  markers: Record<string, string>
} {
  const versionRaw =
    extractBodyDataAttribute(html, "data-public-version") ||
    extractMetaContent(html, "public-version")
  const publicVersion = Number.parseInt(versionRaw, 10)
  return {
    publicVersion: Number.isFinite(publicVersion) ? publicVersion : -1,
    checkpointId:
      extractBodyDataAttribute(html, "data-publish-checkpoint-id") ||
      extractMetaContent(html, "publish-checkpoint-id"),
    snapshotFingerprint:
      extractBodyDataAttribute(html, "data-snapshot-fingerprint") ||
      extractMetaContent(html, "snapshot-fingerprint"),
    appId:
      extractBodyDataAttribute(html, "data-public-app-id") ||
      extractMetaContent(html, "public-app-id"),
    actionIds: extractPublishedActionIds(html),
    markers: {
      publicVersion: versionRaw,
      checkpointId:
        extractBodyDataAttribute(html, "data-publish-checkpoint-id") ||
        extractMetaContent(html, "publish-checkpoint-id"),
      snapshotFingerprint:
        extractBodyDataAttribute(html, "data-snapshot-fingerprint") ||
        extractMetaContent(html, "snapshot-fingerprint"),
      appId:
        extractBodyDataAttribute(html, "data-public-app-id") ||
        extractMetaContent(html, "public-app-id"),
    },
  }
}
