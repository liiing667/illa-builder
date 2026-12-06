/**
 * Reducer-level verification of the collaborators slice permission flow.
 *
 * Mirrors collaboratorsReducer.ts without pulling in the redux toolkit /
 * path-alias toolchain so it can run with the bare node test runner:
 *   node --test .../permissionReducer.test.mjs
 *
 * It covers the exact scenario from the bug report: a member edits in a
 * second window, gets downgraded, and both the collaborators list and the
 * publish entry must reflect the same member snapshot while the remaining
 * collaborators stay online.
 */
import test from "node:test"
import assert from "node:assert/strict"

const MEMBER_ROLE = { OWNER: 1, ADMIN: 2, EDITOR: 3, VIEWER: 4, GUEST: 5 }

const roleCanWriteApp = (role) =>
  typeof role === "number" && role <= MEMBER_ROLE.EDITOR

const normalizeMemberSnapshot = (inRoomUsers, fallbackVersion) =>
  inRoomUsers.map((user) => ({
    id: user.id,
    nickname: user.nickname ?? "",
    avatar: user.avatar ?? "",
    roomRole: user.roomRole ?? 0,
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

const getActiveMemberSnapshot = (members) =>
  members.filter((member) => member.isActive)

const getMemberWritePermission = (members, userID) => {
  const member = members.find((m) => m.id === userID && m.isActive)
  return !!member && roleCanWriteApp(member.userRole)
}

// Mirror of updateMemberPermissionVersion reducer.
const updateMemberPermissionVersion = (state, action) => {
  const { permissionVersion, inRoomUsers, currentUserID, userID, userRole } =
    action.payload
  if (!(permissionVersion > state.currentPermissionVersion)) {
    return state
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
  return {
    ...state,
    memberSnapshot,
    currentPermissionVersion: permissionVersion,
    canEditApp: getMemberWritePermission(memberSnapshot, currentUserID),
    inRoomUsers: [...activeMembers].reverse(),
  }
}

// Mirror of setInRoomUsers reducer.
const setInRoomUsers = (state, inRoomUsers) => {
  const reversed = [...inRoomUsers].reverse()
  const roomUserIDs = new Set(reversed.map((user) => user.id))
  const previousRows = new Map(
    state.memberSnapshot.map((member) => [member.id, member]),
  )
  const memberSnapshot = reversed.map((user) => {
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
  previousRows.forEach((row, id) => {
    if (!roomUserIDs.has(id)) {
      memberSnapshot.push({ ...row, isActive: false })
    }
  })
  return { ...state, inRoomUsers: reversed, memberSnapshot }
}

test("second-window downgrade updates list + publish snapshot atomically and preserves other members' presence", () => {
  // Window 2: both members editing together (enter/remote populated the room).
  let state = {
    inRoomUsers: [],
    components: {},
    memberSnapshot: [],
    currentPermissionVersion: 0,
    canEditApp: true,
  }
  state = setInRoomUsers(state, [
    { id: "u1", nickname: "Ada", avatar: "a1", roomRole: 1 },
    { id: "u2", nickname: "Grace", avatar: "a2", roomRole: 1 },
  ])
  assert.equal(state.inRoomUsers.length, 2)
  // New room members default to read-only until seeded/permission snapshot.
  assert.equal(
    getMemberWritePermission(state.memberSnapshot, "u1"),
    false,
  )

  // Seeded own permission (from team info): u1 is editor.
  state = {
    ...state,
    memberSnapshot: state.memberSnapshot.map((m) =>
      m.id === "u1" ? { ...m, userRole: MEMBER_ROLE.EDITOR } : m,
    ),
    canEditApp: true,
  }

  // Permission version 2: u1 downgraded to VIEWER while u2 stays OWNER.
  state = updateMemberPermissionVersion(state, {
    payload: {
      userID: "u1",
      currentUserID: "u1",
      userRole: MEMBER_ROLE.VIEWER,
      permissionVersion: 2,
      inRoomUsers: [
        { id: "u1", nickname: "Ada", avatar: "a1", roomRole: 1, userRole: MEMBER_ROLE.VIEWER },
        { id: "u2", nickname: "Grace", avatar: "a2", roomRole: 1, userRole: MEMBER_ROLE.OWNER },
      ],
    },
  })

 // Publish button state (same snapshot as the list).
  assert.equal(state.canEditApp, false)
  assert.equal(
    getMemberWritePermission(state.memberSnapshot, "u1"),
    false,
  )
  // Collaborators list still shows both; only a removal drops a row.
  assert.deepEqual(
    getActiveMemberSnapshot(state.memberSnapshot).map((m) => m.id),
    ["u1", "u2"],
  )
  // Other collaborator's online/role state untouched.
  const u2 = state.memberSnapshot.find((m) => m.id === "u2")
  assert.equal(u2.userRole, MEMBER_ROLE.OWNER)
  assert.equal(u2.isActive, true)

  // A later room-presence update (u2 keeps editing) must not restore u1's
  // role and must keep the revoked write permission.
  state = setInRoomUsers(state, [
    { id: "u1", nickname: "Ada", avatar: "a1", roomRole: 1 },
    { id: "u2", nickname: "Grace", avatar: "a2", roomRole: 1 },
  ])
  const u1AfterPresence = state.memberSnapshot.find((m) => m.id === "u1")
  assert.equal(u1AfterPresence.userRole, MEMBER_ROLE.VIEWER)
  assert.equal(
    getMemberWritePermission(state.memberSnapshot, "u1"),
    false,
  )

  // Removal: only the removed member disappears.
  state = updateMemberPermissionVersion(state, {
    payload: {
      userID: "u1",
      currentUserID: "u1",
      userRole: MEMBER_ROLE.GUEST,
      permissionVersion: 3,
      inRoomUsers: [
        { id: "u2", nickname: "Grace", avatar: "a2", roomRole: 1, userRole: MEMBER_ROLE.OWNER },
      ],
    },
  })
  assert.deepEqual(
    getActiveMemberSnapshot(state.memberSnapshot).map((m) => m.id),
    ["u2"],
  )
  assert.equal(
    getMemberWritePermission(state.memberSnapshot, "u1"),
    false,
  )
  assert.equal(
    getMemberWritePermission(state.memberSnapshot, "u2"),
    true,
  )
})
