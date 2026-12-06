export type UploadItemStatus = "waiting" | "processing" | "complete" | "error"
export type UploadBatchStatus =
  | "waiting"
  | "processing"
  | "partial"
  | "complete"
  | "failed"
export type UploadResultStatus = "complete"

export interface UploadBatchInput {
  index: number
  queryID: string
  fileID: string
  name: string
  size: number
  contentType?: string
  signedUploadURL?: string
}

export interface UploadResultRow {
  id: string
  name: string
  size: number
  status: UploadResultStatus
}

export interface UploadBatchItem extends UploadBatchInput {
  batchID: string
  status: UploadItemStatus
  total: number
  confirmedOffset: number
  attempts: number
  uploadSessionURL?: string
  result?: UploadResultRow
  error?: string
}

export interface UploadBatch {
  id: string
  actionID: string
  signature: string
  folder: string
  allowAnonymous: boolean
  items: UploadBatchItem[]
}

export interface UploadResumeRange {
  start: number
  end: number
  total: number
  contentRange: string
  queryContentRange: string
}

export interface UploadDetailSnapshot {
  queryID: string
  status: "success" | "error" | "processing" | "waiting"
  loaded: number
  total: number
  fileID: string
  uploadSessionURL?: string
  batchID: string
}

export interface UploadResourceRow {
  id: string
  name: string
  size: number
  status: UploadResultStatus
}

export interface UploadQuotaSnapshot {
  resourceRows: number
  uniqueFileIDs: number
  countedBytes: number
}

const normalizeOffset = (offset: number, total: number) => {
  if (!Number.isFinite(offset) || offset <= 0) return 0
  if (!Number.isFinite(total) || total <= 0) return 0
  return Math.min(Math.floor(offset), total)
}

export const createUploadBatchID = (
  actionID: string,
  timestamp: number = Date.now(),
) => {
  return `${actionID}_${timestamp}`
}

export const createUploadBatchSignature = (
  inputs: Pick<UploadBatchInput, "name" | "size" | "contentType">[],
  folder: string,
) => {
  const fileSignature = inputs
    .map((input) =>
      [input.name, input.size, input.contentType ?? ""].join(":"),
    )
    .join("|")
  return `${folder}|${fileSignature}`
}

export const getUploadContentRange = (offset: number, total: number) => {
  if (!Number.isFinite(total) || total <= 0) return undefined
  const start = normalizeOffset(offset, total)
  if (start >= total) return undefined
  return `bytes ${start}-${total - 1}/${total}`
}

export const getUploadResumeRange = (
  offset: number,
  total: number,
): UploadResumeRange | undefined => {
  if (!Number.isFinite(total) || total <= 0) return undefined
  const start = normalizeOffset(offset, total)
  if (start >= total) return undefined
  return {
    start,
    end: total - 1,
    total,
    contentRange: `bytes ${start}-${total - 1}/${total}`,
    queryContentRange: `bytes */${total}`,
  }
}

export const getConfirmedOffsetFromRange = (
  contentRange: string | undefined,
  total: number,
) => {
  if (!contentRange) return 0
  const match = contentRange.match(/bytes=(\d+)-(\d+)\/(\d+|\*)/)
  if (!match) return 0
  const end = Number(match[2])
  if (!Number.isFinite(end)) return 0
  return normalizeOffset(end + 1, total)
}

const createBatchItem = (
  batchID: string,
  input: UploadBatchInput,
): UploadBatchItem => {
  return {
    ...input,
    batchID,
    status: "waiting",
    total: input.size,
    confirmedOffset: 0,
    attempts: 0,
  }
}

const createResultRow = (item: UploadBatchItem): UploadResultRow => {
  return {
    id: item.fileID,
    name: item.name,
    size: item.total,
    status: "complete",
  }
}

export class UploadBatchRegistry {
  batches = new Map<string, UploadBatch>()

  beginBatch(
    actionID: string,
    signature: string,
    inputs: UploadBatchInput[],
    options: {
      batchID?: string
      folder?: string
      allowAnonymous?: boolean
    } = {},
  ) {
    const existing = this.batches.get(actionID)
    if (existing && existing.signature === signature) {
      return existing
    }
    const batchID = options.batchID ?? createUploadBatchID(actionID)
    const batch: UploadBatch = {
      id: batchID,
      actionID,
      signature,
      folder: options.folder ?? "",
      allowAnonymous: options.allowAnonymous ?? false,
      items: inputs.map((input) => createBatchItem(batchID, input)),
    }
    this.batches.set(actionID, batch)
    return batch
  }

