import {
  ActionContent,
  ActionItem,
  ComponentTreeNode,
} from "@illa-public/public-types"
import { klona } from "klona"
import { set, toPath } from "lodash-es"
import type { UpdateComponentSlicePropsPayload } from "@/redux/currentApp/components/componentsPayload"
import type { ComponentsState } from "@/redux/currentApp/components/componentsState"
import type { UpdateActionSlicePropsPayload } from "@/redux/currentApp/action/actionState"
import type { ExecutionState } from "@/redux/currentApp/executionTree/executionState"
import type {
  LayoutInfoState,
  WidgetLayoutInfo,
} from "@/redux/currentApp/layoutInfo/layoutInfoState"
import { buildTreeByMapNode, flatTreeToMap } from "@/utils/componentNode/flatTree"
import { DisplayNameGenerator } from "@/utils/generators/generateDisplayName"
import {
  PageBatchDeletePayload,
  PageBatchImpactSet,
  PageBatchRestorePayload,
  PageBatchStateShape,
} from "./pageBatchChangeAction"

const propertyPathsToString = (paths: Array<string | number>) => paths.join(".")

const collectNodeNames = (
  node: ComponentTreeNode,
  affectedNodeNames: Set<string>,
) => {
  if (!node) return
  affectedNodeNames.add(node.displayName)
  node.childrenNode?.forEach((childNode) => {
    collectNodeNames(childNode, affectedNodeNames)
  })
}

const addActionUpdate = (
  actionUpdatesMap: Record<string, UpdateActionSlicePropsPayload>,
  action: ActionItem<ActionContent>,
  propsSlice: UpdateActionSlicePropsPayload["propsSlice"],
) => {
  if (!propsSlice || Object.keys(propsSlice).length === 0) return
  const currentUpdate = actionUpdatesMap[action.displayName]
  if (currentUpdate) {
    currentUpdate.propsSlice = {
      ...propsSlice,
      ...currentUpdate.propsSlice,
    }
  } else {
    actionUpdatesMap[action.displayName] = {
      displayName: action.displayName,
      actionID: action.actionID,
      propsSlice,
    }
  }
}

const addWidgetUpdate = (
  widgetUpdatesMap: Record<string, UpdateComponentSlicePropsPayload>,
  displayName: string,
  propsSlice: UpdateComponentSlicePropsPayload["propsSlice"],
) => {
  if (!propsSlice || Object.keys(propsSlice).length === 0) return
  const currentUpdate = widgetUpdatesMap[displayName]
  if (currentUpdate) {
    currentUpdate.propsSlice = {
      ...propsSlice,
      ...currentUpdate.propsSlice,
    }
  } else {
    widgetUpdatesMap[displayName] = {
      displayName,
      propsSlice,
    }
  }
}

const collectEventPageReferences = (
  events: unknown,
  prefix: string,
  pageNames: Set<string>,
  affectedNodeNames: Set<string>,
  propsSlice: UpdateActionSlicePropsPayload["propsSlice"],
) => {
  if (!Array.isArray(events)) return
  events.forEach((event, index) => {
    if (!event || typeof event !== "object") return
    const currentEvent = event as Record<string, unknown>
    const pagePath = currentEvent.pagePath
    if (typeof pagePath === "string" && pageNames.has(pagePath)) {
      propsSlice[`${prefix}.${index}.pagePath`] = undefined
      propsSlice[`${prefix}.${index}.viewPath`] = undefined
    }

    const viewPath = currentEvent.viewPath
    if (typeof viewPath === "string" && affectedNodeNames.has(viewPath)) {
      propsSlice[`${prefix}.${index}.viewPath`] = undefined
    }

    ["widgetID", "queryID", "stateDisplayName"].forEach((fieldName) => {
      const referenceName = currentEvent[fieldName]
      if (
        typeof referenceName === "string" &&
        affectedNodeNames.has(referenceName)
      ) {
        propsSlice[`${prefix}.${index}.${fieldName}`] = undefined
      }
    })
  })
}

