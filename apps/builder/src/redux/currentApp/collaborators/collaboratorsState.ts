import { SenderType } from "@/page/AI/components/PreviewChat/interface"
import { MemberSnapshotInfo } from "@/redux/currentApp/collaborators/permission/permissionLogic"

export interface CollaboratorsInfo {
  id: string
  nickname: string
  avatar: string
  roomRole: SenderType
}

export interface CollaboratorsState {
  components: Record<string, CollaboratorsInfo[]>
  inRoomUsers: CollaboratorsInfo[]
  /**
   * Single member snapshot shared by the collaborators list and the publish
   * entry.  Every row carries the role + permission version pushed by the
   * server, so both surfaces always agree on who may write.
   */
  memberSnapshot: MemberSnapshotInfo[]
  /**
   * Newest permission version applied for the current user.  Starts at 0 and
   * is bumped whenever a `permissionVersionChange/remote` message arrives.
   */
  currentPermissionVersion: number
  /**
   * Write permission derived from `memberSnapshot` for the current user.
   * Updated atomically together with `memberSnapshot`.
   */
  canEditApp: boolean
}

export const CollaboratorsInitialState: CollaboratorsState = {
  inRoomUsers: [],
  components: {},
  memberSnapshot: [],
  currentPermissionVersion: 0,
  // Defaults to true so existing sessions keep working until the first
  // team-info seed or permission snapshot explicitly evaluates the role.
  canEditApp: true,
}
