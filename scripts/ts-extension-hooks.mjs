/**
 * Minimal ESM resolve hook for the dependency-free publish-checkpoint
 * verification scripts.
 *
 * The application source follows the repository convention of extensionless
 * relative TypeScript imports (resolved by Vite/TypeScript).  Node's native
 * TypeScript stripping understands `.ts` files but does not rewrite those
 * specifiers, so this hook tries the usual source extensions before failing.
 */
export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context)
  } catch (error) {
    if (error?.code !== "ERR_MODULE_NOT_FOUND" || !context.parentURL) {
      throw error
    }
    if (!specifier.startsWith(".") && !specifier.startsWith("file:")) {
      throw error
    }

    const base = new URL(specifier, context.parentURL)
    const alreadyHasExtension = /\.[cm]?[jt]sx?$/.test(base.pathname)
    if (alreadyHasExtension) {
      throw error
    }

    const candidatePaths = [
      `${base.pathname}.ts`,
      `${base.pathname}.tsx`,
      `${base.pathname}.mjs`,
      `${base.pathname}.js`,
      `${base.pathname}/index.ts`,
      `${base.pathname}/index.tsx`,
      `${base.pathname}/index.mjs`,
      `${base.pathname}/index.js`,
    ]

    for (const candidatePath of candidatePaths) {
      const candidateURL = new URL(candidatePath, base)
      try {
        return await nextResolve(candidateURL.href, context)
      } catch {
        // Try the next extension/layout.
      }
    }

    throw error
  }
}
