import {
  convertPathToString,
  hasDynamicStringSnippet,
} from "@illa-public/dynamic-string"
import {
  ActionContent,
  ActionItem,
  ComponentMapNode,
} from "@illa-public/public-types"
import { get, toPath } from "lodash-es"
import { RootState } from "@/store"
import { getActionList } from "@/redux/currentApp/action/actionSelector"
import {
  getComponentMap,
  getPageNameMapDescendantNodeDisplayNames,
} from "@/redux/currentApp/components/componentsSelector"
import {
  getInDependenciesMap,
} from "@/redux/currentApp/executionTree/executionSelector"
import { EVENT_ACTION_TYPE } from "@/utils/eventHandlerHelper"
import {
  ActionDependencyResolution,
  ActionReferenceConsumerType,
  ActionReferenceLocation,
  ActionReferenceType,
} from "./interface"

const EVENT_ARRAY_KEYS = ["events", "successEvent", "failedEvent"] as const

const isPlainContainerNode = (node: ComponentMapNode) => {
  return (
    node.type === "CONTAINER_NODE" ||
    node.type === "PAGE_NODE" ||
    node.type === "SECTION_NODE" ||
    node.type === "CANVAS" ||
    node.type === "DOT_PANEL" ||
    node.type === "MODAL_SECTION_NODE"
  )
}

/**
 * Walk an event handler array and collect datasource events whose queryID
 * points at the target action. Event references are plain strings, they do
 * not contain any {{ }} snippet so they never show up in the dependency map.
 */
const collectEventReferences = (
  events: unknown,
  consumerDisplayName: string,
  consumerType: ActionReferenceConsumerType,
  basePath: string,
  targetDisplayName: string,
  pageDisplayName: string | undefined,
  bucket: ActionReferenceLocation[],
) => {
  if (!Array.isArray(events)) return
  events.forEach((event, index) => {
    if (!event || typeof event !== "object") return
    const eventRecord = event as Record<string, unknown>
    if (
      eventRecord.actionType === EVENT_ACTION_TYPE.DATA_SOURCE &&
      eventRecord.queryID === targetDisplayName
    ) {
      bucket.push({
        consumerDisplayName,
        consumerType,
        pageDisplayName,
        propPath: convertPathToString([basePath, index, "queryID"]),
        referenceType: ActionReferenceType.EVENT_QUERY,
        rawValue: eventRecord.queryID,
      })
    }
  })
}

/**
 * Resolve every consumer of an action display name across the whole app.
 *
 * Two kinds of references are covered:
 * 1. dynamic strings {{ actionName.xxx }} via the execution independency map,
 *    which is built from all pages instead of the current page only;
 * 2. datasource event handlers (queryID) on widget events and action
 *    success/failed events, which are stored as plain strings.
 */
