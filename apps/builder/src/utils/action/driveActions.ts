import { ILLA_DRIVE_ROOT_PATH } from "@illa-public/public-configs"
import {
  EXPIRATION_TYPE,
  ILLADriveAction,
  ILLADriveActionTypeContent,
  ILLADriveListAllContent,
  ILLADriveListFoldersContent,
  ILLADriveUpdateStatusAction,
  ILLADriveUploadMultipleContent,
  ILLADriveUploadOneContent,
  ILLA_DRIVE_ACTION_REQUEST_TYPE,
  ILLA_DRIVE_FILTER_TYPE,
  ILLA_DRIVE_UPLOAD_FILE_TYPE,
  UPLOAD_FILE_STATUS,
} from "@illa-public/public-types"
import { AxiosResponse } from "axios"
import { FILE_ITEM_DETAIL_STATUS_IN_UI } from "@/page/App/Module/UploadDetail/components/DetailList/interface"
import { updateFileDetailStore } from "@/page/App/Module/UploadDetail/store"
import { IActionRunResultResponseData } from "@/services/action"
import { dataURLtoFile } from "@/widgetLibrary/UploadWidget/util"
import {
  handleDownloadFromDriveResource,
  handleFileToDriveResource,
} from "../drive/upload/getSingedURL"
import {
  createUploadBatchID,
  createUploadBatchSignature,
  uploadBatchRegistry,
} from "../drive/upload/uploadBatchRecovery"
import { getContentTypeByFileExtension, getFileName } from "../file"
import { isBase64Simple } from "../url/base64"
import { fetchCommonActionResult } from "./runAction"

const getFileInfo = (
  fileName: string,
  fileData: string,
  fileType: ILLA_DRIVE_UPLOAD_FILE_TYPE,
) => {
  const isBase64 = isBase64Simple(fileData)
  const fileDownloadName = getFileName((fileName ?? "").trim(), fileType)
  const contentType = getContentTypeByFileExtension(
    fileDownloadName.split(".")[1],
  )
  let tmpData = fileData
  if (!isBase64) {
    tmpData = `data:${contentType};base64,${fileData}`
  }

  const needUploadFile = dataURLtoFile(tmpData, fileDownloadName)
  return {
    fileDownloadName,
    needUploadFile,
  }
}

const getPathForSignedUrl = (path: string) => {
  if (path === "/root") {
    return ""
  } else {
    return path.replace("/root", "")
  }
}

const removeSuffixPath = (path: string): string => {
  const regex = /^\/?(.*?)\/?$/
  return path?.match(regex)?.[1] || path
}

const handleDetail = (
  name: string,
  path: string,
  contentType: ILLA_DRIVE_UPLOAD_FILE_TYPE,
  needUploadFile: File,
  queryID: string,
  options: {
    batchID?: string
    fileID?: string
    signedUploadURL?: string
    uploadSessionURL?: string
    confirmedOffset?: number
    total?: number
    allowAnonymous?: boolean
    status?: FILE_ITEM_DETAIL_STATUS_IN_UI
    loaded?: number
  } = {},
) => {
  const abortController = new AbortController()
  const uploadParams = {
    folder: getPathForSignedUrl(path),
    allowAnonymous: options.allowAnonymous ?? false,
    replace: false,
  }
  const total = options.total ?? needUploadFile.size
  const confirmedOffset = options.confirmedOffset ?? 0
  updateFileDetailStore.addFileDetailInfo({
    loaded: options.loaded ?? confirmedOffset,
    total,
    status: options.status ?? FILE_ITEM_DETAIL_STATUS_IN_UI.WAITING,
    fileName: name,
    contentType: contentType,
    queryID: queryID,
    batchID: options.batchID,
    fileID: options.fileID,
    signedUploadURL: options.signedUploadURL,
    uploadSessionURL: options.uploadSessionURL,
    confirmedOffset,
    abortController,
    saveToILLADriveParams: {
      fileData: needUploadFile,
      ...uploadParams,
      fileID: options.fileID,
      batchID: options.batchID,
      signedUploadURL: options.signedUploadURL,
      uploadSessionURL: options.uploadSessionURL,
      confirmedOffset,
      total,
    },
  })
  return abortController
}

