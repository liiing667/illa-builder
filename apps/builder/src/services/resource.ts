import { builderRequest } from "@illa-public/illa-net"
import { Resource, ResourceContent } from "@illa-public/public-types"
import { getCurrentTeamID } from "../utils/team"

export const fetchCreateResource = (
  data: Pick<
    Resource<ResourceContent>,
    "resourceName" | "resourceType" | "content"
  >,
) => {
  return builderRequest<Resource<ResourceContent>>(
    {
      method: "POST",
      url: "/resources",
      data,
    },
    { teamID: getCurrentTeamID() },
  )
}

export const fetchDeleteResource = (resourceID: string) => {
  return builderRequest<{ resourceID: string }>(
    {
      method: "DELETE",
      url: `/resources/${resourceID}`,
    },
    { teamID: getCurrentTeamID() },
  ).then(() => undefined)
}

export const fetchResources = (signal: AbortSignal) => {
  return builderRequest<Resource<ResourceContent>[]>(
    {
      url: "/resources",
      method: "GET",
      signal: signal,
    },
    { teamID: getCurrentTeamID() },
  )
}

interface IResourceMeta {
  Success: boolean
  Schema: Record<string, unknown>
}

export const fetchResourceMeta = async (resourceID: string) => {
  return builderRequest<IResourceMeta>(
    {
      url: `/resources/${resourceID}/meta`,
      method: "GET",
    },
    {
      teamID: getCurrentTeamID(),
    },
  )
}

export const getOAuthRefreshData = async (
  resourceID: string,
  signal: AbortSignal,
) => {
  return builderRequest<Resource<ResourceContent>>(
    {
      url: `/resources/${resourceID}/refresh`,
      method: "POST",
      signal,
    },
    {
      teamID: getCurrentTeamID(),
    },
  )
}
