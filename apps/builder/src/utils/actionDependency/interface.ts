export enum ActionReferenceType {
  DYNAMIC_STRING = "DYNAMIC_STRING",
  EVENT_QUERY = "EVENT_QUERY",
}

export enum ActionReferenceConsumerType {
  WIDGET = "WIDGET",
  ACTION = "ACTION",
}

export interface ActionReferenceLocation {
  /**
   * displayName of the consumer node (widget or action)
   */
  consumerDisplayName: string
  /**
   * whether the consumer is a widget or another action
   */
  consumerType: ActionReferenceConsumerType
  /**
   * page displayName when the consumer is a widget,
   * undefined for actions because actions are app-level
   */
  pageDisplayName?: string
  /**
   * path of the referenced property inside the consumer,
   * e.g. "events[0].queryID", "content.successEvent[2].queryID",
   * "dataSource" (dynamic string)
   */
  propPath: string
  /**
   * how the target action is referenced
   */
  referenceType: ActionReferenceType
  /**
   * the raw value that holds the reference, useful for replacement
   */
  rawValue: unknown
}

export interface ActionDependencyResolution {
  /**
   * displayName of the action that is about to be deleted
   */
  targetDisplayName: string
  /**
   * every consumer reference found across all pages and actions
   */
  references: ActionReferenceLocation[]
  /**
   * unique consumer display names (widgets / actions)
   */
  consumerDisplayNames: string[]
  /**
   * unique page display names that contain at least one widget consumer,
   * including copied pages
   */
  referencedPageDisplayNames: string[]
}

export enum ActionReferenceHandleStrategy {
  /**
   * rewrite dynamic-string references to another action display name
   */
  REPLACE = "REPLACE",
  /**
   * remove the reference without deleting the consumer itself
   */
  UNLINK = "UNLINK",
}

export interface ActionReferenceHandleResult {
  widgetUpdateSlice: Array<{
    displayName: string
    propsSlice: Record<string, unknown>
  }>
  actionUpdateSlice: Array<{
    displayName: string
    actionID: string
    propsSlice: Record<string, unknown>
  }>
}