const handleUploadOne = async (
  fileID: string,
  uploadURL: string,
  needUploadFile: File,
  queryID: string,
  abortController: AbortController,
  options: {
    batchID?: string
    uploadSessionURL?: string
    signedUploadURL?: string
    confirmedOffset?: number
    total?: number
    allowAnonymous?: boolean
  } = {},
) => {
  const res = await handleFileToDriveResource(
    queryID,
    fileID,
    uploadURL,
    needUploadFile,
    abortController.signal,
    options,
  )
  return res
}

export const transformDriveData = (
  contents: ILLADriveAction<ILLADriveActionTypeContent>,
) => {
  const operation = contents.operation
  switch (operation) {
    case ILLA_DRIVE_ACTION_REQUEST_TYPE.LIST: {
      const commandArgs = contents.commandArgs as ILLADriveListAllContent
      return {
        ...commandArgs,
        operation,
        path: `/${removeSuffixPath(commandArgs.path) || ILLA_DRIVE_ROOT_PATH}`,
        search:
          commandArgs.filterType === ILLA_DRIVE_FILTER_TYPE.BY_NAME
            ? commandArgs.search
            : undefined,
        fileID:
          commandArgs.filterType === ILLA_DRIVE_FILTER_TYPE.BY_ID
            ? commandArgs.fileID
            : undefined,
        expiry:
          commandArgs.expirationType === EXPIRATION_TYPE.CUSTOM
            ? `${commandArgs.expiry ?? 300}s`
            : undefined,
      }
    }
    case ILLA_DRIVE_ACTION_REQUEST_TYPE.LIST_FOLDERS: {
      const commandArgs = contents.commandArgs as ILLADriveListFoldersContent
      return {
        ...commandArgs,
        operation,
        path: `/${removeSuffixPath(commandArgs.path) || ILLA_DRIVE_ROOT_PATH}`,
        search:
          commandArgs.filterType === ILLA_DRIVE_FILTER_TYPE.BY_NAME
            ? commandArgs.search
            : undefined,
        folderID:
          commandArgs.filterType === ILLA_DRIVE_FILTER_TYPE.BY_ID
            ? commandArgs.folderID
            : undefined,
      }
    }
    case ILLA_DRIVE_ACTION_REQUEST_TYPE.UPLOAD: {
      const commandArgs = contents.commandArgs as ILLADriveUploadOneContent
      const { fileDownloadName, needUploadFile } = getFileInfo(
        commandArgs.fileName,
        commandArgs.fileData,
        commandArgs.fileType,
      )
      return {
        operation,
        path: `/${removeSuffixPath(commandArgs.path) || ILLA_DRIVE_ROOT_PATH}`,
        overwriteDuplicate: commandArgs.overwriteDuplicate,
        fileName: fileDownloadName,
        fileSize: needUploadFile.size,
        contentType: needUploadFile.type,
        needUploadFile: needUploadFile,
      }
    }

    case ILLA_DRIVE_ACTION_REQUEST_TYPE.UPLOAD_MULTIPLE:
      const commandArgs = contents.commandArgs as ILLADriveUploadMultipleContent
      const files: Record<string, string | number | File>[] = []
      let minLength = Math.min(
        commandArgs.fileDataArray.length,
        commandArgs.fileNameArray.length,
        commandArgs.fileTypeArray.length,
      )

      for (let i = 0; i < minLength; i++) {
        let fileType = commandArgs.fileTypeArray[
          i
        ] as ILLA_DRIVE_UPLOAD_FILE_TYPE
        if (!Object.values(ILLA_DRIVE_UPLOAD_FILE_TYPE).includes(fileType)) {
          fileType = ILLA_DRIVE_UPLOAD_FILE_TYPE.AUTO
        }
        const { fileDownloadName, needUploadFile } = getFileInfo(
          commandArgs.fileNameArray[i],
          commandArgs.fileDataArray[i],
          fileType,
        )
        files.push({
          fileName: fileDownloadName,
          fileSize: needUploadFile.size,
          contentType: needUploadFile.type,
          needUploadFile,
        })
      }

      return {
        operation,
        path: `/${removeSuffixPath(commandArgs.path) || ILLA_DRIVE_ROOT_PATH}`,
        overwriteDuplicate: commandArgs.overwriteDuplicate,
        files,
      }
    case ILLA_DRIVE_ACTION_REQUEST_TYPE.DOWNLOAD_ONE:
    case ILLA_DRIVE_ACTION_REQUEST_TYPE.DOWNLOAD_MULTIPLE:
    case ILLA_DRIVE_ACTION_REQUEST_TYPE.DELETE_ONE:
    case ILLA_DRIVE_ACTION_REQUEST_TYPE.DELETE_MULTIPLE:
    case ILLA_DRIVE_ACTION_REQUEST_TYPE.UPDATE: {
      return {
        operation,
        ...contents.commandArgs,
      }
    }
  }
}

