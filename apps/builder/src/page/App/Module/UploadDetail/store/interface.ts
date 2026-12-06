import type { UploadResultRow } from "@/utils/drive/upload/uploadBatchRecovery"
import { FILE_ITEM_DETAIL_STATUS_IN_UI } from "../components/DetailList/interface"

export interface ISaveToILLADriveParams {
  fileData: File
  folder: string
  allowAnonymous: boolean
  replace: boolean
  fileID?: string
  batchID?: string
  signedUploadURL?: string
  uploadSessionURL?: string
  confirmedOffset?: number
  total?: number
}
export interface FileDetailInfos {
  loaded: number
  total: number
  status: FILE_ITEM_DETAIL_STATUS_IN_UI
  fileName: string
  contentType: string
  queryID: string
  batchID?: string
  fileID?: string
  signedUploadURL?: string
  uploadSessionURL?: string
  confirmedOffset?: number
  error?: string
  result?: UploadResultRow
  abortController?: AbortController
  saveToILLADriveParams?: ISaveToILLADriveParams
}

export type FileDetailInfoPatch = Partial<Omit<FileDetailInfos, "queryID">>

export interface IUploadDetailStore {
  fileDetailInfos: FileDetailInfos[]
  listeners: (() => void)[]
  subscribe: (onStoreChange: () => void) => () => void
  addFileDetailInfo: (fileDetailInfo: FileDetailInfos) => void
  updateFileDetailInfo: (
    queryID: string,
    fileDetailInfo: FileDetailInfoPatch,
  ) => void
  deleteFileDetailInfo: (queryID: string) => void
  retryUpload: (queryID: string) => void
  getSnapshot: () => FileDetailInfos[]
}
