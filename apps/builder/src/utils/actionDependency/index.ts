export {
  groupActionReferencesByConsumer,
  scanActionReferences,
} from "./scanActionReference"
export {
  buildActionReferenceHandleResult,
  getReplacementCandidates,
  validateReplacementAction,
} from "./resolveActionReference"
export {
  getDanglingActionReferences,
  getHasDanglingActionReference,
} from "./danglingReferenceSelector"
export type { DanglingReferenceItem } from "./danglingReferenceSelector"
export type { ConsumerStrategy } from "./resolveActionReference"
export {
  ActionReferenceConsumerType,
  ActionReferenceHandleStrategy,
  ActionReferenceType,
} from "./interface"
export type {
  ActionDependencyResolution,
  ActionReferenceHandleResult,
  ActionReferenceLocation,
} from "./interface"