const collectExecutionReferenceUpdates = (
  state: PageBatchStateShape,
  affectedNodeNames: Set<string>,
  actionUpdatesMap: Record<string, UpdateActionSlicePropsPayload>,
  widgetUpdatesMap: Record<string, UpdateComponentSlicePropsPayload>,
) => {
  const independencies = state.execution?.independencies ?? {}
  const actions = Array.isArray(state.action) ? state.action : []
  Object.keys(independencies).forEach((referencePath) => {
    const referencePathArray = toPath(referencePath)
    if (
      referencePathArray.length === 0 ||
      !affectedNodeNames.has(referencePathArray[0])
    ) {
      return
    }

    independencies[referencePath]?.forEach((usedPath) => {
      const usedPathArray = toPath(usedPath)
      const displayName = usedPathArray[0]
      if (!displayName || usedPathArray.length <= 1) return
      const propsPath = propertyPathsToString(usedPathArray.slice(1))
      const usedAction = actions.find(
        (action) => action.displayName === displayName,
      )
      if (usedAction) {
        addActionUpdate(actionUpdatesMap, usedAction, {
          [propsPath]: undefined,
        })
        return
      }
      if (state.components[displayName]) {
        addWidgetUpdate(widgetUpdatesMap, displayName, {
          [propsPath]: undefined,
        })
      }
    })
  })
}

const uniqueNames = (names: string[]) => Array.from(new Set(names))

