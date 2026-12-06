import IconHotSpot from "@illa-public/icon-hot-spot"
import { ILLA_MIXPANEL_EVENT_TYPE } from "@illa-public/mixpanel-utils"
import {
  FC,
  MouseEvent,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react"
import { useTranslation } from "react-i18next"
import { useDispatch, useSelector } from "react-redux"
import { Button, DeleteIcon, PlusIcon } from "@illa-design/react"
import { PanelBar } from "@/components/PanelBar"
import { getPageDisplayNameMapViewDisplayName } from "@/redux/currentApp/components/componentsSelector"
import { componentsActions } from "@/redux/currentApp/components/componentsSlice"
import { RootComponentNodeProps } from "@/redux/currentApp/components/componentsState"
import { getRootNodeExecutionResult } from "@/redux/currentApp/executionTree/executionSelector"
import { FocusManager } from "@/utils/focusManager"
import { generatePageConfig } from "@/utils/generators/generatePageOrSectionConfig"
import { trackInEditor } from "@/utils/mixpanelHelper"
import { ShortCutContext } from "@/utils/shortcut/shortcutProvider"
import PageItem from "./components/PageItem"
import {
  batchDeleteButtonStyle,
  pageSpaceTreeStyle,
  pageTreeHeaderActionsStyle,
} from "./style"

export const PageSpaceTree: FC = () => {
  const { t } = useTranslation()
  const rootNodeProps = useSelector(
    getRootNodeExecutionResult,
  ) as RootComponentNodeProps
  const {
    currentPageIndex,
    homepageDisplayName,
    pageSortedKey = [],
    currentSubPagePath,
  } = rootNodeProps

  const currentPageDisplayName = pageSortedKey[currentPageIndex]
  const dispatch = useDispatch()
  const shortcut = useContext(ShortCutContext)
  const [selectedPageNames, setSelectedPageNames] = useState<string[]>([])

  const handleClickAddButton = useCallback(
    (e: MouseEvent<HTMLButtonElement>) => {
      e.stopPropagation()
      trackInEditor(ILLA_MIXPANEL_EVENT_TYPE.CLICK, {
        element: "add_page",
      })
      const newPageConfig = generatePageConfig()
      dispatch(componentsActions.addPageNodeWithSortOrderReducer(newPageConfig))
    },
    [dispatch],
  )

  const pageDisplayNameMapSubPageDisplayName = useSelector(
    getPageDisplayNameMapViewDisplayName,
  )
  const pageDisplayNames = useMemo(
    () => Object.keys(pageDisplayNameMapSubPageDisplayName),
    [pageDisplayNameMapSubPageDisplayName],
  )

  useEffect(() => {
    setSelectedPageNames((selectedNames) =>
      selectedNames.filter((displayName) =>
        pageDisplayNames.includes(displayName),
      ),
    )
  }, [pageDisplayNames])

  const handleBatchSelect = useCallback(
    (pageName: string, selected: boolean) => {
      setSelectedPageNames((selectedNames) => {
        if (selected) {
          return selectedNames.includes(pageName)
            ? selectedNames
            : [...selectedNames, pageName]
        }
        return selectedNames.filter((displayName) => displayName !== pageName)
      })
    },
    [],
  )

  const handleBatchDelete = useCallback(
    (e: MouseEvent<HTMLButtonElement>) => {
      e.stopPropagation()
      if (
        selectedPageNames.length === 0 ||
        selectedPageNames.length >= pageDisplayNames.length
      ) {
        return
      }
      trackInEditor(ILLA_MIXPANEL_EVENT_TYPE.CLICK, {
        element: "batch_delete_page",
      })
      shortcut.showDeleteDialog(selectedPageNames, "pages", {
        originPageSortedKey: pageSortedKey,
      })
    },
    [pageDisplayNames.length, pageSortedKey, selectedPageNames, shortcut],
  )

  return (
    <PanelBar
      title={t("editor.data_work_space.pages_title")}
      destroyChildrenWhenClose
      customIcon={
        <div css={pageTreeHeaderActionsStyle}>
          {selectedPageNames.length > 0 && (
            <Button
              css={batchDeleteButtonStyle}
              size="small"
              colorScheme="red"
              leftIcon={<DeleteIcon />}
              disabled={
                selectedPageNames.length >= pageDisplayNames.length
              }
              onClick={handleBatchDelete}
            >
              {t("editor.inspect.header.action_menu.delete")}
            </Button>
          )}
          <IconHotSpot onClick={handleClickAddButton}>
            <PlusIcon />
          </IconHotSpot>
        </div>
      }
      onIllaFocus={() => {
        FocusManager.switchFocus("data_page")
      }}
    >
      <div css={pageSpaceTreeStyle}>
        {Object.keys(pageDisplayNameMapSubPageDisplayName).map((key, index) => {
          const isHomePage = homepageDisplayName
            ? homepageDisplayName === key
            : index === 0
          return (
            <PageItem
              isHomePage={isHomePage}
              pageName={key}
              key={key}
              level={1}
              subPagePaths={pageDisplayNameMapSubPageDisplayName[key]}
              currentPagePath={currentPageDisplayName}
              currentSubPagePath={currentSubPagePath}
              batchSelected={selectedPageNames.includes(key)}
              onBatchSelect={handleBatchSelect}
            />
          )
        })}
      </div>
    </PanelBar>
  )
}
