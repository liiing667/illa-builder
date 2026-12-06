import { ActionContent, ActionItem } from "@illa-public/public-types"
import {
  ActionDependencyResolution,
  ConsumerStrategy,
} from "@/utils/actionDependency"

export interface ActionDependencyAdjudicationProps {
  visible: boolean
  action: ActionItem<ActionContent>
  resolution: ActionDependencyResolution
  onCancel: () => void
  onConfirm: (strategies: ConsumerStrategy[]) => void | Promise<void>
}
