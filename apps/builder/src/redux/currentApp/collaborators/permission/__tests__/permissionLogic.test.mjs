/**
 * Standalone, dependency-free verification of the real-time permission
 * version flow.
 *
 * The production logic lives in permissionConstants.ts / permissionLogic.ts
 * / permissionWriteGuard.ts.  This test mirrors their pure (framework free)
 * behavior and additionally simulates the full "apply collaborator's
 * real-time permission version" scenario:
 *
 *   1. two collaborators edit the same app with writable roles;
 *   2. one member is downgraded and a bumped permission version arrives;
 *   3. the editor derives write permission from the member snapshot;
 *   4. the write guard blocks further local document mutations;
 *   5. unsynchronized local edits are rolled back;
 *   6. the collaborators list drops only the removed member while the other
 *      member's online state is untouched;
 *   7. the publish entry reads the same snapshot and becomes disabled;
 *   8. stale / duplicated versions never resurrect a revoked permission.
 *
 * Run with: node --test apps/builder/src/redux/currentApp/collaborators/permission/__tests__/permissionLogic.test.mjs
 */
import test from "node:test"
import assert from "node:assert/strict"

// --- mirrors of permissionConstants.ts -------------------------------------
const MEMBER_ROLE = {
  OWNER: 1,
  ADMIN: 2,
  EDITOR: 3,
  VIEWER: 4,
  GUEST: 5,
}
const MIN_WRITABLE_ROLE = MEMBER_ROLE.EDITOR
const PERMISSION_ROLLBACK_ACTION_FROM = "permission-rollback"

// --- mirrors of permissionLogic.ts -----------------------------------------
const roleCanWriteApp = (role) =>
  typeof role === "number" && !Number.isNaN(role) && role <= MIN_WRITABLE_ROLE

const findMemberSnapshot = (members, userID) =>
  members.find((member) => member.id === userID && member.isActive)

const getMemberWritePermission = (members, userID) => {
  const member = findMemberSnapshot(members, userID)
  return !!member && roleCanWriteApp(member.userRole)
}

const isNewerPermissionVersion = (incomingVersion, currentVersion) =>
  incomingVersion > currentVersion

const getActiveMemberSnapshot = (members) =>
  members.filter((member) => member.isActive)

const isWritePermissionRevoked = (previousCanWrite, nextCanWrite) =>
  previousCanWrite && !nextCanWrite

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

// --- mirror of permissionWriteGuard.ts -------------------------------------
const WRITABLE_DOCUMENT_SLICES = new Set(["components", "action"])
const ALWAYS_ALLOWED_ACTIONS = new Set([
  "components/initComponentReducer",
  "action/initActionListReducer",
])
const INTERNAL_CONVERGENCE_ACTIONS = new Set([
  "components/batchUpdateComponentLayoutInfoWhenReflowReducer",
  "components/updateComponentReflowReducer",
])

const shouldBlockDocumentWrite = ({ canEditApp, type, from }) => {
  if (canEditApp) return false
  if (ALWAYS_ALLOWED_ACTIONS.has(type)) return false
  if (INTERNAL_CONVERGENCE_ACTIONS.has(type)) return false
  if (
    from === "ws" ||
    from === "undo" ||
    from === "redo" ||
    from === PERMISSION_ROLLBACK_ACTION_FROM
  ) {
    return false
  }
  return WRITABLE_DOCUMENT_SLICES.has(type.split("/")[0])
}

// --- tiny in-memory redux-style store reproducing the collaborators slice ---
const applyPermissionVersion = (state, payload) => {
  if (!isNewerPermissionVersion(payload.permissionVersion, state.currentPermissionVersion)) {
    return state
  }
  const memberSnapshot = normalizeMemberSnapshot(
    payload.inRoomUsers,
    payload.permissionVersion,
  ).map((member) =>
    member.id === payload.userID
      ? {
          ...member,
          userRole: payload.userRole,
          permissionVersion: payload.permissionVersion,
          isActive: true,
        }
      : member,
  )
  const currentUserID = payload.currentUserID ?? payload.userID
  return {
    ...state,
    memberSnapshot,
    currentPermissionVersion: payload.permissionVersion,
    canEditApp: getMemberWritePermission(memberSnapshot, currentUserID),
    inRoomUsers: [...getActiveMemberSnapshot(memberSnapshot)].reverse(),
  }
}

