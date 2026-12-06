import { ERROR_FLAG } from "@illa-public/illa-net"
import { isILLAAPiError } from "@illa-public/illa-net"
import {
  DRIVE_FILE_TYPE,
  GCS_OBJECT_TYPE,
  UPLOAD_FILE_DUPLICATION_HANDLER,
  UPLOAD_FILE_STATUS,
} from "@illa-public/public-types"
import axios from "axios"
import { Zip, ZipPassThrough } from "fflate"
import { createWriteStream } from "streamsaver"
import { createMessage } from "@illa-design/react"
import i18n from "@/i18n/config"
import { FILE_ITEM_DETAIL_STATUS_IN_UI } from "@/page/App/Module/UploadDetail/components/DetailList/interface"
import { updateFileDetailStore } from "@/page/App/Module/UploadDetail/store"
import { ILLARoute } from "@/router"
import {
  fetchFileList,
  fetchGetUploadFileURL,
  fetchUpdateFileStatus,
  fetchUploadFilesStatusAnonymous,
  fetchUploadFilesToAnonymous,
} from "@/services/drive"
import {
  getConfirmedOffsetFromRange,
  getUploadResumeRange,
} from "@/utils/drive/upload/uploadBatchRecovery"

export enum GET_SINGED_URL_ERROR_CODE {
  NOT_HAS_ROOT_FOLDER = "NOT_HAS_ROOT_FOLDER",
  UPLOAD_FAILED = "UPLOAD_FAILED",
}

export interface IUploadAttemptResult {
  fileID: string
  status: UPLOAD_FILE_STATUS
  uploadSessionURL?: string
  confirmedOffset: number
  total: number
  error?: string
}

export interface IResumeUploadOptions {
  confirmedOffset?: number
  total?: number
  uploadSessionURL?: string
  signedUploadURL?: string
  batchID?: string
  allowAnonymous?: boolean
}

const message = createMessage()

export const getUploadToDriveSingedURL = async (
  allowAnonymous: boolean,
  folderPath: string,
  fileInfo: {
    fileName: string
    size: number
    contentType: string
    replace: boolean
  },
  abortSignal?: AbortSignal,
) => {
  if (!allowAnonymous) {
    try {
      const fileList = await fetchFileList(
        {
          path: "/root",
          type: DRIVE_FILE_TYPE.MIX,
        },
        abortSignal,
      )
      if (!fileList.data.currentFolderID)
        throw new Error(GET_SINGED_URL_ERROR_CODE.UPLOAD_FAILED)
      const singedURLResponse = await fetchGetUploadFileURL(
        {
          name: folderPath
            ? `${folderPath}/${fileInfo.fileName}`
            : fileInfo.fileName,
          type: GCS_OBJECT_TYPE.FILE,
          contentType: fileInfo.contentType,
          size: fileInfo.size,
          folderID: fileList.data.currentFolderID,
          duplicationHandler: fileInfo.replace
            ? UPLOAD_FILE_DUPLICATION_HANDLER.COVER
            : UPLOAD_FILE_DUPLICATION_HANDLER.RENAME,
        },
        abortSignal,
      )
      return {
        url: singedURLResponse.data.url,
        fileID: singedURLResponse.data.id,
        fileName: singedURLResponse.data.name,
      }
    } catch (e) {
      if (isILLAAPiError(e)) {
        return Promise.reject(e)
      }
      throw new Error(GET_SINGED_URL_ERROR_CODE.UPLOAD_FAILED)
    }
  } else {
    try {
      const appID = ILLARoute.state.matches[0].params.appId
      if (typeof appID !== "string")
        throw new Error(GET_SINGED_URL_ERROR_CODE.UPLOAD_FAILED)

      const singedURLResponse = await fetchUploadFilesToAnonymous(
        appID,
        {
          name: fileInfo.fileName,
          type: GCS_OBJECT_TYPE.FILE,
          contentType: fileInfo.contentType,
          size: fileInfo.size,
          duplicationHandler: fileInfo.replace
            ? UPLOAD_FILE_DUPLICATION_HANDLER.COVER
            : UPLOAD_FILE_DUPLICATION_HANDLER.RENAME,
        },
        abortSignal,
      )
      return {
        url: singedURLResponse.data.url,
        fileID: singedURLResponse.data.id,
        fileName: singedURLResponse.data.name,
      }
    } catch (e) {
      if (isILLAAPiError(e)) {
        return Promise.reject(e)
      }
      throw new Error(GET_SINGED_URL_ERROR_CODE.UPLOAD_FAILED)
    }
  }
}

