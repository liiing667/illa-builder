import { FC, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { useSelector } from "react-redux"
import {
  Modal,
  RadioGroup,
  Select,
  Tag,
} from "@illa-design/react"
import { getActionList } from "@/redux/currentApp/action/actionSelector"
import {
  ActionReferenceConsumerType,
  ActionReferenceHandleStrategy,
  ActionReferenceType,
  ConsumerStrategy,
  getReplacementCandidates,
  groupActionReferencesByConsumer,
} from "@/utils/actionDependency"
import { ActionDependencyAdjudicationProps } from "./interface"
import {
  adjudicationContentStyle,
  adjudicationTipStyle,
  consumerCardStyle,
  consumerHeaderStyle,
  consumerListStyle,
  consumerMetaStyle,
  consumerNameStyle,
  pageSummaryStyle,
  referencePathStyle,
  strategyRowStyle,
} from "./style"

const I18N_PREFIX = "editor.action.action_list.dependency_modal"

export const ActionDependencyAdjudication: FC<
  ActionDependencyAdjudicationProps
> = (props) => {
  const { visible, action, resolution, onCancel, onConfirm } = props
  const { t } = useTranslation()
  const actionList = useSelector(getActionList)
  const translate = (key: string, args?: Record<string, unknown>) =>
    t(`${I18N_PREFIX}.${key}`, args)

  const consumerGroups = useMemo(
    () => groupActionReferencesByConsumer(resolution),
    [resolution],
  )

  const replacementOptions = useMemo(() => {
    return getReplacementCandidates(actionList, action).map((item) => ({
      label: item.displayName,
      value: item.displayName,
    }))
  }, [actionList, action])

  const defaultReplacement = replacementOptions[0]?.value

  const [strategyMap, setStrategyMap] = useState<
    Record<string, ConsumerStrategy>
  >(() => {
    const initial: Record<string, ConsumerStrategy> = {}
    consumerGroups.forEach((group) => {
      initial[group.consumerDisplayName] = {
        consumerDisplayName: group.consumerDisplayName,
        strategy: ActionReferenceHandleStrategy.UNLINK,
        replacementDisplayName: defaultReplacement,
      }
    })
    return initial
  })

  const hasReplaceConsumer = Object.values(strategyMap).some(
    (item) => item.strategy === ActionReferenceHandleStrategy.REPLACE,
  )
  const replaceInvalid =
    hasReplaceConsumer && replacementOptions.length === 0

  const updateStrategy = (
    consumerDisplayName: string,
    strategy: ActionReferenceHandleStrategy,
  ) => {
    setStrategyMap((prev) => ({
      ...prev,
      [consumerDisplayName]: {
        ...prev[consumerDisplayName],
        consumerDisplayName,
        strategy,
        replacementDisplayName:
          strategy === ActionReferenceHandleStrategy.REPLACE
            ? prev[consumerDisplayName]?.replacementDisplayName ??
              defaultReplacement
            : prev[consumerDisplayName]?.replacementDisplayName,
      },
    }))
  }

  const updateReplacement = (
    consumerDisplayName: string,
    replacementDisplayName: string,
  ) => {
    setStrategyMap((prev) => ({
      ...prev,
      [consumerDisplayName]: {
        ...prev[consumerDisplayName],
        consumerDisplayName,
        replacementDisplayName,
      },
    }))
  }

  return (
    <Modal
      visible={visible}
      w="560px"
      closable
      maskClosable={false}
      title={translate("title", {
        displayName: action.displayName,
      })}
      okText={translate("confirm_delete")}
      cancelText={t("editor.component.cancel")}
      okButtonProps={{
        colorScheme: "red",
        disabled: replaceInvalid,
      }}
      onCancel={onCancel}
      onOk={() => {
        onConfirm(Object.values(strategyMap))
      }}
    >
      <div css={adjudicationContentStyle}>
        <div css={adjudicationTipStyle}>
          {translate("tip", {
            displayName: action.displayName,
            consumerCount: consumerGroups.length,
            pageCount: resolution.referencedPageDisplayNames.length,
          })}
        </div>
        {resolution.referencedPageDisplayNames.length > 0 && (
          <div css={pageSummaryStyle}>
            {translate("page_summary", {
              pageNames: resolution.referencedPageDisplayNames.join(", "),
            })}
          </div>
        )}
        {replaceInvalid && (
          <div css={pageSummaryStyle}>
            {translate("no_replacement_tip")}
          </div>
        )}
        <div css={consumerListStyle}>
          {consumerGroups.map((group) => {
            const currentStrategy =
              strategyMap[group.consumerDisplayName]?.strategy ??
              ActionReferenceHandleStrategy.UNLINK
            return (
              <div css={consumerCardStyle} key={group.consumerDisplayName}>
                <div css={consumerHeaderStyle}>
                  <span css={consumerNameStyle}>
                    {group.consumerDisplayName}
                  </span>
                  <Tag
                    colorScheme={
                      group.consumerType ===
                      ActionReferenceConsumerType.WIDGET
                        ? "techPurple"
                        : "grayBlue"
                    }
                  >
                    {group.consumerType ===
                    ActionReferenceConsumerType.WIDGET
                      ? translate("consumer_widget")
                      : translate("consumer_action")}
                  </Tag>
                </div>
                {group.pageDisplayName && (
                  <div css={consumerMetaStyle}>
                    {translate("belong_page", {
                      pageName: group.pageDisplayName,
                    })}
                  </div>
                )}
                <div css={referencePathStyle}>
                  {group.locations.map((location, index) => (
                    <div key={`${location.propPath}-${index}`}>
                      {location.referenceType ===
                      ActionReferenceType.EVENT_QUERY
                        ? translate("event_reference", {
                            propPath: location.propPath,
                          })
                        : translate("dynamic_reference", {
                            propPath: location.propPath,
                          })}
                    </div>
                  ))}
                </div>
                <div css={strategyRowStyle}>
                  <RadioGroup
                    type="button"
                    size="small"
                    value={currentStrategy}
                    options={[
                      {
                        label: translate("strategy_unlink"),
                        value: ActionReferenceHandleStrategy.UNLINK,
                      },
                      {
                        label: translate("strategy_replace"),
                        value: ActionReferenceHandleStrategy.REPLACE,
                        disabled: replacementOptions.length === 0,
                      },
                    ]}
                    onChange={(value) => {
                      updateStrategy(
                        group.consumerDisplayName,
                        value as ActionReferenceHandleStrategy,
                      )
                    }}
                  />
                  {currentStrategy ===
                    ActionReferenceHandleStrategy.REPLACE && (
                    <Select
                      w="200px"
                      size="small"
                      colorScheme="techPurple"
                      value={
                        strategyMap[group.consumerDisplayName]
                          ?.replacementDisplayName
                      }
                      options={replacementOptions}
                      placeholder={translate("select_replacement")}
                      onChange={(value) => {
                        updateReplacement(
                          group.consumerDisplayName,
                          value as string,
                        )
                      }}
                    />
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </Modal>
  )
}

ActionDependencyAdjudication.displayName = "ActionDependencyAdjudication"

export default ActionDependencyAdjudication
