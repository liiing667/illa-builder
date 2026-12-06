import { UPLOAD_FILE_STATUS } from "@illa-public/public-types"
import {
  CollarModalType,
  handleCollaPurchaseError,
} from "@illa-public/upgrade-modal"
import { createMessage } from "@illa-design/react"
import i18n from "@/i18n/config"
import {
  FILE_ITEM_DETAIL_STATUS_IN_UI,
} from "@/page/App/Module/UploadDetail/components/DetailList/interface"
import {
  resumeUploadFileToDrive,
  updateFilesToDriveStatus,
  uploadFileToDrive,
} from "@/utils/drive/upload/getSingedURL"
import { uploadBatchRegistry } from "@/utils/drive/upload/uploadBatchRecovery"
import { IUploadDetailStore } from "./interface"

const message = createMessage()

export const updateFileDetailStore: IUploadDetailStore = {
  fileDetailInfos: [],
  listeners: [],
  subscribe(listener) {
    updateFileDetailStore.listeners.push(listener)
    return () => {
      updateFileDetailStore.listeners = updateFileDetailStore.listeners.filter(
        (l) => l !== listener,
      )
    }
  },
  addFileDetailInfo(fileDetailInfo) {
    const index = updateFileDetailStore.fileDetailInfos.findIndex(
      (item) => item.queryID === fileDetailInfo.queryID,
    )
    if (index === -1) {
      updateFileDetailStore.fileDetailInfos = [
        ...updateFileDetailStore.fileDetailInfos,
        fileDetailInfo,
      ]
    } else {
      updateFileDetailStore.fileDetailInfos[index] = {
        ...updateFileDetailStore.fileDetailInfos[index],
        ...fileDetailInfo,
      }
      updateFileDetailStore.fileDetailInfos = [
        ...updateFileDetailStore.fileDetailInfos,
      ]
    }
    updateFileDetailStore.listeners.forEach((listener) => listener())
  },
  updateFileDetailInfo(queryID, fileDetailInfo) {
    const index = updateFileDetailStore.fileDetailInfos.findIndex(
      (item) => item.queryID === queryID,
    )
    if (index !== -1) {
      updateFileDetailStore.fileDetailInfos[index] = {
        ...updateFileDetailStore.fileDetailInfos[index],
        ...fileDetailInfo,
      }
      updateFileDetailStore.fileDetailInfos = [
        ...updateFileDetailStore.fileDetailInfos,
      ]
      updateFileDetailStore.listeners.forEach((listener) => listener())
    }
  },
  deleteFileDetailInfo(queryID) {
    updateFileDetailStore.fileDetailInfos =
      updateFileDetailStore.fileDetailInfos.filter(
        (item) => item.queryID !== queryID,
      )
    updateFileDetailStore.listeners.forEach((listener) => listener())
  },
  retryUpload(queryID) {
    const uploadInfo = updateFileDetailStore.fileDetailInfos.find(
      (item) => item.queryID === queryID,
    )
    if (!uploadInfo?.saveToILLADriveParams) {
      return
    }
    if (
      uploadInfo.status === FILE_ITEM_DETAIL_STATUS_IN_UI.SUCCESS ||
      uploadInfo.status === FILE_ITEM_DETAIL_STATUS_IN_UI.PROCESSING
    ) {
      return
    }

    const { saveToILLADriveParams } = uploadInfo
    const fileID = uploadInfo.fileID ?? saveToILLADriveParams.fileID
    const uploadSessionURL =
      uploadInfo.uploadSessionURL ?? saveToILLADriveParams.uploadSessionURL
    const signedUploadURL =
      uploadInfo.signedUploadURL ?? saveToILLADriveParams.signedUploadURL
    const total =
      uploadInfo.total ||
      saveToILLADriveParams.total ||
      saveToILLADriveParams.fileData.size
    const canResumeWithSession = !!(fileID && uploadSessionURL)
    const canResumeWithSignedURL = !!(fileID && signedUploadURL)
    const confirmedOffset = canResumeWithSession
      ? uploadInfo.confirmedOffset ?? uploadInfo.loaded
      : 0
    const uploadURL = uploadSessionURL ?? signedUploadURL
    const abortController = new AbortController()
    let retryConfirmedOffset = confirmedOffset
    let retryUploadSessionURL = uploadSessionURL

    uploadBatchRegistry.beginAttempt(queryID)
    updateFileDetailStore.updateFileDetailInfo(queryID, {
      status: FILE_ITEM_DETAIL_STATUS_IN_UI.PROCESSING,
      loaded: confirmedOffset,
      total,
      confirmedOffset,
      abortController,
      error: undefined,
    })

    if (
      fileID &&
      uploadURL &&
      (canResumeWithSession || canResumeWithSignedURL)
    ) {
      resumeUploadFileToDrive(
        queryID,
        fileID,
        uploadURL,
        saveToILLADriveParams.fileData,
        {
          confirmedOffset,
          total,
          uploadSessionURL,
          signedUploadURL,
          allowAnonymous: saveToILLADriveParams.allowAnonymous,
          batchID: uploadInfo.batchID ?? saveToILLADriveParams.batchID,
        },
        abortController.signal,
      )
        .then(async (res) => {
          retryConfirmedOffset = res.confirmedOffset
          retryUploadSessionURL = res.uploadSessionURL
          const fileName = uploadInfo.fileName
          const size = res.total
          updateFileDetailStore.updateFileDetailInfo(queryID, {
            loaded: res.confirmedOffset,
            total: size,
            confirmedOffset: res.confirmedOffset,
            uploadSessionURL: res.uploadSessionURL,
            error: res.error,
            status:
              res.status === UPLOAD_FILE_STATUS.COMPLETE
                ? FILE_ITEM_DETAIL_STATUS_IN_UI.SUCCESS
                : FILE_ITEM_DETAIL_STATUS_IN_UI.ERROR,
          })
          if (res.status === UPLOAD_FILE_STATUS.COMPLETE) {
            await updateFilesToDriveStatus(
              saveToILLADriveParams.allowAnonymous,
              fileID,
              res.status,
            )
            const result = {
              id: fileID,
              name: fileName,
              size,
              status: "complete" as const,
            }
            uploadBatchRegistry.markComplete(queryID, result)
            updateFileDetailStore.updateFileDetailInfo(queryID, { result })
            message.success({
              content: i18n.t("editor.inspect.setter_message.uploadsuc"),
            })
          } else {
            uploadBatchRegistry.markFailed(queryID, {
              uploadSessionURL: res.uploadSessionURL,
              confirmedOffset: res.confirmedOffset,
              error: res.error,
            })
            message.error({
              content: i18n.t("editor.inspect.setter_message.uploadfail"),
            })
          }
        })
        .catch((e) => {
          uploadBatchRegistry.markFailed(queryID, {
            uploadSessionURL: retryUploadSessionURL,
            confirmedOffset: retryConfirmedOffset,
            error: e instanceof Error ? e.message : String(e),
          })
          updateFileDetailStore.updateFileDetailInfo(queryID, {
            status: FILE_ITEM_DETAIL_STATUS_IN_UI.ERROR,
            loaded: retryConfirmedOffset,
            confirmedOffset: retryConfirmedOffset,
            uploadSessionURL: retryUploadSessionURL,
            error: e instanceof Error ? e.message : String(e),
          })
          handleCollaPurchaseError(
            e,
            CollarModalType.STORAGE,
            "upload_detail_re_try_storage_not_enough",
          )
        })
      return
    }

    uploadFileToDrive(
      queryID,
      saveToILLADriveParams.fileData,
      saveToILLADriveParams,
      abortController.signal,
    )
      .then((res) => {
        if (!res) return
        const result = {
          id: res.id,
          name: res.name,
          size: saveToILLADriveParams.fileData.size,
          status: "complete" as const,
        }
        uploadBatchRegistry.markComplete(queryID, result)
        updateFileDetailStore.updateFileDetailInfo(queryID, { result })
      })
      .catch((e) => {
        handleCollaPurchaseError(
          e,
          CollarModalType.STORAGE,
          "upload_detail_re_try_storage_not_enough",
        )
      })
  },
  getSnapshot() {
    return updateFileDetailStore.fileDetailInfos
  },
}
