/**
 * Real-time permission version.
 *
 * A collaborator keeps an editable connection only while the role carried by
 * the latest member snapshot still grants write access.  Whenever a team
 * member's role is changed (for example downgraded from editor to viewer) the
 * backend pushes a new member snapshot together with a bumped
 * `permissionVersion` over the existing websocket connection.  The editor
 * reacts to the new version by revoking write access, rolling back any
 * unsynchronized local edits and refreshing every UI surface that depends on
 * the same snapshot.
 */

/**
 * The role numbers mirror `USER_ROLE` from `@illa-public/public-types`.
 * They are redeclared locally so this module stays free of cross-package
 * imports and can be unit tested in isolation.
 */
export enum MEMBER_ROLE {
  OWNER = 1,
  ADMIN = 2,
  EDITOR = 3,
  VIEWER = 4,
  GUEST = 5,
}

/**
 * Minimum role that is allowed to write (edit) an app.
 * VIEWER / GUEST are read-only.
 */
export const MIN_WRITABLE_ROLE = MEMBER_ROLE.EDITOR

/**
 * Redux broadcast type used by the server to push the refreshed member
 * snapshot after a role change.  The same shape as the existing
 * `enter/remote` message keeps it compatible with the websocket payload
 * structure (`{ type, payload }`).
 */
export const PERMISSION_VERSION_CHANGE_BROADCAST =
  "permissionVersionChange/remote"

/**
 * Marker attached to every action that is replayed while rolling back
 * unsynchronized local edits after a permission downgrade.
 */
export const PERMISSION_ROLLBACK_ACTION_FROM = "permission-rollback"
