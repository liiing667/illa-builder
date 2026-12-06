import type * as Compiler from "./svelte-ast-types-for-v5.js";
import type * as SvAST from "./svelte-ast-types.js";
import type { NormalizedParserOptions } from "./parser-options.js";
import type { SvelteConfig } from "../svelte-config/index.js";
import type { ESLintProgram } from "./index.js";
import type { Scope } from "eslint";
type ScopeManager = Scope.ScopeManager;
/** The context for parsing. */
export type SvelteParseContext = {
    /**
     * Determines if the file is in Runes mode.
     *
     * - Svelte 3/4 does not support Runes mode.
     * - Checks if `runes` configuration exists in:
     *   - `parserOptions`
     *   - `<svelte:options>` in the Svelte file.
     *   - `svelte.config.js`
     * - Returns `true` if the `runes` symbol is present in the Svelte file.
     * - Returns `true` if the Svelte file has a top-level `await` (Svelte 5.36+).
     */
    runes?: boolean;
    /** The version of "svelte/compiler". */
    compilerVersion: string;
    /** The result of static analysis of `svelte.config.js`. */
    svelteConfig: SvelteConfig | null;
};
export declare function resolveSvelteParseContextForSvelte(svelteConfig: SvelteConfig | null, parserOptions: NormalizedParserOptions, svelteAst: Compiler.Root | SvAST.AstLegacy): SvelteParseContext;
export declare function resolveSvelteParseContextForSvelteScript(svelteConfig: SvelteConfig | null): SvelteParseContext;
/**
 * Checks whether the component references a rune that is not declared anywhere.
 * Svelte turns on runes mode for such a reference.
 * Call this before the rune names are added to the global scope.
 */
export declare function hasRuneReference(scopeManager: ScopeManager): boolean;
/**
 * Checks whether the component has an `await` that is not inside a function,
 * in the instance script or in the template.
 * Since Svelte 5.36, the compiler turns on runes mode for such an `await`.
 * An `await` in the module script does not count.
 */
export declare function hasTopLevelAwait(ast: ESLintProgram): boolean;
export {};
