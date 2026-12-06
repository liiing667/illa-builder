import { CaseReducer, PayloadAction } from "@reduxjs/toolkit"
import {
  CollaboratorsInfo,
  CollaboratorsState,
} from "@/redux/currentApp/collaborators/collaboratorsState"
import { MEMBER_ROLE } from "@/redux/currentApp/collaborators/permission/permissionConstants"
import {
  MemberSnapshotInfo,
  PermissionVersionChangePayload,
  getActiveMemberSnapshot,
  getMemberWritePermission,
  isNewerPermissionVersion,
  roleCanWriteApp,
  normalizeMemberSnapshot,
} from "@/redux/currentApp/collaborators/permission/permissionLogic"

// update component attach user
export const clearComponentAttachedUsers: CaseReducer<
  CollaboratorsState,
  PayloadAction<Record<string, CollaboratorsInfo[]>>
> = (state, action) => {
  const payload = action.payload || {}
  state.components =
    Object.keys(payload).reduce((result, key) => {
      return {
        ...result,
        [key]: (payload[key] || []).reverse(),
      }
    }, {}) || {}
}

// update component attach user
export const updateComponentAttachedUsers: CaseReducer<
  CollaboratorsState,
  PayloadAction<Record<string, CollaboratorsInfo[]>>
> = (state, action) => {
  const payload = action.payload || {}
  state.components =
    Object.keys(payload).reduce((result, key) => {
      return {
        ...result,
        [key]: (payload[key] || []).reverse(),
      }
    }, {}) || {}
}

// enter room
export const setInRoomUsers: CaseReducer<
  CollaboratorsState,
  PayloadAction<{ inRoomUsers: CollaboratorsInfo[] }>
> = (state, action) => {
  const inRoomUsers = [...action.payload.inRoomUsers].reverse()
  state.inRoomUsers = inRoomUsers

  // Keep the single member snapshot in sync with the room presence.
  // Existing rows keep their role / permission version (a presence update
  // must never silently change permissions); new members are inserted with a
  // read-only default until the first permission snapshot arrives.  Members
  // that have left the room are marked inactive so the collaborators list
  // drops them without touching the remaining members.
  const roomUserIDs = new Set(inRoomUsers.map((user) => user.id))
  const previousRows = new Map(
    state.memberSnapshot.map((member) => [member.id, member]),
  )
  state.memberSnapshot = inRoomUsers.map((user) => {
    const previous = previousRows.get(user.id)
    if (previous) {
      return {
        ...previous,
        nickname: user.nickname,
        avatar: user.avatar,
        roomRole: user.roomRole,
        isActive: true,
      }
    }
    return {
      id: user.id,
      nickname: user.nickname,
      avatar: user.avatar,
      roomRole: user.roomRole,
      userRole: MEMBER_ROLE.VIEWER,
      permissionVersion: state.currentPermissionVersion,
      isActive: true,
    }
  })

  // Preserve rows of members that are known to the snapshot but currently
  // out of the room, flagged inactive.
  previousRows.forEach((row, id) => {
    if (!roomUserIDs.has(id)) {
      state.memberSnapshot.push({ ...row, isActive: false })
    }
  })
}

/**
 * Initialize the current user's own snapshot row from the team info loaded
 * at editor startup.  This guarantees the write guard already knows the
 * correct permission before the first server-pushed permission version.
 */
export const initCurrentUserPermission: CaseReducer<
  CollaboratorsState,
  PayloadAction<{
    userID: string
    userRole: MEMBER_ROLE | number
    nickname?: string
    avatar?: string
    roomRole?: number
  }>
> = (state, action) => {
  const { userID, userRole, nickname, avatar, roomRole } = action.payload
  const existingIndex = state.memberSnapshot.findIndex(
    (member) => member.id === userID,
  )
  const nextRow: MemberSnapshotInfo = {
    id: userID,
    nickname: nickname ?? "",
    avatar: avatar ?? "",
    roomRole: (roomRole ?? 0) as MemberSnapshotInfo["roomRole"],
    userRole: userRole as MEMBER_ROLE,
    permissionVersion: state.currentPermissionVersion,
    isActive: true,
  }
  if (existingIndex >= 0) {
    state.memberSnapshot[existingIndex] = {
      ...state.memberSnapshot[existingIndex],
      ...nextRow,
      isActive: true,
    }
  } else {
    state.memberSnapshot.push(nextRow)
  }
  state.canEditApp = roleCanWriteApp(userRole)
}

/**
 * Apply a refreshed member snapshot produced by a real-time role change.
 *
 * The collaborators list (`inRoomUsers`) is rebuilt from the same snapshot as
 * the publish entry (`memberSnapshot`), and the current user's write
 * permission is recomputed at the same time.  Out-of-order or duplicated
 * versions are ignored.
 */
export const updateMemberPermissionVersion: CaseReducer<
  CollaboratorsState,
  PayloadAction<PermissionVersionChangePayload>
> = (state, action) => {
  const { permissionVersion, inRoomUsers, currentUserID, userID, userRole } =
    action.payload
  if (
    !isNewerPermissionVersion(
      permissionVersion,
      state.currentPermissionVersion,
    )
  ) {
    return
  }
  const memberSnapshot = normalizeMemberSnapshot(
    inRoomUsers,
    permissionVersion,
  ).map((member) =>
    member.id === userID
      ? { ...member, userRole, permissionVersion, isActive: true }
      : member,
  )
  const activeMembers = getActiveMemberSnapshot(memberSnapshot)
  state.memberSnapshot = memberSnapshot
  state.currentPermissionVersion = permissionVersion
  // Write permission is always evaluated for the user running this editor,
  // regardless of which member the role change targeted.
  state.canEditApp = getMemberWritePermission(
    memberSnapshot,
    currentUserID,
  )
  // The collaborators list reads the very same snapshot: removed members
  // disappear immediately while every other member keeps its online state.
  state.inRoomUsers = [...activeMembers].reverse()
}

/**
 * Synchronize the write permission flag without changing the snapshot. Used
 * when the editor initializes its own member row from the team info.
 */
export const updateCurrentUserWritePermission: CaseReducer<
  CollaboratorsState,
  PayloadAction<{ userID: string; canEditApp: boolean }>
> = (state, action) => {
  state.canEditApp = action.payload.canEditApp
}
