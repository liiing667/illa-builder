import { FC, useState } from "react"
import { useSelector } from "react-redux"
import { Trigger } from "@illa-design/react"
import { UserListItem } from "@/page/App/Module/PageNavBar/CollaboratorsList/ListItem"
import {
  avatarContainerStyle,
  moreIconStyle,
  userInfoListContainerStyle,
} from "@/page/App/Module/PageNavBar/CollaboratorsList/style"
import {
  getActiveCollaboratorSnapshot,
  getCurrentAppAttachUsers,
} from "@/redux/currentApp/collaborators/collaboratorsSelector"
import { CollaboratorsInfo } from "@/redux/currentApp/collaborators/collaboratorsState"

export const CollaboratorsList: FC = () => {
  const [mouseOver, setMouseOver] = useState(false)
  // Read the same member snapshot as the publish entry.  Fall back to the
  // legacy in-room list only before the first snapshot has been built.
  const memberSnapshot = useSelector(getActiveCollaboratorSnapshot)
  const inRoomUsers = useSelector(getCurrentAppAttachUsers) || []
  const currentCollaborator: CollaboratorsInfo[] =
    memberSnapshot.length > 0 ? memberSnapshot : inRoomUsers
  const usersLength = currentCollaborator.length

  const getRenderDOM = (dataList: CollaboratorsInfo[], type?: string) => (
    <>
      {dataList.map((user: CollaboratorsInfo, index) => {
        const { id, nickname, avatar } = user
        return (
          <UserListItem
            id={`${id}`}
            type={type}
            nickname={nickname}
            avatar={avatar}
            key={index}
          />
        )
      })}
    </>
  )
  if (usersLength <= 4) {
    return (
      <div css={avatarContainerStyle}>{getRenderDOM(currentCollaborator)}</div>
    )
  }

  return (
    <div css={avatarContainerStyle}>
      {getRenderDOM(currentCollaborator.slice(0, 3))}
      <Trigger
        trigger="hover"
        popupVisible={mouseOver}
        onVisibleChange={setMouseOver}
        content={
          <div css={userInfoListContainerStyle}>
            {getRenderDOM(currentCollaborator, "list")}
          </div>
        }
        position="bottom-end"
        showArrow={false}
        withoutPadding
        colorScheme="white"
      >
        <div css={moreIconStyle}>
          <span>{usersLength - 3 <= 99 ? `+${usersLength - 3}` : "99+"}</span>
        </div>
      </Trigger>
    </div>
  )
}