export const fetchILLADriveClientResult = async (
  isPublic: boolean,
  resourceID: string,
  displayName: string,
  appId: string,
  actionID: string,
  actionContent: Record<string, any>,
  response: AxiosResponse<
    IActionRunResultResponseData<Record<string, any>[]>,
    unknown
  >,
) => {
  try {
    const { operation } = actionContent || {}
    if (!Object.values(ILLA_DRIVE_ACTION_REQUEST_TYPE).includes(operation)) {
      return Promise.reject("no method")
    }
    let result = response
    switch (operation) {
      case ILLA_DRIVE_ACTION_REQUEST_TYPE.UPLOAD: {
        const uploadInfo = response.data.Rows[0]
        const batchID = createUploadBatchID(actionID)
        const queryID = uploadInfo.id
        try {
          const abortController = handleDetail(
            uploadInfo.name,
            actionContent.path,
            actionContent.contentType,
            actionContent.needUploadFile,
            queryID,
            {
              batchID,
              fileID: uploadInfo.id,
              signedUploadURL: uploadInfo.url,
              total: actionContent.needUploadFile.size,
              allowAnonymous: isPublic,
            },
          )
          const res = await handleUploadOne(
            uploadInfo.id,
            uploadInfo.url,
            actionContent.needUploadFile,
            queryID,
            abortController,
            {
              batchID,
              signedUploadURL: uploadInfo.url,
              confirmedOffset: 0,
              total: actionContent.needUploadFile.size,
              allowAnonymous: isPublic,
            },
          )
          if (res && res.status === UPLOAD_FILE_STATUS.COMPLETE) {
            const content: ILLADriveUpdateStatusAction = {
              operation: ILLA_DRIVE_ACTION_REQUEST_TYPE.UPDATE_FILE_STATUS,
              fileID: res.fileID,
              status: res.status,
            }
            result = await fetchCommonActionResult(
              isPublic,
              resourceID,
              "illadrive",
              displayName,
              appId,
              actionID,
              content,
            )
          } else {
            result = {
              ...result,
              data: {
                Rows: [],
                Extra: null,
                Success: false,
              },
            }
          }
          updateFileDetailStore.updateFileDetailInfo(queryID, {
            fileID: uploadInfo.id,
            uploadSessionURL: res?.uploadSessionURL,
            confirmedOffset: res?.confirmedOffset,
            loaded: res?.confirmedOffset,
            error: res?.error,
            status: result.data.Success
              ? FILE_ITEM_DETAIL_STATUS_IN_UI.SUCCESS
              : FILE_ITEM_DETAIL_STATUS_IN_UI.ERROR,
          })
        } catch (e) {
          updateFileDetailStore.updateFileDetailInfo(queryID, {
            status: FILE_ITEM_DETAIL_STATUS_IN_UI.ERROR,
          })
          throw e
        }
        break
      }
      case ILLA_DRIVE_ACTION_REQUEST_TYPE.UPLOAD_MULTIPLE: {
        if (!response.data.Rows.length) {
          throw new Error("error")
        }
        const { files = [] } = actionContent
        const inputs = response.data.Rows.map((uploadInfo, index) => {
          const file = files[index]?.needUploadFile
          return {
            index,
            queryID: uploadInfo.id,
            fileID: uploadInfo.id,
            name: uploadInfo.name,
            size: file?.size ?? 0,
            contentType: files[index]?.contentType ?? file?.type,
            signedUploadURL: uploadInfo.url,
          }
        })
        const signature = createUploadBatchSignature(
          files.slice(0, inputs.length).map((file) => ({
            name: String(file.fileName),
            size: Number(file.fileSize),
            contentType: String(file.contentType),
          })),
          actionContent.path,
        )
        const batch = uploadBatchRegistry.beginBatch(
          actionID,
          signature,
          inputs,
          {
            folder: actionContent.path,
            allowAnonymous: isPublic,
          },
        )

        batch.items.forEach((item) => {
          const file = files[item.index]?.needUploadFile
          if (!file) return
          const existed = updateFileDetailStore.fileDetailInfos.some(
            (detailInfo) => detailInfo.queryID === item.queryID,
          )
          if (!existed) {
            handleDetail(
              item.name,
              actionContent.path,
              files[item.index]?.contentType ?? file.type,
              file,
              item.queryID,
              {
                batchID: batch.id,
                fileID: item.fileID,
                signedUploadURL: item.signedUploadURL,
                uploadSessionURL: item.uploadSessionURL,
                confirmedOffset: item.confirmedOffset,
                total: item.total,
                allowAnonymous: isPublic,
                status:
                  item.status === "complete"
                    ? FILE_ITEM_DETAIL_STATUS_IN_UI.SUCCESS
                    : item.status === "error"
                    ? FILE_ITEM_DETAIL_STATUS_IN_UI.ERROR
                    : item.status === "processing"
                    ? FILE_ITEM_DETAIL_STATUS_IN_UI.PROCESSING
                    : FILE_ITEM_DETAIL_STATUS_IN_UI.WAITING,
              },
            )
          }
        })

        for (const item of uploadBatchRegistry.getPendingItems(batch)) {
          const file = files[item.index]?.needUploadFile
          if (!file) {
            uploadBatchRegistry.markFailed(item.queryID, {
              error: "missing upload file",
            })
            updateFileDetailStore.updateFileDetailInfo(item.queryID, {
              status: FILE_ITEM_DETAIL_STATUS_IN_UI.ERROR,
              error: "missing upload file",
            })
            continue
          }

          const abortController = new AbortController()
          let confirmedOffset = item.confirmedOffset
          let uploadSessionURL = item.uploadSessionURL
          const uploadURL =
            uploadSessionURL ??
            item.signedUploadURL ??
            response.data.Rows[item.index]?.url
          if (!uploadURL) {
            uploadBatchRegistry.markFailed(item.queryID, {
              confirmedOffset,
              error: "missing upload URL",
            })
            updateFileDetailStore.updateFileDetailInfo(item.queryID, {
              status: FILE_ITEM_DETAIL_STATUS_IN_UI.ERROR,
              loaded: confirmedOffset,
              confirmedOffset,
              error: "missing upload URL",
            })
            continue
          }
          uploadBatchRegistry.beginAttempt(item.queryID)
          updateFileDetailStore.updateFileDetailInfo(item.queryID, {
            status: FILE_ITEM_DETAIL_STATUS_IN_UI.PROCESSING,
            loaded: item.confirmedOffset,
            total: item.total,
            confirmedOffset: item.confirmedOffset,
            abortController,
            error: undefined,
          })

          try {
            const uploadResult = await handleUploadOne(
              item.fileID,
              uploadURL,
              file,
              item.queryID,
              abortController,
              {
                batchID: batch.id,
                uploadSessionURL,
                signedUploadURL: item.signedUploadURL,
                confirmedOffset,
                total: item.total,
                allowAnonymous: isPublic,
              },
            )
            confirmedOffset = uploadResult.confirmedOffset
            uploadSessionURL = uploadResult.uploadSessionURL
            uploadBatchRegistry.updateProgress(
              item.queryID,
              uploadResult.confirmedOffset,
            )
            if (uploadResult.uploadSessionURL) {
              uploadBatchRegistry.recordSession(
                item.queryID,
                uploadResult.uploadSessionURL,
              )
            }

            if (uploadResult.status === UPLOAD_FILE_STATUS.COMPLETE) {
              const content: ILLADriveUpdateStatusAction = {
                operation:
                  ILLA_DRIVE_ACTION_REQUEST_TYPE.UPDATE_FILE_STATUS,
                fileID: uploadResult.fileID,
                status: uploadResult.status,
              }
              await fetchCommonActionResult(
                isPublic,
                resourceID,
                "illadrive",
                displayName,
                appId,
                actionID,
                content,
              )
              const resultRow = {
                id: item.fileID,
                name: item.name,
                size: item.total,
                status: "complete" as const,
              }
              uploadBatchRegistry.markComplete(item.queryID, resultRow)
              updateFileDetailStore.updateFileDetailInfo(item.queryID, {
                status: FILE_ITEM_DETAIL_STATUS_IN_UI.SUCCESS,
                loaded: item.total,
                confirmedOffset: item.total,
                uploadSessionURL: uploadResult.uploadSessionURL,
                result: resultRow,
                error: undefined,
              })
            } else {
              uploadBatchRegistry.markFailed(item.queryID, {
                uploadSessionURL: uploadResult.uploadSessionURL,
                confirmedOffset: uploadResult.confirmedOffset,
                error: uploadResult.error,
              })
              updateFileDetailStore.updateFileDetailInfo(item.queryID, {
                status: FILE_ITEM_DETAIL_STATUS_IN_UI.ERROR,
                loaded: uploadResult.confirmedOffset,
                confirmedOffset: uploadResult.confirmedOffset,
                uploadSessionURL: uploadResult.uploadSessionURL,
                error: uploadResult.error,
              })
            }
          } catch (e) {
            const errorMessage = e instanceof Error ? e.message : String(e)
            uploadBatchRegistry.markFailed(item.queryID, {
              uploadSessionURL,
              confirmedOffset,
              error: errorMessage,
            })
            updateFileDetailStore.updateFileDetailInfo(item.queryID, {
              status: FILE_ITEM_DETAIL_STATUS_IN_UI.ERROR,
              loaded: confirmedOffset,
              confirmedOffset,
              uploadSessionURL,
              error: errorMessage,
            })
          }
        }

        const resultRows = uploadBatchRegistry.getResultRows(batch)
        if (resultRows.length === 0) {
          throw new Error("all upload files failed")
        }
        result = {
          ...result,
          data: {
            Rows: resultRows,
            Extra: null,
            Success: true,
          },
        }
        break
      }
      case ILLA_DRIVE_ACTION_REQUEST_TYPE.DOWNLOAD_ONE: {
        let downloadInfo = response.data.Rows[0] as {
          name: string
          downloadURL: string
        }
        await handleDownloadFromDriveResource([downloadInfo])
        result = {
          ...result,
          data: {
            Rows: [],
            Extra: null,
            Success: true,
          },
        }
        break
      }
      case ILLA_DRIVE_ACTION_REQUEST_TYPE.DOWNLOAD_MULTIPLE: {
        let downloadInfo = response.data.Rows as {
          name: string
          downloadURL: string
        }[]
        await handleDownloadFromDriveResource(downloadInfo, true)
        result = {
          ...result,
          data: {
            Rows: [],
            Extra: null,
            Success: true,
          },
        }
        break
      }
      default:
        return response
    }
    return result
  } catch (e) {
    throw e
  }
}