export const createPageBatchImpactSet = (
  state: PageBatchStateShape,
  pageNames: string[],
): PageBatchImpactSet | null => {
  const components = state?.components
  const rootNode = components?.root
  if (!rootNode || !Array.isArray(rootNode.childrenNode)) return null

  const rootProps = rootNode.props ?? {}
  const pageSortedKey = Array.isArray(rootProps.pageSortedKey)
    ? rootProps.pageSortedKey
    : rootNode.childrenNode
  const normalizedRootProps = {
    ...rootProps,
    pageSortedKey,
  }
  const requestedPageNames = uniqueNames(pageNames ?? [])
  const validPageNames = pageSortedKey.filter(
    (pageName) =>
      requestedPageNames.includes(pageName) &&
      rootNode.childrenNode.includes(pageName),
  )

  // A batch operation must not remove the last page. Keep the single-page
  // interaction guard in the caller, but also protect this action at reducer
  // level so a malformed caller cannot leave an app without a page.
  if (validPageNames.length === 0 || validPageNames.length >= pageSortedKey.length) {
    return null
  }

  const pageNameSet = new Set(validPageNames)
  const affectedNodeNames = new Set<string>()
  const pageNodes = validPageNames.map((pageName) => {
    const pageNode = buildTreeByMapNode(pageName, components)
    collectNodeNames(pageNode, affectedNodeNames)
    return klona(pageNode)
  })

  const actionUpdatesMap: Record<string, UpdateActionSlicePropsPayload> = {}
  const widgetUpdatesMap: Record<string, UpdateComponentSlicePropsPayload> = {}
  const actionSnapshotsMap: Record<
    string,
    ActionItem<ActionContent>
  > = {}
  const widgetPropsSnapshots: Record<string, Record<string, unknown>> = {}

  const actions = Array.isArray(state.action) ? state.action : []
  actions.forEach((action) => {
    const propsSlice: UpdateActionSlicePropsPayload["propsSlice"] = {}
    const advancedConfigPages = action.config?.advancedConfig?.pages
    if (Array.isArray(advancedConfigPages)) {
      const nextPages = advancedConfigPages.filter(
        (pageName) => !pageNameSet.has(pageName),
      )
      if (nextPages.length !== advancedConfigPages.length) {
        propsSlice["config.advancedConfig.pages"] = nextPages
      }
    }

    const actionContent = action.content as Record<string, unknown> | undefined
    collectEventPageReferences(
      actionContent?.successEvent,
      "content.successEvent",
      pageNameSet,
      affectedNodeNames,
      propsSlice,
    )
    collectEventPageReferences(
      actionContent?.failedEvent,
      "content.failedEvent",
      pageNameSet,
      affectedNodeNames,
      propsSlice,
    )

    if (Object.keys(propsSlice).length > 0) {
      addActionUpdate(actionUpdatesMap, action, propsSlice)
      actionSnapshotsMap[action.displayName] = klona(action)
    }
  })

  Object.keys(components).forEach((displayName) => {
    const component = components[displayName]
    const events = component?.props?.events
    if (!Array.isArray(events)) return
    const propsSlice: UpdateComponentSlicePropsPayload["propsSlice"] = {}
    collectEventPageReferences(
      events,
      "events",
      pageNameSet,
      affectedNodeNames,
      propsSlice,
    )
    if (Object.keys(propsSlice).length > 0) {
      addWidgetUpdate(widgetUpdatesMap, displayName, propsSlice)
      widgetPropsSnapshots[displayName] = klona(component.props ?? {})
    }
  })

  collectExecutionReferenceUpdates(
    state,
    affectedNodeNames,
    actionUpdatesMap,
    widgetUpdatesMap,
  )

  // A dependency update can add actions/widgets that were not found by the
  // static event scan. Snapshot them once so undo can restore the exact value.
  Object.values(actionUpdatesMap).forEach((actionUpdate) => {
    if (actionSnapshotsMap[actionUpdate.displayName]) return
    const action = actions.find(
      (item) =>
        item.actionID === actionUpdate.actionID ||
        item.displayName === actionUpdate.displayName,
    )
    if (action) {
      actionSnapshotsMap[action.displayName] = klona(action)
    }
  })
  Object.keys(widgetUpdatesMap).forEach((displayName) => {
    if (widgetPropsSnapshots[displayName]) return
    const component = components[displayName]
    if (component) {
      widgetPropsSnapshots[displayName] = klona(component.props ?? {})
    }
  })

  const layoutInfoSnapshots: Record<string, WidgetLayoutInfo> = {}
  const widgetsLayoutInfo = state.layoutInfo?.widgetsLayoutInfo ?? {}
  affectedNodeNames.forEach((displayName) => {
    if (widgetsLayoutInfo[displayName]) {
      layoutInfoSnapshots[displayName] = klona(
        widgetsLayoutInfo[displayName],
      )
    }
  })

  const actionUpdates = Object.values(actionUpdatesMap)
  const widgetUpdates = Object.values(widgetUpdatesMap)
  const actionSnapshots = Object.values(actionSnapshotsMap)

  return {
    pageNames: validPageNames,
    pageNodes,
    rootNode: {
      ...rootNode,
      childrenNode: [...rootNode.childrenNode],
      props: klona(normalizedRootProps),
    },
    rootProps: klona(normalizedRootProps),
    impactedNodeNames: Array.from(affectedNodeNames),
    impactedActionDisplayNames: actionSnapshots.map(
      (action) => action.displayName,
    ),
    impactedWidgetDisplayNames: widgetUpdates.map(
      (widgetUpdate) => widgetUpdate.displayName,
    ),
    actionSnapshots,
    widgetPropsSnapshots,
    layoutInfoSnapshots,
    actionUpdates,
    widgetUpdates,
  }
}