const getResponseHeader = (
  headers: Record<string, unknown> | undefined,
  headerName: string,
) => {
  if (!headers) return undefined
  const matchedKey = Object.keys(headers).find(
    (key) => key.toLowerCase() === headerName.toLowerCase(),
  )
  if (!matchedKey) return undefined
  const value = headers[matchedKey]
  return typeof value === "string" ? value : undefined
}

export const uploadFileToDriveSession = async (
  url: string,
  uploadFile: File,
  processCall?: (loaded: number) => void,
  abortSignal?: AbortSignal,
  options: {
    fileID?: string
    uploadSessionURL?: string
    confirmedOffset?: number
    total?: number
    onSession?: (uploadSessionURL: string) => void
  } = {},
): Promise<IUploadAttemptResult> => {
  const total = options.total ?? uploadFile.size
  let confirmedOffset = Math.min(
    Math.max(options.confirmedOffset ?? 0, 0),
    total,
  )
  let uploadSessionURL = options.uploadSessionURL
  try {
    if (!uploadSessionURL) {
      const openUploadLink = await axios.post(url, null, {
        headers: {
          "x-goog-resumable": "start",
          "Content-Type": uploadFile.type,
        },
        withCredentials: false,
        signal: abortSignal,
      })
      const location = getResponseHeader(
        openUploadLink.headers as unknown as Record<string, unknown>,
        "location",
      )
      if (!location) {
        return {
          fileID: options.fileID ?? "",
          status: UPLOAD_FILE_STATUS.FAILED,
          confirmedOffset,
          total,
          error: "missing upload session URL",
        }
      }
      uploadSessionURL = location
      options.onSession?.(uploadSessionURL)
    }

    const range = getUploadResumeRange(confirmedOffset, total)
    if (!range) {
      return {
        fileID: options.fileID ?? "",
        status: UPLOAD_FILE_STATUS.COMPLETE,
        uploadSessionURL,
        confirmedOffset: total,
        total,
      }
    }

    const filePart =
      range.start > 0 ? uploadFile.slice(range.start) : uploadFile
    const uploadConfig = {
      headers: {
        "Content-Type": uploadFile.type,
        "Content-Range": range.contentRange,
      },
      withCredentials: false,
      signal: abortSignal,
      onUploadProgress: (progressEvent: { loaded: number }) => {
        confirmedOffset = Math.min(
          total,
          range.start + progressEvent.loaded,
        )
        if (processCall) processCall(confirmedOffset)
      },
    }

    await axios.put(uploadSessionURL, filePart, uploadConfig)
    return {
      fileID: options.fileID ?? "",
      status: UPLOAD_FILE_STATUS.COMPLETE,
      uploadSessionURL,
      confirmedOffset: total,
      total,
    }
  } catch (e) {
    const response = (
      e as {
        response?: {
          status?: number
          headers?: Record<string, unknown>
        }
      }
    )?.response
    if (response?.status === 308) {
      const rangeHeader = getResponseHeader(response.headers, "range")
      confirmedOffset = getConfirmedOffsetFromRange(rangeHeader, total)
    }
    return {
      fileID: options.fileID ?? "",
      status: UPLOAD_FILE_STATUS.FAILED,
      uploadSessionURL,
      confirmedOffset,
      total,
      error: e instanceof Error ? e.message : String(e),
    }
  }
}

export const updateFilesToDrive = async (
  url: string,
  uploadFile: File,
  processCall?: (loaded: number) => void,
  abortSignal?: AbortSignal,
) => {
  const result = await uploadFileToDriveSession(
    url,
    uploadFile,
    processCall,
    abortSignal,
  )
  return result.status
}

