import { ActionContent, ActionItem } from "@illa-public/public-types"
import { FC, useEffect, useRef, useState } from "react"
import { TriggerProvider } from "@illa-design/react"
import {
  registerActionDependencyAdjudicationRequester,
} from "@/page/App/components/Actions/api"
import {
  ActionDependencyResolution,
  ConsumerStrategy,
} from "@/utils/actionDependency"
import ActionDependencyAdjudication from "./index"

interface AdjudicationState {
  action: ActionItem<ActionContent>
  resolution: ActionDependencyResolution
}

/**
 * Mounts the dependency adjudication modal once in the App tree and exposes a
 * promise based requester so the imperative action-delete flow (context menu,
 * shortcut, undo/redo) can pause for a user decision.
 */
export const ActionDependencyAdjudicationModalController: FC = () => {
  const [state, setState] = useState<AdjudicationState | null>(null)
  const resolverRef = useRef<
    ((strategies: ConsumerStrategy[] | null) => void) | null
  >(null)

  useEffect(() => {
    registerActionDependencyAdjudicationRequester((action, resolution) => {
      return new Promise<ConsumerStrategy[] | null>((resolve) => {
        resolverRef.current = resolve
        setState({ action, resolution })
      })
    })
    return () => {
      registerActionDependencyAdjudicationRequester(null)
    }
  }, [])

  const handleCancel = () => {
    resolverRef.current?.(null)
    resolverRef.current = null
    setState(null)
  }

  const handleConfirm = (strategies: ConsumerStrategy[]) => {
    resolverRef.current?.(strategies)
    resolverRef.current = null
    setState(null)
  }

  if (!state) return null

  return (
    <TriggerProvider renderInBody zIndex={1010}>
      <ActionDependencyAdjudication
        key={state.action.actionID}
        visible
        action={state.action}
        resolution={state.resolution}
        onCancel={handleCancel}
        onConfirm={handleConfirm}
      />
    </TriggerProvider>
  )
}

ActionDependencyAdjudicationModalController.displayName =
  "ActionDependencyAdjudicationModalController"

export default ActionDependencyAdjudicationModalController