export const scanActionReferences = (
  rootState: RootState,
  targetAction: ActionItem<ActionContent>,
): ActionDependencyResolution => {
  const targetDisplayName = targetAction.displayName
  const references: ActionReferenceLocation[] = []

  const actionList = getActionList(rootState)
  const componentMap = getComponentMap(rootState)
  const pageNameMapDescendantNodeDisplayNames =
    getPageNameMapDescendantNodeDisplayNames(rootState)
  const widgetToPageMap: Record<string, string> = {}
  Object.keys(pageNameMapDescendantNodeDisplayNames).forEach((pageName) => {
    pageNameMapDescendantNodeDisplayNames[pageName].forEach(
      (widgetDisplayName) => {
        widgetToPageMap[widgetDisplayName] = pageName
      },
    )
  })

  // 1. dynamic string references from the global independency map
  const independenciesMap = getInDependenciesMap(rootState)
  Object.keys(independenciesMap).forEach((dependencyPath) => {
    const pathSegments = toPath(dependencyPath)
    if (pathSegments[0] !== targetDisplayName) return
    const usedPaths = independenciesMap[dependencyPath]
    usedPaths.forEach((usedPath) => {
      const usedPathSegments = toPath(usedPath)
      const consumerDisplayName = usedPathSegments[0]
      if (consumerDisplayName === targetDisplayName) return
      const propPath = convertPathToString(usedPathSegments.slice(1))
      const consumerNode = componentMap[consumerDisplayName]
      // read the raw (unevaluated) value from the widget props or the action,
      // execution.result only holds evaluated values without {{ }} snippets
      const rawValue = consumerNode
        ? get(consumerNode.props, propPath)
        : get(
            actionList.find(
              (item) => item.displayName === consumerDisplayName,
            ),
            propPath,
          )
      if (!hasDynamicStringSnippet(rawValue)) return
      // only widgets and actions can be rewritten through the existing
      // batch-update reducers; global data / built-in seeds are skipped
      const consumerAction = actionList.find(
        (item) => item.displayName === consumerDisplayName,
      )
      if (!consumerNode && !consumerAction) return
      const consumerType = consumerNode
        ? ActionReferenceConsumerType.WIDGET
        : ActionReferenceConsumerType.ACTION
      references.push({
        consumerDisplayName,
        consumerType,
        pageDisplayName: widgetToPageMap[consumerDisplayName],
        propPath,
        referenceType: ActionReferenceType.DYNAMIC_STRING,
        rawValue,
      })
    })
  })

  // 2a. datasource event handlers on every widget of every page
  Object.values(componentMap).forEach((node) => {
    if (!node || isPlainContainerNode(node)) return
    const events = node.props?.events
    collectEventReferences(
      events,
      node.displayName,
      ActionReferenceConsumerType.WIDGET,
      "events",
      targetDisplayName,
      widgetToPageMap[node.displayName],
      references,
    )
  })

  // 2b. datasource event handlers on action success/failed events
  actionList.forEach((action) => {
    if (action.displayName === targetDisplayName) return
    const content = action.content as
      | (ActionContent & {
          successEvent?: unknown
          failedEvent?: unknown
        })
      | undefined
    if (!content) return
    EVENT_ARRAY_KEYS.forEach((eventKey) => {
      if (eventKey === "events") return
      collectEventReferences(
        content[eventKey],
        action.displayName,
        ActionReferenceConsumerType.ACTION,
        convertPathToString(["content", eventKey]),
        targetDisplayName,
        undefined,
        references,
      )
    })
  })

  const consumerDisplayNames = Array.from(
    new Set(references.map((item) => item.consumerDisplayName)),
  )
  const referencedPageDisplayNames = Array.from(
    new Set(
      references
        .filter((item) => item.pageDisplayName)
        .map((item) => item.pageDisplayName as string),
    ),
  )

  return {
    targetDisplayName,
    references,
    consumerDisplayNames,
    referencedPageDisplayNames,
  }
}

/**
 * Group references by consumer so the adjudication modal can render one row
 * per consumer instead of one row per raw reference.
 */
export const groupActionReferencesByConsumer = (
  resolution: ActionDependencyResolution,
) => {
  const consumerMap = new Map<
    string,
    {
      consumerDisplayName: string
      consumerType: ActionReferenceConsumerType
      pageDisplayName?: string
      locations: ActionReferenceLocation[]
    }
  >()
  resolution.references.forEach((reference) => {
    const existing = consumerMap.get(reference.consumerDisplayName)
    if (existing) {
      existing.locations.push(reference)
      if (!existing.pageDisplayName && reference.pageDisplayName) {
        existing.pageDisplayName = reference.pageDisplayName
      }
      return
    }
    consumerMap.set(reference.consumerDisplayName, {
      consumerDisplayName: reference.consumerDisplayName,
      consumerType: reference.consumerType,
      pageDisplayName: reference.pageDisplayName,
      locations: [reference],
    })
  })
  return Array.from(consumerMap.values())
}
