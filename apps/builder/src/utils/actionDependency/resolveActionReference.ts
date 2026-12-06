import { ActionContent, ActionItem } from "@illa-public/public-types"
import {
  convertPathToString,
  getStringSnippets,
  isDynamicStringSnippet,
} from "@illa-public/dynamic-string"
import { get, set, toPath } from "lodash-es"
import { RootState } from "@/store"
import { getActionList } from "@/redux/currentApp/action/actionSelector"
import {
  getComponentMap,
} from "@/redux/currentApp/components/componentsSelector"
import {
  ActionReferenceConsumerType,
  ActionReferenceHandleResult,
  ActionReferenceHandleStrategy,
  ActionReferenceLocation,
  ActionReferenceType,
} from "./interface"

export interface ConsumerStrategy {
  consumerDisplayName: string
  strategy: ActionReferenceHandleStrategy
  /**
   * displayName of the replacement action, required when the strategy is
   * ActionReferenceHandleStrategy.REPLACE
   */
  replacementDisplayName?: string
}

const SKIP = Symbol.for("action-reference-skip")

const replaceDynamicStringValue = (
  rawValue: unknown,
  targetDisplayName: string,
  replacementDisplayName: string,
) => {
  if (typeof rawValue !== "string") return rawValue
  // word-boundary safe replacement so action1 does not touch action10
  const escapedTarget = targetDisplayName.replace(
    /[.*+?^${}()|[\]\\]/g,
    "\\$&",
  )
  return rawValue.replace(
    new RegExp(`\\b${escapedTarget}\\b`, "g"),
    replacementDisplayName,
  )
}

/**
 * Remove every {{ }} snippet that references the target action while keeping
 * surrounding literal text. A value made up of a single referencing snippet
 * becomes an empty string instead of a dangling expression.
 */
const unlinkDynamicStringValue = (
  rawValue: unknown,
  targetDisplayName: string,
) => {
  if (typeof rawValue !== "string") return SKIP
  const escapedTarget = targetDisplayName.replace(
    /[.*+?^${}()|[\]\\]/g,
    "\\$&",
  )
  const referenceRegex = new RegExp(`\\b${escapedTarget}\\b`)
  const snippets = getStringSnippets(rawValue.trim())
  if (!snippets.length) return rawValue
  const nextParts: string[] = []
  snippets.forEach((snippet) => {
    if (
      isDynamicStringSnippet(snippet) &&
      referenceRegex.test(snippet.slice(2, snippet.length - 2))
    ) {
      return
    }
    nextParts.push(snippet)
  })
  return nextParts.join("").trim()
}

/**
 * Build redux update slices that invalidate every consumer reference before
 * the target action is removed, so no page (including copied pages) or the
 * shared/deployed app keeps a dangling reference.
 */
