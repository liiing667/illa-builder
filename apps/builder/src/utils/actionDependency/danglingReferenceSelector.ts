import { createSelector } from "@reduxjs/toolkit"
import { getActionList } from "@/redux/currentApp/action/actionSelector"
import {
  getComponentMap,
  getPageNameMapDescendantNodeDisplayNames,
} from "@/redux/currentApp/components/componentsSelector"
import { EVENT_ACTION_TYPE } from "@/utils/eventHandlerHelper"

export interface DanglingReferenceItem {
  consumerDisplayName: string
  pageDisplayName?: string
  propPath: string
  missingDisplayName: string
}

const CONTAINER_TYPES = new Set([
  "CONTAINER_NODE",
  "PAGE_NODE",
  "SECTION_NODE",
  "CANVAS",
  "DOT_PANEL",
  "MODAL_SECTION_NODE",
])

const collectDanglingEvents = (
  events: unknown,
  actionDisplayNames: Set<string>,
  consumerDisplayName: string,
  basePath: string,
  pageDisplayName: string | undefined,
  bucket: DanglingReferenceItem[],
) => {
  if (!Array.isArray(events)) return
  events.forEach((event, index) => {
    if (!event || typeof event !== "object") return
    const record = event as Record<string, unknown>
    if (record.actionType !== EVENT_ACTION_TYPE.DATA_SOURCE) return
    const queryID = record.queryID
    if (
      typeof queryID === "string" &&
      queryID &&
      !actionDisplayNames.has(queryID)
    ) {
      bucket.push({
        consumerDisplayName,
        pageDisplayName,
        propPath: `${basePath}[${index}].queryID`,
        missingDisplayName: queryID,
      })
    }
  })
}

/**
 * Detect references that point at action display names which no longer exist.
 * Used by the missing-resource entry point so a deleted action's leftovers on
 * any page (including copied pages) stay visible after the app reloads.
 */
export const getDanglingActionReferences = createSelector(
  [getActionList, getComponentMap, getPageNameMapDescendantNodeDisplayNames],
  (
    actionList,
    componentMap,
    pageNameMapDescendantNodeDisplayNames,
  ) => {
    const actionDisplayNames = new Set(
      actionList.map((action) => action.displayName),
    )
    const widgetToPageMap: Record<string, string> = {}
    Object.keys(pageNameMapDescendantNodeDisplayNames).forEach((pageName) => {
      pageNameMapDescendantNodeDisplayNames[pageName].forEach(
        (widgetDisplayName) => {
          widgetToPageMap[widgetDisplayName] = pageName
        },
      )
    })

    const dangling: DanglingReferenceItem[] = []

    Object.values(componentMap).forEach((node) => {
      if (!node || CONTAINER_TYPES.has(node.type)) return
      collectDanglingEvents(
        node.props?.events,
        actionDisplayNames,
        node.displayName,
        "events",
        widgetToPageMap[node.displayName],
        dangling,
      )
    })

    actionList.forEach((action) => {
      const content = action.content as
        | (Record<string, unknown> & {
            successEvent?: unknown
            failedEvent?: unknown
          })
        | undefined
      if (!content) return
      collectDanglingEvents(
        content.successEvent,
        actionDisplayNames,
        action.displayName,
        "content.successEvent",
        undefined,
        dangling,
      )
      collectDanglingEvents(
        content.failedEvent,
        actionDisplayNames,
        action.displayName,
        "content.failedEvent",
        undefined,
        dangling,
      )
    })

    return dangling
  },
)

export const getHasDanglingActionReference = createSelector(
  [getDanglingActionReferences],
  (dangling) => dangling.length > 0,
)
