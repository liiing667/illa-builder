// Allows Node's built-in test runner to resolve the bundler-style,
// extensionless relative imports used throughout the builder sources.
import { existsSync } from "node:fs"
import { fileURLToPath, pathToFileURL } from "node:url"

export async function resolve(specifier, context, nextResolve) {
  if (
    specifier.startsWith("@illa-public/") ||
    specifier === "@/store" ||
    specifier.startsWith("@/services/") ||
    specifier.startsWith("@/utils/componentNode/")
  ) {
    return {
      url: `stub:${specifier}`,
      shortCircuit: true,
    }
  }
  if (specifier.startsWith("./") || specifier.startsWith("../")) {
    try {
      return await nextResolve(specifier, context)
    } catch (error) {
      const base = new URL(specifier, context.parentURL)
      for (const candidate of [
        `${fileURLToPath(base)}.ts`,
        `${fileURLToPath(base)}/index.ts`,
      ]) {
        if (existsSync(candidate)) {
          return nextResolve(pathToFileURL(candidate).href, context)
        }
      }
      throw error
    }
  }
  return nextResolve(specifier, context)
}

// External workspace packages are not installed in the offline sandbox;
// type-only imports are erased by the TypeScript transform, so any runtime
// import reaching this hook for an "@illa-public/*" specifier is replaced
// with an empty module.
export async function load(url, context, nextLoad) {
  if (url.startsWith("stub:")) {
    if (url === "stub:@/utils/componentNode/flatTree") {
      return {
        format: "module",
        source:
          "export function buildTreeByMapNode(_root, nodes){ return nodes }",
        shortCircuit: true,
      }
    }
    if (url === "stub:@/store") {
      return {
        format: "module",
        source:
          "export default { getState: () => { throw new Error('store unavailable in tests') } }",
        shortCircuit: true,
      }
    }
    if (url.startsWith("stub:@/services/")) {
      return {
        format: "module",
        source:
          "const handler = { get: () => async () => ({ data: {} }) };" +
          "export default new Proxy({}, handler);" +
          "export const createApp = async () => '';" +
          "export const fetchDeleteApp = async () => undefined;" +
          "export const fetchCreateAction = async () => ({ data: { actionID: '' } });" +
          "export const fetchCreateActionForApp = async () => ({ data: { actionID: '' } });" +
          "export const fetchDeleteActionForApp = async () => ({ data: { actionID: '' } });" +
          "export const duplicateAIAgent = async () => ({ data: { aiAgentID: '' } });" +
          "export const deleteAIAgent = async () => undefined;" +
          "export const fetchCreateResource = async () => ({ data: { resourceID: '' } });" +
          "export const fetchDeleteResource = async () => undefined;",
        shortCircuit: true,
      }
    }
    return {
      format: "module",
      source: "export default {}",
      shortCircuit: true,
    }
  }
  return nextLoad(url, context)
}