export const buildActionReferenceHandleResult = (
  rootState: RootState,
  targetAction: ActionItem<ActionContent>,
  references: ActionReferenceLocation[],
  consumerStrategies: ConsumerStrategy[],
): ActionReferenceHandleResult => {
  const strategyMap = new Map(
    consumerStrategies.map((item) => [item.consumerDisplayName, item]),
  )
  const componentMap = getComponentMap(rootState)
  const actionList = getActionList(rootState)

  const widgetPropsSliceMap = new Map<string, Record<string, unknown>>()
  const actionPropsSliceMap = new Map<string, Record<string, unknown>>()

  const applyReference = (reference: ActionReferenceLocation) => {
    const strategy = strategyMap.get(reference.consumerDisplayName)
    if (!strategy) return

    if (reference.consumerType === ActionReferenceConsumerType.WIDGET) {
      const node = componentMap[reference.consumerDisplayName]
      if (!node) return
      const currentValue = get(node.props, reference.propPath)
      const nextValue = resolveNextValue(
        reference,
        currentValue,
        targetAction.displayName,
        strategy,
      )
      if (nextValue === SKIP) return
      const slice =
        widgetPropsSliceMap.get(reference.consumerDisplayName) ?? {}
      set(slice, reference.propPath, nextValue)
      widgetPropsSliceMap.set(reference.consumerDisplayName, slice)
      return
    }

    const action = actionList.find(
      (item) => item.displayName === reference.consumerDisplayName,
    )
    if (!action) return
    const currentValue = get(action, reference.propPath)
    const nextValue = resolveNextValue(
      reference,
      currentValue,
      targetAction.displayName,
      strategy,
    )
    if (nextValue === SKIP) return
    const slice =
      actionPropsSliceMap.get(reference.consumerDisplayName) ?? {}
    set(slice, reference.propPath, nextValue)
    actionPropsSliceMap.set(reference.consumerDisplayName, slice)
  }

  references.forEach(applyReference)

  // datasource events that lose their target action must also be disabled,
  // otherwise the runtime would still try to execute a missing query.
  references.forEach((reference) => {
    if (reference.referenceType !== ActionReferenceType.EVENT_QUERY) return
    const strategy = strategyMap.get(reference.consumerDisplayName)
    if (
      !strategy ||
      strategy.strategy !== ActionReferenceHandleStrategy.UNLINK
    ) {
      return
    }
    const enabledSegments = toPath(reference.propPath)
    enabledSegments[enabledSegments.length - 1] = "enabled"
    const enabledPath = convertPathToString(enabledSegments)
    if (reference.consumerType === ActionReferenceConsumerType.WIDGET) {
      const node = componentMap[reference.consumerDisplayName]
      if (!node) return
      const slice =
        widgetPropsSliceMap.get(reference.consumerDisplayName) ?? {}
      if (get(node.props, enabledPath) !== false) {
        set(slice, enabledPath, false)
      }
      widgetPropsSliceMap.set(reference.consumerDisplayName, slice)
      return
    }
    const action = actionList.find(
      (item) => item.displayName === reference.consumerDisplayName,
    )
    if (!action) return
    const slice =
      actionPropsSliceMap.get(reference.consumerDisplayName) ?? {}
    if (get(action, enabledPath) !== false) {
      set(slice, enabledPath, false)
    }
    actionPropsSliceMap.set(reference.consumerDisplayName, slice)
  })

  const widgetUpdateSlice = Array.from(widgetPropsSliceMap.entries()).map(
    ([displayName, propsSlice]) => ({
      displayName,
      propsSlice,
    }),
  )

  const actionUpdateSlice = Array.from(actionPropsSliceMap.entries()).map(
    ([displayName, propsSlice]) => {
      const action = actionList.find(
        (item) => item.displayName === displayName,
      )
      return {
        displayName,
        actionID: action!.actionID,
        propsSlice,
      }
    },
  )

  return { widgetUpdateSlice, actionUpdateSlice }
}

const resolveNextValue = (
  reference: ActionReferenceLocation,
  currentValue: unknown,
  targetDisplayName: string,
  strategy: ConsumerStrategy,
): unknown => {
  if (strategy.strategy === ActionReferenceHandleStrategy.REPLACE) {
    const replacementDisplayName = strategy.replacementDisplayName
    if (!replacementDisplayName) return SKIP
    if (reference.referenceType === ActionReferenceType.DYNAMIC_STRING) {
      return replaceDynamicStringValue(
        currentValue,
        targetDisplayName,
        replacementDisplayName,
      )
    }
    return replacementDisplayName
  }

  // UNLINK: drop the reference while keeping the consumer itself alive
  if (reference.referenceType === ActionReferenceType.EVENT_QUERY) {
    // a datasource event without a queryID can no longer run, disable it
    return ""
  }
  return unlinkDynamicStringValue(currentValue, targetDisplayName)
}

export const validateReplacementAction = (
  actionList: ActionItem<ActionContent>[],
  targetDisplayName: string,
  replacementDisplayName: string | undefined,
) => {
  if (!replacementDisplayName) return false
  if (replacementDisplayName === targetDisplayName) return false
  return actionList.some(
    (action) => action.displayName === replacementDisplayName,
  )
}

export const getReplacementCandidates = (
  actionList: ActionItem<ActionContent>[],
  targetAction: ActionItem<ActionContent>,
) => {
  // only same-type actions are valid replacements because their data shape
  // (e.g. transformer vs restapi) and executed result are compatible
  return actionList.filter(
    (action) =>
      action.displayName !== targetAction.displayName &&
      action.actionType === targetAction.actionType,
  )
}