export const updateFilesToDriveStatus = async (
  allowAnonymous: boolean,
  fileID: string,
  uploadFileStatus: UPLOAD_FILE_STATUS,
) => {
  if (!allowAnonymous) {
    await fetchUpdateFileStatus(fileID, uploadFileStatus)
  } else {
    const appID = ILLARoute.state.matches[0].params.appId
    if (typeof appID !== "string") return
    await fetchUploadFilesStatusAnonymous(appID, fileID, uploadFileStatus)
  }
}

export const uploadFileToDrive = async (
  queryID: string,
  needUploadFile: File,
  fileOptions: {
    allowAnonymous: boolean
    folder: string
    replace: boolean
  },
  abortSignal: AbortSignal,
) => {
  const { allowAnonymous, folder, replace } = fileOptions
  try {
    updateFileDetailStore.updateFileDetailInfo(queryID, {
      loaded: 0,
      total: needUploadFile.size,
      status: FILE_ITEM_DETAIL_STATUS_IN_UI.PROCESSING,
      confirmedOffset: 0,
      error: undefined,
    })
    const uploadURLResponse = await getUploadToDriveSingedURL(
      allowAnonymous,
      folder,
      {
        fileName: needUploadFile.name,
        size: needUploadFile.size,
        contentType: needUploadFile.type,
        replace,
      },
      abortSignal,
    )

    updateFileDetailStore.updateFileDetailInfo(queryID, {
      fileID: uploadURLResponse.fileID,
      signedUploadURL: uploadURLResponse.url,
      uploadSessionURL: undefined,
      confirmedOffset: 0,
      total: needUploadFile.size,
      status: FILE_ITEM_DETAIL_STATUS_IN_UI.PROCESSING,
    })

    const uploadResult = await handleFileToDriveResource(
      queryID,
      uploadURLResponse.fileID,
      uploadURLResponse.url,
      needUploadFile,
      abortSignal,
      {
        confirmedOffset: 0,
        total: needUploadFile.size,
        allowAnonymous,
        signedUploadURL: uploadURLResponse.url,
      },
    )
    if (uploadResult.status === UPLOAD_FILE_STATUS.COMPLETE) {
      await updateFilesToDriveStatus(
        allowAnonymous,
        uploadURLResponse.fileID,
        uploadResult.status,
      )
      updateFileDetailStore.updateFileDetailInfo(queryID, {
        status: FILE_ITEM_DETAIL_STATUS_IN_UI.SUCCESS,
        loaded: needUploadFile.size,
        confirmedOffset: needUploadFile.size,
        uploadSessionURL: uploadResult.uploadSessionURL,
        error: undefined,
      })
      message.success({
        content: i18n.t("editor.inspect.setter_message.uploadsuc"),
      })
      return {
        id: uploadURLResponse.fileID,
        name: uploadURLResponse.fileName,
      }
    } else {
      updateFileDetailStore.updateFileDetailInfo(queryID, {
        status: FILE_ITEM_DETAIL_STATUS_IN_UI.ERROR,
      })
      message.error({
        content: i18n.t("editor.inspect.setter_message.uploadfail"),
      })
    }
  } catch (e) {
    updateFileDetailStore.updateFileDetailInfo(queryID, {
      status: FILE_ITEM_DETAIL_STATUS_IN_UI.ERROR,
    })
    message.error({
      content: i18n.t("editor.inspect.setter_message.uploadfail"),
    })
    throw e
  }
}