export const getReusableILLADriveUploadBatchResult = (
  actionID: string,
  actionContent: Record<string, any>,
) => {
  if (
    actionContent.operation !== ILLA_DRIVE_ACTION_REQUEST_TYPE.UPLOAD_MULTIPLE
  ) {
    return undefined
  }
  const files = actionContent.files
  if (!Array.isArray(files) || files.length === 0) {
    return undefined
  }
  const signature = createUploadBatchSignature(
    files.map((file: Record<string, any>) => ({
      name: String(file.fileName),
      size: Number(file.fileSize),
      contentType: String(file.contentType),
    })),
    actionContent.path,
  )
  const batch = uploadBatchRegistry.getBatch(actionID)
  if (
    !batch ||
    batch.signature !== signature ||
    !uploadBatchRegistry.isBatchComplete(batch)
  ) {
    return undefined
  }
  return {
    data: {
      Rows: uploadBatchRegistry.getResultRows(batch),
      Extra: null,
      Success: true,
    },
  }
}

export const transformDriveResFormat = (
  response: AxiosResponse,
  actionContent: ILLADriveAction<ILLADriveActionTypeContent>,
) => {
  const { operation } = actionContent
  switch (operation) {
    case ILLA_DRIVE_ACTION_REQUEST_TYPE.UPLOAD_MULTIPLE: {
      return {
        data: response.data.Rows,
      }
    }
    case ILLA_DRIVE_ACTION_REQUEST_TYPE.LIST: {
      const files = response.data.Rows?.[0]?.Files || []
      return {
        data: files,
      }
    }
    default: {
      return {
        data: response.data.Rows?.[0],
      }
    }
  }
}
