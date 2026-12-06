import IconHotSpot from "@illa-public/icon-hot-spot"
import { t } from "i18next"
import { FC, memo, useEffect, useState } from "react"
import { useSelector } from "react-redux"
import { QuestionCircleIcon, Trigger, getColor } from "@illa-design/react"
import MissingResourceModal from "@/page/App/components/MissingRosourceModal"
import { getHasMissingResourceAction } from "@/redux/currentApp/action/actionSelector"
import { getHasDanglingActionReference } from "@/utils/actionDependency"

const MissingResourceButton: FC = () => {
  const hasMissingResources = useSelector(getHasMissingResourceAction)
  const hasDanglingActionReferences = useSelector(
    getHasDanglingActionReference,
  )
  const shouldShowTip =
    hasMissingResources || hasDanglingActionReferences

  const [shownMissingResource, setShownMissingResource] =
    useState(shouldShowTip)
  const [shownTooltip, setShownTooltip] = useState(false)

  useEffect(() => {
    setShownMissingResource(shouldShowTip)
  }, [shouldShowTip])

  const handleClickMissingResourceIcon = () => {
    setShownMissingResource(true)
  }

  const handleCloseModal = (shown: boolean) => {
    if (shown) {
      setShownMissingResource(true)
    } else {
      setShownMissingResource(false)
      setShownTooltip(true)
      setTimeout(() => {
        setShownTooltip(false)
      }, 1500)
    }
  }

  return (
    shouldShowTip && (
      <>
        <Trigger
          content={
            hasDanglingActionReferences
              ? t(
                  "editor.action.action_list.dependency_modal.dangling_tip",
                )
              : t("flow.editor.flow.tooltips.missing_resources")
          }
          position="right"
          popupVisible={shownTooltip}
          onVisibleChange={setShownTooltip}
        >
          <IconHotSpot onClick={handleClickMissingResourceIcon}>
            <QuestionCircleIcon color={getColor("orange", "03")} />
          </IconHotSpot>
        </Trigger>
        <MissingResourceModal
          shown={shownMissingResource}
          changeShown={handleCloseModal}
        />
      </>
    )
  )
}

export default memo(MissingResourceButton)