  getBatch(actionID: string) {
    return this.batches.get(actionID)
  }

  getItem(queryID: string) {
    for (const batch of this.batches.values()) {
      const item = batch.items.find((candidate) => candidate.queryID === queryID)
      if (item) return item
    }
    return undefined
  }

  beginAttempt(queryID: string) {
    const item = this.getItem(queryID)
    if (!item || item.status === "complete") return item
    item.status = "processing"
    item.attempts += 1
    item.error = undefined
    return item
  }

  updateProgress(queryID: string, loaded: number) {
    const item = this.getItem(queryID)
    if (!item || item.status === "complete") return item
    item.confirmedOffset = normalizeOffset(
      Math.max(item.confirmedOffset, loaded),
      item.total,
    )
    if (item.confirmedOffset > 0) {
      item.status = "processing"
    }
    return item
  }

  recordSession(queryID: string, uploadSessionURL: string) {
    const item = this.getItem(queryID)
    if (!item) return undefined
    item.uploadSessionURL = uploadSessionURL
    return item
  }

  markFailed(
    queryID: string,
    details: {
      uploadSessionURL?: string
      confirmedOffset?: number
      error?: string
    } = {},
  ) {
    const item = this.getItem(queryID)
    if (!item) return undefined
    if (details.uploadSessionURL) {
      item.uploadSessionURL = details.uploadSessionURL
    }
    if (details.confirmedOffset !== undefined) {
      item.confirmedOffset = normalizeOffset(
        Math.max(item.confirmedOffset, details.confirmedOffset),
        item.total,
      )
    }
    item.status = "error"
    item.error = details.error
    return item
  }

  markComplete(queryID: string, result?: Partial<UploadResultRow>) {
    const item = this.getItem(queryID)
    if (!item) return undefined
    const row = {
      ...createResultRow(item),
      ...result,
      id: item.fileID,
      status: "complete" as const,
    }
    item.status = "complete"
    item.confirmedOffset = item.total
    item.result = row
    item.error = undefined
    return item
  }

  getBatchStatus(batch: UploadBatch): UploadBatchStatus {
    const completeCount = batch.items.filter(
      (item) => item.status === "complete",
    ).length
    const errorCount = batch.items.filter(
      (item) => item.status === "error",
    ).length
    if (batch.items.length === 0) return "waiting"
    if (completeCount === batch.items.length) return "complete"
    if (completeCount > 0 && errorCount > 0) return "partial"
    if (errorCount === batch.items.length) return "failed"
    if (completeCount > 0) return "partial"
    return "processing"
  }

  isBatchComplete(batch: UploadBatch) {
    return batch.items.every((item) => item.status === "complete")
  }

  getPendingItems(batch: UploadBatch) {
    return batch.items.filter((item) => item.status !== "complete")
  }

  getRetryableItems(batch: UploadBatch) {
    return batch.items.filter((item) => item.status === "error")
  }

  getResultRows(batch: UploadBatch) {
    const rows = new Map<string, UploadResultRow>()
    batch.items.forEach((item) => {
      if (item.status !== "complete") return
      rows.set(item.fileID, item.result ?? createResultRow(item))
    })
    return Array.from(rows.values())
  }

  getResourceRows(batch: UploadBatch) {
    return this.getResultRows(batch).map((row) => ({
      id: row.id,
      name: row.name,
      size: row.size,
      status: row.status,
    }))
  }

  getQuotaSnapshot(batch: UploadBatch): UploadQuotaSnapshot {
    const uniqueRows = new Map(
      this.getResourceRows(batch).map((row) => [row.id, row]),
    )
    return {
      resourceRows: this.getResourceRows(batch).length,
      uniqueFileIDs: uniqueRows.size,
      countedBytes: Array.from(uniqueRows.values()).reduce(
        (total, row) => total + row.size,
        0,
      ),
    }
  }

  getDetailSnapshot(batch: UploadBatch): UploadDetailSnapshot[] {
    return batch.items.map((item) => {
      return {
        queryID: item.queryID,
        status:
          item.status === "complete"
            ? "success"
            : item.status === "error"
            ? "error"
            : item.status === "processing"
            ? "processing"
            : "waiting",
        loaded: item.confirmedOffset,
        total: item.total,
        fileID: item.fileID,
        uploadSessionURL: item.uploadSessionURL,
        batchID: item.batchID,
      }
    })
  }

  reset() {
    this.batches.clear()
  }
}

export const uploadBatchRegistry = new UploadBatchRegistry()

export const resetUploadBatches = () => {
  uploadBatchRegistry.reset()
}
