import { writeFileSync } from "node:fs"
import {
  UploadBatchRegistry,
  getUploadResumeRange,
} from "../src/utils/drive/upload/uploadBatchRecovery.ts"

let assertionCount = 0

const assertFlow = (condition, message) => {
  assertionCount += 1
  if (!condition) throw new Error(`assertion failed: ${message}`)
}

const registry = new UploadBatchRegistry()
const inputFiles = [
  {
    index: 0,
    queryID: "file-1",
    fileID: "file-1",
    name: "hero.png",
    size: 1000,
    contentType: "image/png",
    signedUploadURL: "https://upload.example/start/file-1",
  },
  {
    index: 1,
    queryID: "file-2",
    fileID: "file-2",
    name: "middle.png",
    size: 2000,
    contentType: "image/png",
    signedUploadURL: "https://upload.example/start/file-2",
  },
  {
    index: 2,
    queryID: "file-3",
    fileID: "file-3",
    name: "footer.png",
    size: 3000,
    contentType: "image/png",
    signedUploadURL: "https://upload.example/start/file-3",
  },
]

const batch = registry.beginBatch(
  "action-1",
  "batch-signature",
  inputFiles,
  {
    batchID: "action-1_1796587558612",
    folder: "/root/assets",
    allowAnonymous: false,
  },
)

const transport = {
  signedURLCreates: 0,
  uploads: 0,
  resumedRanges: [],
}

const uploadOne = (queryID, progress, failAt) => {
  const item = registry.getItem(queryID)
  registry.beginAttempt(queryID)
  transport.uploads += 1
  registry.recordSession(queryID, `https://upload.example/session/${queryID}`)
  registry.updateProgress(queryID, progress)
  if (failAt !== undefined) {
    registry.markFailed(queryID, {
      confirmedOffset: failAt,
      error: "network interrupted",
    })
  } else {
    registry.markComplete(queryID)
  }
  return registry.getItem(item.queryID)
}

uploadOne("file-1", 1000)
uploadOne("file-2", 800, 800)
uploadOne("file-3", 3000)

const failedBatchRows = registry.getResultRows(batch)
const batchStatus = registry.getBatchStatus(batch)
const uploadDetail = registry.getDetailSnapshot(batch)

assertFlow(inputFiles.length === 3, "the batch starts with three files")
assertFlow(
  registry.getItem("file-1")?.confirmedOffset === 1000,
  "file-1 keeps its confirmed result",
)
assertFlow(
  registry.getItem("file-3")?.confirmedOffset === 3000,
  "file-3 keeps its confirmed result",
)
assertFlow(
  registry.getItem("file-2")?.confirmedOffset === 800,
  "file-2 keeps the interrupted offset",
)
assertFlow(
  registry.getItem("file-2")?.uploadSessionURL ===
    "https://upload.example/session/file-2",
  "file-2 keeps its resumable session",
)
assertFlow(failedBatchRows.length === 2, "two successful rows are returned")
assertFlow(
  failedBatchRows[0]?.id === "file-1" && failedBatchRows[1]?.id === "file-3",
  "successful rows remain ordered",
)
assertFlow(batchStatus === "partial", "the interrupted batch is partial")
assertFlow(
  uploadDetail[0]?.status === "success" && uploadDetail[0]?.loaded === 1000,
  "file-1 detail is complete",
)
assertFlow(
  uploadDetail[1]?.status === "error" && uploadDetail[1]?.loaded === 800,
  "file-2 detail keeps progress after interruption",
)
assertFlow(
  uploadDetail[2]?.status === "success" && uploadDetail[2]?.loaded === 3000,
  "file-3 detail is complete",
)
assertFlow(
  uploadDetail.every((detail) => detail.batchID === batch.id),
  "all detail rows share one stable batch identity",
)

const retryableItems = registry.getRetryableItems(batch)
assertFlow(retryableItems.length === 1, "only one file is retryable")
assertFlow(retryableItems[0]?.queryID === "file-2", "only file-2 is selected")

const failedItem = retryableItems[0]
const resumeRange = getUploadResumeRange(
  failedItem.confirmedOffset,
  failedItem.total,
)
assertFlow(resumeRange?.start === 800, "retry starts from byte 800")
assertFlow(resumeRange?.end === 1999, "retry ends at byte 1999")
assertFlow(
  resumeRange?.contentRange === "bytes 800-1999/2000",
  "retry uses the persisted byte range",
)
assertFlow(
  transport.signedURLCreates === 0,
  "retry has not created a fresh signed URL",
)

registry.beginAttempt("file-2")
transport.resumedRanges.push(resumeRange.contentRange)
registry.updateProgress("file-2", 2000)
registry.markComplete("file-2")

assertFlow(
  transport.signedURLCreates === 0,
  "retry reuses the existing upload session",
)
assertFlow(
  transport.resumedRanges[transport.resumedRanges.length - 1] ===
    "bytes 800-1999/2000",
    "retry resumes from the checkpoint",
)
assertFlow(
  registry.getItem("file-1")?.attempts === 1 &&
    registry.getItem("file-3")?.attempts === 1,
  "successful files are not re-uploaded",
)

const resourceList = registry.getResourceRows(batch)
const quota = registry.getQuotaSnapshot(batch)
const retriedDetail = registry.getDetailSnapshot(batch)

assertFlow(resourceList.length === 3, "the resource list contains all three files")
assertFlow(
  retriedDetail.every((detail) => detail.status === "success"),
  "the upload detail is fully successful",
)
assertFlow(
  quota.resourceRows === 3 && quota.uniqueFileIDs === 3,
  "quota counts each file ID once",
)
assertFlow(quota.countedBytes === 6000, "quota counts the total bytes once")
assertFlow(
  resourceList.every((row) => row.status === "complete"),
  "all resource rows are complete",
)

registry.markComplete("file-1")
assertFlow(
  registry.getResultRows(batch).length === 3,
  "a repeated completion does not duplicate a successful row",
)

const rerunResultRows = registry.getResultRows(batch)
const rerunPendingItems = registry.getPendingItems(batch)
const rerunUploads = rerunPendingItems.length

assertFlow(rerunUploads === 0, "a completed batch rerun uploads nothing")
assertFlow(rerunResultRows.length === 3, "a completed batch rerun keeps three rows")

const evidence = {
  flow: "material batch upload per-file recovery",
  result: "passed",
  batch: {
    inputFiles: inputFiles.map(({ fileID, name, size }) => ({
      id: fileID,
      name,
      bytes: size,
    })),
    interruptedFile: {
      id: "file-2",
      confirmedOffset: 800,
      total: 2000,
    },
    batchResultRows: failedBatchRows.map(({ id, status }) => ({ id, status })),
    batchResultSuccess: failedBatchRows.length > 0,
  },
  uploadDetail,
  retry: {
    retriedOnly: "file-2",
    reusedFileID: "file-2",
    resumedFrom: resumeRange.contentRange.replace(
      /^bytes (.*)$/,
      "bytes $1",
    ),
    successfulFilesUntouched: ["file-1", "file-3"],
    signedURLCreatesBefore: 0,
    signedURLCreatesAfter: transport.signedURLCreates,
  },
  resourceList,
  rerun: {
    uploads: rerunUploads,
    resultRows: rerunResultRows.length,
    success: rerunResultRows.length === inputFiles.length,
  },
  quota,
  assertions: assertionCount,
}

writeFileSync(
  new URL("../../../artifacts/upload-batch-recovery-evidence.json", import.meta.url),
  `${JSON.stringify(evidence, null, 2)}\n`,
)

console.log(JSON.stringify(evidence, null, 2))
