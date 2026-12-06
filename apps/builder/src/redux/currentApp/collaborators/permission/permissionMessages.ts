import i18n from "@/i18n/config"

/**
 * Fallback English copy for permission-version related messages.
 *
 * The canonical translations live in the app locale bundles under
 * `editor.permission.*`.  These fallbacks keep the messages readable even
 * when a locale bundle does not yet contain the new keys.
 */
export const PERMISSION_MESSAGE_FALLBACK: Record<string, string> = {
  "editor.permission.write_revoked":
    "Your edit permission has been revoked. Unsaved changes were reverted.",
  "editor.permission.deploy.disabled":
    "You no longer have permission to publish this app.",
}

export const translatePermissionMessage = (key: string): string => {
  const translated = i18n.t(key)
  if (translated && translated !== key) {
    return translated
  }
  return PERMISSION_MESSAGE_FALLBACK[key] ?? key
}