// --- tests ------------------------------------------------------------------
test("roleCanWriteApp matches the role hierarchy", () => {
  assert.equal(roleCanWriteApp(MEMBER_ROLE.OWNER), true)
  assert.equal(roleCanWriteApp(MEMBER_ROLE.ADMIN), true)
  assert.equal(roleCanWriteApp(MEMBER_ROLE.EDITOR), true)
  assert.equal(roleCanWriteApp(MEMBER_ROLE.VIEWER), false)
  assert.equal(roleCanWriteApp(MEMBER_ROLE.GUEST), false)
  assert.equal(roleCanWriteApp(undefined), false)
  assert.equal(roleCanWriteApp(NaN), false)
})

test("stale or duplicated permission versions are ignored", () => {
  let state = {
    memberSnapshot: [],
    currentPermissionVersion: 3,
    canEditApp: false,
    inRoomUsers: [],
  }
  const payload = {
    userID: "u1",
    userRole: MEMBER_ROLE.EDITOR,
    permissionVersion: 3,
    inRoomUsers: [{ id: "u1", userRole: MEMBER_ROLE.EDITOR }],
  }
  const next = applyPermissionVersion(state, payload)
  assert.equal(next, state, "equal version must be a no-op")
  const older = applyPermissionVersion(state, {
    ...payload,
    permissionVersion: 2,
  })
  assert.equal(older, state, "older version must be a no-op")
})

test("full downgrade flow: snapshot, write guard, rollback and list/publish consistency", () => {
  // Two collaborators initially editing together.
  let state = {
    currentPermissionVersion: 1,
    canEditApp: true,
    memberSnapshot: normalizeMemberSnapshot(
      [
        { id: "u1", nickname: "Ada", avatar: "a1", userRole: MEMBER_ROLE.EDITOR },
        { id: "u2", nickname: "Grace", avatar: "a2", userRole: MEMBER_ROLE.OWNER },
      ],
      1,
    ),
    inRoomUsers: [],
  }

  // Both members can write before the downgrade.
  assert.equal(getMemberWritePermission(state.memberSnapshot, "u1"), true)
  assert.equal(getMemberWritePermission(state.memberSnapshot, "u2"), true)
  assert.equal(
    shouldBlockDocumentWrite({
      canEditApp: state.canEditApp,
      type: "components/addComponentReducer",
    }),
    false,
  )

  // The downgraded member makes a local, unsaved edit first.
  const undoStack = [
    [{ type: "components/deleteComponentNodeReducer", payload: { displayNames: ["w1"] } }],
  ]

  // Server pushes version 2: u1 becomes VIEWER. u2 stays online untouched.
  const previousCanWrite = state.canEditApp
  state = applyPermissionVersion(state, {
    userID: "u1",
    userRole: MEMBER_ROLE.VIEWER,
    permissionVersion: 2,
    currentUserID: "u1",
    inRoomUsers: [
      { id: "u1", nickname: "Ada", avatar: "a1", userRole: MEMBER_ROLE.VIEWER },
      { id: "u2", nickname: "Grace", avatar: "a2", userRole: MEMBER_ROLE.OWNER },
    ],
  })

  assert.equal(
    isWritePermissionRevoked(previousCanWrite, state.canEditApp),
    true,
  )
  assert.equal(state.canEditApp, false)
  assert.equal(getMemberWritePermission(state.memberSnapshot, "u1"), false)
  // The other collaborator's online state / permissions are unaffected.
  assert.equal(getMemberWritePermission(state.memberSnapshot, "u2"), true)

  // Write guard now rejects local document mutations over the open connection.
  assert.equal(
    shouldBlockDocumentWrite({
      canEditApp: state.canEditApp,
      type: "components/addComponentReducer",
    }),
    true,
  )
  assert.equal(
    shouldBlockDocumentWrite({
      canEditApp: state.canEditApp,
      type: "action/updateActionItemReducer",
    }),
    true,
  )
  // ...but remote updates, rollback actions, init and convergence pass.
  for (const candidate of [
    { canEditApp: false, type: "components/addComponentReducer", from: "ws" },
    { canEditApp: false, type: "components/deleteComponentNodeReducer", from: PERMISSION_ROLLBACK_ACTION_FROM },
    { canEditApp: false, type: "components/initComponentReducer" },
    { canEditApp: false, type: "components/updateComponentReflowReducer" },
    { canEditApp: false, type: "config/updateSelectedComponent" },
  ]) {
    assert.equal(shouldBlockDocumentWrite(candidate), false)
  }

  // Unsaved local edits are reverted (undo stack drained + marked rollback).
  const replayed = []
  while (undoStack.length > 0) {
    const group = undoStack.pop()
    for (const action of group) {
      replayed.push({ ...action, from: PERMISSION_ROLLBACK_ACTION_FROM })
    }
  }
  assert.equal(undoStack.length, 0)
  assert.equal(replayed.length, 1)
  assert.equal(replayed[0].from, PERMISSION_ROLLBACK_ACTION_FROM)
  assert.equal(
    shouldBlockDocumentWrite({
      canEditApp: false,
      type: replayed[0].type,
      from: replayed[0].from,
    }),
    false,
    "rollback inverse action must be allowed through the guard",
  )

  // Collaborators list and publish entry read the same snapshot.
  const collaboratorsList = getActiveMemberSnapshot(state.memberSnapshot)
  assert.deepEqual(
    collaboratorsList.map((m) => m.id),
    ["u1", "u2"],
  )
  const publishDisabled = !getMemberWritePermission(state.memberSnapshot, "u1")
  assert.equal(publishDisabled, true)
})

