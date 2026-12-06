import { instantiateCurrentApp } from "@/utils/appDuplication/instantiateApp"
import type {
  AppInstantiationResult,
  AppInstantiationStep,
} from "@/utils/appDuplication/types"

const APP_NAME_MAX_LENGTH = 128
const COPY_SUFFIX = " Copy"
const trimmedLength = APP_NAME_MAX_LENGTH - COPY_SUFFIX.length

export const generateDuplicateAppName = (appName?: string) => {
  return `${(appName || "").slice(0, trimmedLength)}${COPY_SUFFIX}`
}

/**
 * Duplicate the current editor app as one trackable instantiation:
 * pages, resources and actions are created under the new app identity,
 * action references are rewritten to the copied resources, and any
 * failure rolls back everything already created.
 */
export const duplicateApp = (
  appName?: string,
  onStepChange?: (steps: AppInstantiationStep[]) => void,
): Promise<AppInstantiationResult> => {
  const newAppName = generateDuplicateAppName(appName)
  return instantiateCurrentApp({ newAppName, onStepChange })
}
