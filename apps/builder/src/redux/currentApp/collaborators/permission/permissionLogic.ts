import { SenderType } from "@/page/AI/components/PreviewChat/interface"
import { MEMBER_ROLE, MIN_WRITABLE_ROLE } from "./permissionConstants"

/**
 * A single row of the member snapshot that both the collaborators list and
 * the publish entry read from.  `permissionVersion` is monotonically
 * increasing and is bumped every time a member's role is changed.
 */
export interface MemberSnapshotInfo {
  id: string
  nickname: string
  avatar: string
  roomRole: SenderType
  userRole: MEMBER_ROLE
  permissionVersion: number
  /** false means the member has been removed from the team / app. */
  isActive: boolean
}

export interface PermissionVersionChangePayload {
  /** The member whose role just changed. */
  userID: string
  userRole: MEMBER_ROLE
  permissionVersion: number
  /**
   * The user running this editor.  Write permission (`canEditApp`) is always
   * evaluated for this user, while `userID` identifies the changed member.
   * When the broadcast targets the current editor itself, the two are equal.
   */
  currentUserID: string
  inRoomUsers: MemberSnapshotInfo[]
}

/**
 * Whether a role still grants write access to the app.
 * Unknown / missing roles are treated as read-only.
 */
export const roleCanWriteApp = (role?: MEMBER_ROLE | number): boolean => {
  if (typeof role !== "number" || Number.isNaN(role)) {
    return false
  }
  // Role values are ordered from most powerful (OWNER = 1) to least
  // powerful (GUEST = 5), so a smaller number means more permissions.
  return role <= MIN_WRITABLE_ROLE
}

/**
 * Locate a member inside a snapshot.  Returns undefined when the member has
 * been removed.
 */
export const findMemberSnapshot = (
  members: MemberSnapshotInfo[],
  userID: string,
): MemberSnapshotInfo | undefined =>
  members.find((member) => member.id === userID && member.isActive)

/**
 * Resolve the current write permission for a given user purely from the
 * member snapshot.  Removed or missing members can never write.
 */
export const getMemberWritePermission = (
  members: MemberSnapshotInfo[],
  userID: string,
): boolean => {
  const member = findMemberSnapshot(members, userID)
  if (!member) {
    return false
  }
  return roleCanWriteApp(member.userRole)
}

/**
 * Whether an incoming snapshot is newer than the version the client has
 * already applied.  Equal versions are ignored so duplicated websocket
 * messages never trigger a second rollback, and out-of-order messages can
 * never resurrect a revoked permission.
 */
export const isNewerPermissionVersion = (
  incomingVersion: number,
  currentVersion: number,
): boolean => incomingVersion > currentVersion

/**
 * The collaborators list and the publish button must read the very same
 * snapshot.  Removed members are filtered out but every remaining member is
 * preserved (including read-only viewers whose online state must not be
 * affected by another member's downgrade).
 */
export const getActiveMemberSnapshot = (
  members: MemberSnapshotInfo[],
): MemberSnapshotInfo[] => members.filter((member) => member.isActive)

/**
 * Decide whether a newly pushed snapshot downgrades the current user from a
 * writable role to a read-only role.
 *
 * @param previousCanWrite write permission derived from the previous snapshot
 * @param nextCanWrite write permission derived from the new snapshot
 */
export const isWritePermissionRevoked = (
  previousCanWrite: boolean,
  nextCanWrite: boolean,
): boolean => previousCanWrite && !nextCanWrite

/**
 * Build the normalized member list carried by a permission version change
 * message.  Defensive defaults keep malformed server payloads from crashing
 * the editor.
 */
export const normalizeMemberSnapshot = (
  inRoomUsers: Array<
    Partial<MemberSnapshotInfo> & Pick<MemberSnapshotInfo, "id">
  >,
  fallbackVersion: number,
): MemberSnapshotInfo[] =>
  inRoomUsers.map((user) => ({
    id: user.id,
    nickname: user.nickname ?? "",
    avatar: user.avatar ?? "",
    roomRole: (user.roomRole ?? 0) as SenderType,
    userRole:
      typeof user.userRole === "number"
        ? user.userRole
        : MEMBER_ROLE.VIEWER,
    permissionVersion:
      typeof user.permissionVersion === "number"
        ? user.permissionVersion
        : fallbackVersion,
    isActive: user.isActive !== false,
  }))