const purgeExecutionNodeCache = (
  execution: ExecutionState,
  nodeNames: string[],
): ExecutionState => {
  const names = new Set(nodeNames)
  if (names.size === 0) return execution

  const isNodePath = (path: string) => {
    const [displayName] = toPath(path)
    return displayName ? names.has(displayName) : false
  }

  const result = klona(execution.result ?? {})
  names.forEach((displayName) => {
    delete result[displayName]
  })

  const error = Object.keys(execution.error ?? {}).reduce(
    (nextError: Record<string, unknown>, errorPath) => {
      if (!isNodePath(errorPath)) {
        nextError[errorPath] = execution.error[errorPath]
      }
      return nextError
    },
    {},
  )

  const dependencies = Object.keys(execution.dependencies ?? {}).reduce(
    (
      nextDependencies: ExecutionState["dependencies"],
      dependencyPath,
    ) => {
      if (isNodePath(dependencyPath)) return nextDependencies
      const targetPaths = execution.dependencies[dependencyPath] ?? []
      if (targetPaths.some(isNodePath)) return nextDependencies
      nextDependencies[dependencyPath] = targetPaths
      return nextDependencies
    },
    {},
  )

  const independencies = Object.keys(execution.independencies ?? {}).reduce(
    (
      nextIndependencies: ExecutionState["dependencies"],
      independencyPath,
    ) => {
      if (isNodePath(independencyPath)) return nextIndependencies
      const usedPaths = execution.independencies[independencyPath] ?? []
      if (usedPaths.some(isNodePath)) return nextIndependencies
      nextIndependencies[independencyPath] = usedPaths
      return nextIndependencies
    },
    {},
  )

  return {
    ...execution,
    result,
    error,
    dependencies,
    independencies,
  }
}

const getNextCurrentPage = (
  rootProps: PageBatchImpactSet["rootProps"],
  pageNameSet: Set<string>,
  nextPageSortedKey: string[],
) => {
  const originSortedKey = Array.isArray(rootProps.pageSortedKey)
    ? rootProps.pageSortedKey
    : []
  const originPageIndex = Math.max(
    0,
    Math.min(
      Number(rootProps.currentPageIndex ?? 0),
      Math.max(originSortedKey.length - 1, 0),
    ),
  )
  const originCurrentPage = originSortedKey[originPageIndex]
  const currentPageStillExists =
    typeof originCurrentPage === "string" && !pageNameSet.has(originCurrentPage)
  const nextCurrentPageIndex = currentPageStillExists
    ? nextPageSortedKey.indexOf(originCurrentPage)
    : Math.min(originPageIndex, Math.max(nextPageSortedKey.length - 1, 0))
  const homepageStillExists =
    typeof rootProps.homepageDisplayName === "string" &&
    !pageNameSet.has(rootProps.homepageDisplayName)

  return {
    nextCurrentPageIndex: Math.max(nextCurrentPageIndex, 0),
    nextHomepageDisplayName: homepageStillExists
      ? rootProps.homepageDisplayName
      : nextPageSortedKey[Math.max(nextCurrentPageIndex, 0)] ??
        nextPageSortedKey[0],
    currentPageStillExists,
  }
}

