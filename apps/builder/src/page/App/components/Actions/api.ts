import { isILLAAPiError } from "@illa-public/illa-net"
import {
  ActionContent,
  ActionItem,
  GlobalDataActionContent,
} from "@illa-public/public-types"
import { v4 } from "uuid"
import { createMessage, omit } from "@illa-design/react"
import i18n from "@/i18n/config"
import { getIsILLAGuideMode } from "@/redux/config/configSelector"
import { configActions } from "@/redux/config/configSlice"
import { actionActions } from "@/redux/currentApp/action/actionSlice"
import {
  componentsActions,
} from "@/redux/currentApp/components/componentsSlice"
import { fetchCreateAction, fetchDeleteAction } from "@/services/action"
import store from "@/store"
import {
  buildActionReferenceHandleResult,
  ConsumerStrategy,
  scanActionReferences,
} from "@/utils/actionDependency"
import { DisplayNameGenerator } from "@/utils/generators/generateDisplayName"

const message = createMessage()

export async function onCopyActionItem(action: ActionItem<ActionContent>) {
  const isGuideMode = getIsILLAGuideMode(store.getState())
  const newAction = omit(action, ["displayName", "actionID"])
  const displayName = DisplayNameGenerator.generateDisplayName(
    action.actionType === "globalData" ? "state" : action.actionType,
  )
  const data: Omit<ActionItem<ActionContent>, "actionID"> = {
    ...newAction,
    displayName,
  }
  if (action.actionType === "globalData") {
    store.dispatch(
      componentsActions.setGlobalStateReducer({
        key: data.displayName,
        value: (data.content as GlobalDataActionContent).initialValue,
        oldKey: "",
      }),
    )
    return
  }
  if (isGuideMode) {
    const createActionData: ActionItem<ActionContent> = {
      ...data,
      actionID: v4(),
    }
    store.dispatch(actionActions.addActionItemReducer(createActionData))
    message.success({
      content: i18n.t("editor.action.action_list.message.success_created"),
    })
    return
  }
  try {
    const response = await fetchCreateAction(data)
    message.success({
      content: i18n.t("editor.action.action_list.message.success_created"),
    })
    store.dispatch(actionActions.addActionItemReducer(response.data))
  } catch (e) {
    if (isILLAAPiError(e)) {
      message.error({
        content: i18n.t("editor.action.action_list.message.failed"),
      })
      DisplayNameGenerator.removeDisplayName(displayName)
    } else {
      DisplayNameGenerator.removeDisplayName(displayName)
    }
  }
}

export async function onDeleteActionItem(
  action: ActionItem<ActionContent>,
): Promise<boolean> {
  const isGuideMode = getIsILLAGuideMode(store.getState())
  const { actionID, displayName } = action
  if (isGuideMode) {
    store.dispatch(configActions.resetSelectedActionReducer(displayName))

    store.dispatch(
      actionActions.removeActionItemReducer({
        actionID: actionID,
        displayName,
      }),
    )
    message.success({
      content: i18n.t("editor.action.action_list.message.success_deleted"),
    })
    return true
  }
  try {
    // cross-page dependency adjudication: invalidate every consumer
    // (widgets on any page including copied pages, and other actions'
    // success/failed events) before the action itself is removed, so the
    // deployed/shared app never keeps a dangling reference.
    const confirmed = await invalidateActionReferences(action)
    if (!confirmed) {
      return false
    }
    await fetchDeleteAction(actionID)
    store.dispatch(configActions.resetSelectedActionReducer(displayName))

    store.dispatch(
      actionActions.removeActionItemReducer({
        actionID: actionID,
        displayName,
      }),
    )
    message.success({
      content: i18n.t("editor.action.action_list.message.success_deleted"),
    })
    return true
  } catch (e) {
    if (isILLAAPiError(e)) {
      message.error({
        content: i18n.t("editor.action.action_list.message.failed"),
      })
    }
    return false
  }
}

/**
 * Resolve references to the action that is going to be deleted according to
 * the consumer strategies chosen in the adjudication modal.
 *
 * Returns false when the user cancels the adjudication, in which case the
 * deletion must be aborted. When nothing references the action it returns
 * true directly so unreferenced actions can still be deleted in one click.
 */
export const invalidateActionReferences = async (
  action: ActionItem<ActionContent>,
  strategies?: ConsumerStrategy[],
): Promise<boolean> => {
  const rootState = store.getState()
  const resolution = scanActionReferences(rootState, action)
  if (resolution.references.length === 0) {
    return true
  }
  const finalStrategies =
    strategies ?? (await requestActionDependencyStrategies(action, resolution))
  if (!finalStrategies) {
    return false
  }
  const { widgetUpdateSlice, actionUpdateSlice } =
    buildActionReferenceHandleResult(
      rootState,
      action,
      resolution.references,
      finalStrategies,
    )
  if (widgetUpdateSlice.length > 0) {
    store.dispatch(
      componentsActions.batchUpdateMultiComponentSlicePropsReducer(
        widgetUpdateSlice,
      ),
    )
  }
  if (actionUpdateSlice.length > 0) {
    store.dispatch(
      actionActions.batchUpdateMultiActionSlicePropsReducer(
        actionUpdateSlice,
      ),
    )
  }
  return true
}

/**
 * Bridge between the imperative delete flow and the React adjudication modal.
 * The modal is rendered through a controller mounted in the App tree, see
 * ActionDependencyAdjudicationModalController.
 */
let adjudicationRequester:
  | ((
      action: ActionItem<ActionContent>,
      resolution: ReturnType<typeof scanActionReferences>,
    ) => Promise<ConsumerStrategy[] | null>)
  | null = null

export const registerActionDependencyAdjudicationRequester = (
  requester:
    | ((
        action: ActionItem<ActionContent>,
        resolution: ReturnType<typeof scanActionReferences>,
      ) => Promise<ConsumerStrategy[] | null>)
    | null,
) => {
  adjudicationRequester = requester
}

const requestActionDependencyStrategies = (
  action: ActionItem<ActionContent>,
  resolution: ReturnType<typeof scanActionReferences>,
) => {
  if (!adjudicationRequester) {
    // fail closed: without a UI requester we cannot adjudicate safely, so the
    // deletion is aborted instead of leaving dangling references
    return Promise.resolve(null)
  }
  return adjudicationRequester(action, resolution)
}