export const handleFileToDriveResource = async (
  queryID: string,
  fileID: string,
  uploadURL: string,
  file: File,
  abortSignal: AbortSignal,
  options: IResumeUploadOptions = {},
) => {
  try {
    const total = options.total ?? file.size
    const confirmedOffset = Math.min(
      Math.max(options.confirmedOffset ?? 0, 0),
      total,
    )
    updateFileDetailStore.updateFileDetailInfo(queryID, {
      loaded: confirmedOffset,
      total,
      status: FILE_ITEM_DETAIL_STATUS_IN_UI.PROCESSING,
      fileID,
      signedUploadURL: options.signedUploadURL,
      uploadSessionURL: options.uploadSessionURL,
      confirmedOffset,
      error: undefined,
    })

    const processCallback = (loaded: number) => {
      updateFileDetailStore.updateFileDetailInfo(queryID!, {
        loaded: loaded,
        confirmedOffset: loaded,
        status: FILE_ITEM_DETAIL_STATUS_IN_UI.PROCESSING,
      })
    }
    const uploadResult = await uploadFileToDriveSession(
      uploadURL,
      file,
      processCallback,
      abortSignal,
      {
        fileID,
        uploadSessionURL: options.uploadSessionURL,
        confirmedOffset,
        total,
        onSession: (uploadSessionURL) => {
          updateFileDetailStore.updateFileDetailInfo(queryID, {
            uploadSessionURL,
          })
        },
      },
    )
    updateFileDetailStore.updateFileDetailInfo(queryID, {
      loaded: uploadResult.confirmedOffset,
      confirmedOffset: uploadResult.confirmedOffset,
      uploadSessionURL: uploadResult.uploadSessionURL,
      error:
        uploadResult.status === UPLOAD_FILE_STATUS.COMPLETE
          ? undefined
          : uploadResult.error,
    })
    return {
      fileID,
      status: uploadResult.status,
      uploadSessionURL: uploadResult.uploadSessionURL,
      confirmedOffset: uploadResult.confirmedOffset,
      total: uploadResult.total,
      error: uploadResult.error,
    }
  } catch (e) {
    updateFileDetailStore.updateFileDetailInfo(queryID, {
      status: FILE_ITEM_DETAIL_STATUS_IN_UI.ERROR,
      error: e instanceof Error ? e.message : String(e),
    })
    if (isILLAAPiError(e)) {
      if (e.data.errorMessage === ERROR_FLAG.ERROR_FLAG_OUT_OF_USAGE_VOLUME) {
        message.error({
          content: i18n.t("editor.inspect.setter_message.noStorage"),
        })
      }
    }
    message.error({
      content: i18n.t("editor.inspect.setter_message.uploadfail"),
    })
    throw e
  }
}

export const resumeUploadFileToDrive = async (
  queryID: string,
  fileID: string,
  uploadURL: string,
  file: File,
  options: IResumeUploadOptions,
  abortSignal: AbortSignal,
) => {
  return handleFileToDriveResource(
    queryID,
    fileID,
    uploadURL,
    file,
    abortSignal,
    options,
  )
}

export const handleDownloadFromDriveResource = async (
  downloadInfo: { name: string; downloadURL: string }[],
  asZip?: boolean,
) => {
  if (!Array.isArray(downloadInfo) || downloadInfo.length === 0) {
    return Promise.reject()
  }
  let promise = Promise.resolve()
  const zip = new Zip()
  const zipName = `illa_drive_download_${new Date().getTime()}.zip`
  const zipReadableStream = new ReadableStream({
    start(controller) {
      zip.ondata = (error, data, final) => {
        if (error) {
          controller.error(error)
        } else {
          controller.enqueue(data)
          if (final) {
            controller.close()
          }
        }
      }
    },
  })
  if (asZip) {
    const streamsaver = createWriteStream(zipName)
    zipReadableStream.pipeTo(streamsaver)
  }

  for (let i = 0; i < downloadInfo.length; i++) {
    const { name, downloadURL } = downloadInfo[i]
    promise = promise.then(async () => {
      try {
        const fileResponse = await fetch(downloadURL)

        if (!asZip && window.WritableStream && fileResponse.body?.pipeTo) {
          const fileStream = createWriteStream(name)
          return fileResponse.body.pipeTo(fileStream)
        }
        if (asZip) {
          const zipStream = new ZipPassThrough(name)
          zip.add(zipStream)
          const fileReader = fileResponse.body?.getReader()
          while (fileReader) {
            const { value, done } = await fileReader.read()
            if (done) {
              zipStream.push(new Uint8Array(0), true)
              return Promise.resolve()
            }
            zipStream.push(value)
          }
        }
      } catch (e) {
        return Promise.reject(e)
      }
    })
  }
  if (asZip) {
    promise.then(() => {
      zip.end()
    })
  }
}