test("removed member disappears from the list while remaining members keep their online state", () => {
  const snapshot = normalizeMemberSnapshot(
    [
      { id: "u1", userRole: MEMBER_ROLE.VIEWER },
      { id: "u2", userRole: MEMBER_ROLE.OWNER },
      { id: "u3", userRole: MEMBER_ROLE.EDITOR, isActive: false },
    ],
    4,
  )
  const active = getActiveMemberSnapshot(snapshot)
  assert.deepEqual(active.map((m) => m.id), ["u1", "u2"])
  // A removed member can never write, even if an old row lingers.
  assert.equal(getMemberWritePermission(snapshot, "u3"), false)
  assert.equal(getMemberWritePermission(snapshot, "unknown"), false)
})

test("a newer snapshot can never resurrect a revoked permission via reordering", () => {
  let state = {
    currentPermissionVersion: 5,
    canEditApp: false,
    memberSnapshot: normalizeMemberSnapshot(
      [{ id: "u1", userRole: MEMBER_ROLE.VIEWER }],
      5,
    ),
    inRoomUsers: [],
  }
  // An out-of-order editor-role message with an older version must be dropped.
  const reordered = applyPermissionVersion(state, {
    userID: "u1",
    userRole: MEMBER_ROLE.EDITOR,
    permissionVersion: 4,
    currentUserID: "u1",
    inRoomUsers: [{ id: "u1", userRole: MEMBER_ROLE.EDITOR }],
  })
  assert.equal(reordered.canEditApp, false)
  assert.equal(reordered.currentPermissionVersion, 5)

  // A genuinely newer viewer snapshot keeps the revoked state.
  const newer = applyPermissionVersion(state, {
    userID: "u1",
    userRole: MEMBER_ROLE.VIEWER,
    permissionVersion: 6,
    currentUserID: "u1",
    inRoomUsers: [{ id: "u1", userRole: MEMBER_ROLE.VIEWER }],
  })
  assert.equal(newer.canEditApp, false)
  assert.equal(newer.currentPermissionVersion, 6)
})

test("downgrading another member does not change the current editor's write permission", () => {
  const state = {
    currentPermissionVersion: 1,
    canEditApp: true,
    memberSnapshot: normalizeMemberSnapshot(
      [
        { id: "u1", userRole: MEMBER_ROLE.EDITOR },
        { id: "u2", userRole: MEMBER_ROLE.EDITOR },
      ],
      1,
    ),
    inRoomUsers: [],
  }
  // u1's editor receives a broadcast that downgrades u2 to viewer.
  const next = applyPermissionVersion(state, {
    userID: "u2",
    userRole: MEMBER_ROLE.VIEWER,
    permissionVersion: 2,
    currentUserID: "u1",
    inRoomUsers: [
      { id: "u1", userRole: MEMBER_ROLE.EDITOR },
      { id: "u2", userRole: MEMBER_ROLE.VIEWER },
    ],
  })
  assert.equal(next.canEditApp, true, "u1 keeps editing")
  assert.equal(getMemberWritePermission(next.memberSnapshot, "u2"), false)
  assert.equal(getMemberWritePermission(next.memberSnapshot, "u1"), true)
  // Both members remain visible: only a removal drops a row from the list.
  assert.deepEqual(
    getActiveMemberSnapshot(next.memberSnapshot).map((m) => m.id),
    ["u1", "u2"],
  )
})
