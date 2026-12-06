import { expect, test } from "@playwright/test"

/**
 * End-to-end contract for "one trackable instantiation" of an app:
 *
 * 1. Duplicating an app creates independent resources and rewrites every
 *    action reference to the new app's resource identity.
 * 2. Renaming / deleting a resource on either side never breaks the other.
 * 3. The source app (and therefore its existing share links) is untouched.
 * 4. The copied app opens and its actions are runnable.
 */
test.describe("App duplication with independent resources", () => {
  const teamIdentifier = process.env.ILLA_CLOUD_TEAM_IDENTITY
  const apiBase = process.env.ILLA_API_BASE_URL ?? ""
  const sourceAppName = `duplication-source-${Date.now()}`
  const duplicatedAppName = `${sourceAppName} Copy`

  let sourceAppID: string
  let copiedAppID: string
  let sourceResourceID: string
  let copiedResourceID: string

  test.afterAll(
    "delete the duplicated app created by the scenario",
    async ({ request }) => {
      if (!copiedAppID) return
      await request.delete(`${apiBase}/apps/${copiedAppID}`)
    },
  )

  test("copies pages, actions and resources under a new app identity", async ({
    page,
    request,
  }) => {
    // ---- Arrange: create a REST resource + an app consuming it --------
    const resourceResp = await request.post(`${apiBase}/resources`, {
      data: {
        resourceName: `duplication-rest-${Date.now()}`,
        resourceType: "restapi",
        content: {
          baseUrl: "https://example.com/api",
          urlParams: [],
          headers: [],
          cookies: [],
          authentication: "none",
        },
      },
    })
    expect(resourceResp.ok()).toBeTruthy()
    sourceResourceID = (await resourceResp.json()).data.resourceID

    const appResp = await request.post(`${apiBase}/apps`, {
      data: {
        appName: sourceAppName,
        initScheme: {
          displayName: "root",
          props: { pageSortedKey: ["page1"] },
          childrenNode: [
            {
              displayName: "page1",
              type: "PAGE_NODE",
              props: {},
              childrenNode: [],
            },
          ],
        },
      },
    })
    expect(appResp.ok()).toBeTruthy()
    sourceAppID = (await appResp.json()).data.appId

    const actionResp = await request.post(
      `${apiBase}/apps/${sourceAppID}/actions`,
      {
        data: {
          actionType: "restapi",
          displayName: "restapi1",
          resourceID: sourceResourceID,
          content: {
            method: "GET",
            url: "/users",
            headers: [],
            urlParams: [],
            bodyType: "none",
          },
          triggerMode: "manually",
          isVirtualResource: false,
          config: { public: false },
        },
      },
    )
    expect(actionResp.ok()).toBeTruthy()

    // ---- Act: open the source app and run the editor duplication ------
    await page.goto(`/${teamIdentifier}/app/${sourceAppID}`)
    await page.getByRole("button", { name: /more/i }).first().click()
    await page.getByText("Duplicate", { exact: true }).click()

    // The editor surfaces per-step progress of the instantiation.
    await expect(page).toHaveURL(
      new RegExp(`/${teamIdentifier}/app/(?!${sourceAppID})[a-z0-9-]+$`),
    )
    copiedAppID = new URL(page.url()).pathname.split("/").pop() as string
    expect(copiedAppID).not.toBe(sourceAppID)

    // ---- Assert: copied app owns a rewritten, independent resource ----
    const copiedAppResp = await request.get(
      `${apiBase}/apps/${copiedAppID}/versions/0`,
    )
    expect(copiedAppResp.ok()).toBeTruthy()
    const copiedApp = await copiedAppResp.json()
    const copiedAction = copiedApp.data.actions.find(
      (item: { displayName: string }) => item.displayName === "restapi1",
    )
    expect(copiedAction).toBeTruthy()
    copiedResourceID = copiedAction.resourceID
    expect(copiedResourceID).toBeTruthy()
    expect(copiedResourceID).not.toBe(sourceResourceID)

    // The source action still points at the original resource.
    const sourceAppResp = await request.get(
      `${apiBase}/apps/${sourceAppID}/versions/0`,
    )
    const sourceApp = await sourceAppResp.json()
    const sourceAction = sourceApp.data.actions.find(
      (item: { displayName: string }) => item.displayName === "restapi1",
    )
    expect(sourceAction.resourceID).toBe(sourceResourceID)

    // ---- Deleting the source resource must not break the copy ---------
    await request.delete(`${apiBase}/resources/${sourceResourceID}`)
    const refreshedCopy = await request.get(
      `${apiBase}/apps/${copiedAppID}/versions/0`,
    )
    const refreshedCopyJson = await refreshedCopy.json()
    const refreshedAction = refreshedCopyJson.data.actions.find(
      (item: { displayName: string }) => item.displayName === "restapi1",
    )
    expect(refreshedAction.resourceID).toBe(copiedResourceID)

    // ---- The copied app actually opens and the action can run ---------
    await page.goto(`/${teamIdentifier}/app/${copiedAppID}`)
    await expect(page.getByText(duplicatedAppName)).toBeVisible()
    const runResp = await request.post(
      `${apiBase}/apps/${copiedAppID}/actions/${copiedAction.actionID}/run`,
      {
        data: {
          resourceID: copiedResourceID,
          actionType: "restapi",
          displayName: "restapi1",
          content: copiedAction.content,
        },
      },
    )
    expect(runResp.ok()).toBeTruthy()

    // ---- Source share link remains resolvable ------------------------
    const shareLinkResp = await page.request.get(
      `${apiBase}/publicApps/${sourceAppID}/isPublic`,
    )
    expect(shareLinkResp.status()).not.toBe(404)
  })
})