export const applyPageBatchDelete = <T extends PageBatchStateShape>(
  state: T,
  impactSet: PageBatchImpactSet,
): T => {
  const components = klona(state.components)
  const rootNode = components.root
  const actions = klona(state.action ?? [])
  const layoutInfo: LayoutInfoState = {
    ...state.layoutInfo,
    widgetsLayoutInfo: klona(state.layoutInfo?.widgetsLayoutInfo ?? {}),
  }
  const pageNameSet = new Set(impactSet.pageNames)
  const nextRootProps = klona(impactSet.rootProps)
  const nextPageSortedKey = (
    impactSet.rootProps.pageSortedKey ?? impactSet.rootNode.childrenNode
  ).filter((pageName) => !pageNameSet.has(pageName))
  const nextRootChildrenNode = impactSet.rootNode.childrenNode.filter(
    (displayName) => !pageNameSet.has(displayName),
  )
  const {
    nextCurrentPageIndex,
    nextHomepageDisplayName,
    currentPageStillExists,
  } = getNextCurrentPage(impactSet.rootProps, pageNameSet, nextPageSortedKey)

  rootNode.childrenNode = nextRootChildrenNode
  rootNode.props = {
    ...nextRootProps,
    pageSortedKey: nextPageSortedKey,
    currentPageIndex: nextCurrentPageIndex,
    homepageDisplayName: nextHomepageDisplayName,
    currentSubPagePath: currentPageStillExists
      ? nextRootProps.currentSubPagePath
      : undefined,
  }

  impactSet.impactedNodeNames.forEach((displayName) => {
    delete components[displayName]
    delete layoutInfo.widgetsLayoutInfo[displayName]
  })

  impactSet.actionUpdates.forEach((actionUpdate) => {
    const actionIndex = actions.findIndex(
      (action) =>
        action.actionID === actionUpdate.actionID ||
        action.displayName === actionUpdate.displayName,
    )
    if (actionIndex === -1) return
    const nextAction = klona(actions[actionIndex])
    Object.keys(actionUpdate.propsSlice).forEach((path) => {
      set(nextAction, path, actionUpdate.propsSlice[path])
    })
    actions[actionIndex] = nextAction
  })

  impactSet.widgetUpdates.forEach((widgetUpdate) => {
    const currentComponent = components[widgetUpdate.displayName]
    if (!currentComponent) return
    const nextProps = klona(currentComponent.props ?? {})
    Object.keys(widgetUpdate.propsSlice).forEach((path) => {
      set(nextProps, path, widgetUpdate.propsSlice[path])
    })
    currentComponent.props = nextProps
  })

  const purgeNames = uniqueNames([
    ...impactSet.impactedNodeNames,
    ...impactSet.impactedActionDisplayNames,
    ...impactSet.impactedWidgetDisplayNames,
  ])
  const execution = purgeExecutionNodeCache(state.execution, purgeNames)

  DisplayNameGenerator.removeDisplayNameMulti(impactSet.impactedNodeNames)

  return {
    ...state,
    components,
    action: actions,
    layoutInfo,
    execution,
  }
}

export const applyPageBatchRestore = <T extends PageBatchStateShape>(
  state: T,
  payload: PageBatchRestorePayload,
): T => {
  const { impactSet } = payload
  const components = klona(state.components)
  const actions = klona(state.action ?? [])
  const layoutInfo: LayoutInfoState = {
    ...state.layoutInfo,
    widgetsLayoutInfo: {
      ...(state.layoutInfo?.widgetsLayoutInfo ?? {}),
      ...klona(impactSet.layoutInfoSnapshots),
    },
  }

  components.root = {
    ...components.root,
    ...klona(impactSet.rootNode),
    props: klona(impactSet.rootProps),
  }

  impactSet.pageNodes.forEach((pageNode) => {
    Object.assign(components, flatTreeToMap(klona(pageNode)))
  })

  impactSet.actionSnapshots.forEach((actionSnapshot) => {
    const actionIndex = actions.findIndex(
      (action) =>
        action.actionID === actionSnapshot.actionID ||
        action.displayName === actionSnapshot.displayName,
    )
    if (actionIndex === -1) {
      actions.push(klona(actionSnapshot))
    } else {
      actions[actionIndex] = klona(actionSnapshot)
    }
  })

  Object.keys(impactSet.widgetPropsSnapshots).forEach((displayName) => {
    const component = components[displayName]
    if (!component) return
    component.props = klona(impactSet.widgetPropsSnapshots[displayName])
  })

  const purgeNames = uniqueNames([
    ...impactSet.impactedNodeNames,
    ...impactSet.impactedActionDisplayNames,
    ...impactSet.impactedWidgetDisplayNames,
  ])
  const execution = purgeExecutionNodeCache(state.execution, purgeNames)
  DisplayNameGenerator.addDisplayNames(impactSet.impactedNodeNames)

  return {
    ...state,
    components,
    action: actions,
    layoutInfo,
    execution,
  }
}

export const applyPageBatchDeletePayload = <T extends PageBatchStateShape>(
  state: T,
  payload: PageBatchDeletePayload,
): T => {
  const impactSet =
    payload.impactSet ?? createPageBatchImpactSet(state, payload.pageNames)
  if (!impactSet) return state
  return applyPageBatchDelete(state, impactSet)
}
