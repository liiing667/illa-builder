import {
  ActionContent,
  ActionItem,
  ComponentMapNode,
  ComponentTreeNode,
} from "@illa-public/public-types"
import { createAction } from "@reduxjs/toolkit"
import type { UpdateComponentSlicePropsPayload } from "@/redux/currentApp/components/componentsPayload"
import type {
  ComponentsState,
  RootComponentNodeProps,
} from "@/redux/currentApp/components/componentsState"
import type { UpdateActionSlicePropsPayload } from "@/redux/currentApp/action/actionState"
import type { ExecutionState } from "@/redux/currentApp/executionTree/executionState"
import type {
  LayoutInfoState,
  WidgetLayoutInfo,
} from "@/redux/currentApp/layoutInfo/layoutInfoState"

export interface PageBatchStateShape {
  components: ComponentsState
  action: ActionItem<ActionContent>[]
  execution: ExecutionState
  layoutInfo: LayoutInfoState
}

export interface PageBatchImpactSet {
  pageNames: string[]
  pageNodes: ComponentTreeNode[]
  rootNode: ComponentMapNode
  rootProps: RootComponentNodeProps
  impactedNodeNames: string[]
  impactedActionDisplayNames: string[]
  impactedWidgetDisplayNames: string[]
  actionSnapshots: ActionItem<ActionContent>[]
  widgetPropsSnapshots: Record<string, Record<string, unknown>>
  layoutInfoSnapshots: Record<string, WidgetLayoutInfo>
  actionUpdates: UpdateActionSlicePropsPayload[]
  widgetUpdates: UpdateComponentSlicePropsPayload[]
}

export interface PageBatchDeletePayload {
  pageNames: string[]
  impactSet?: PageBatchImpactSet
}

export interface PageBatchRestorePayload {
  impactSet: PageBatchImpactSet
  deletePayload: PageBatchDeletePayload
}

export const deletePageBatchReducer = createAction<PageBatchDeletePayload>(
  "components/deletePageBatchReducer",
)

/**
 * Keep the inverse action name in line with the other undo actions. It is an
 * additive action from the history point of view because it puts pages back.
 */
export const restorePageBatchReducer = createAction<PageBatchRestorePayload>(
  "components/addPageBatchReducer",
)
