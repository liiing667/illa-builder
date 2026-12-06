import { lt } from "semver";
import { compilerVersion, svelteVersion } from "./svelte-version.js";
import { traverseNodes } from "../traverse.js";
const runeSymbols = [
    "$state",
    "$derived",
    "$effect",
    "$props",
    "$bindable",
    "$inspect",
    "$host",
];
export function resolveSvelteParseContextForSvelte(svelteConfig, parserOptions, svelteAst) {
    return {
        runes: isRunesAsParseContext(svelteConfig, parserOptions, svelteAst),
        compilerVersion,
        svelteConfig,
    };
}
export function resolveSvelteParseContextForSvelteScript(svelteConfig) {
    return {
        // .svelte.js files are always in Runes mode for Svelte 5.
        runes: svelteVersion.gte(5),
        compilerVersion,
        svelteConfig,
    };
}
function isRunesAsParseContext(svelteConfig, parserOptions, svelteAst) {
    // Svelte 3/4 does not support Runes mode.
    if (!svelteVersion.gte(5)) {
        return false;
    }
    // Parser option.
    if (parserOptions.svelteFeatures?.runes != null) {
        return parserOptions.svelteFeatures?.runes;
    }
    // `<svelte:options>` takes precedence over the compiler option, like the Svelte compiler.
    const svelteOptions = svelteAst.options;
    if (svelteOptions?.runes != null) {
        return svelteOptions?.runes;
    }
    // Compiler option.
    if (svelteConfig?.compilerOptions?.runes != null) {
        return typeof svelteConfig.compilerOptions?.runes === "function"
            ? svelteConfig.compilerOptions.runes({
                filename: parserOptions.filePath ?? "",
            })
            : svelteConfig.compilerOptions?.runes;
    }
    return undefined;
}
/**
 * Checks whether the component references a rune that is not declared anywhere.
 * Svelte turns on runes mode for such a reference.
 * Call this before the rune names are added to the global scope.
 */
export function hasRuneReference(scopeManager) {
    const topScope = scopeManager.scopes.find((scope) => scope.type === "module") ??
        scopeManager.globalScope;
    return scopeManager.globalScope.through.some((reference) => runeSymbols.includes(reference.identifier.name) &&
        !isInType(reference.identifier) &&
        !isStoreSubscription(reference.identifier.name, topScope));
}
/**
 * Checks whether the given node is in a TypeScript type, such as `typeof $state` in `let a: typeof $state`.
 * Svelte removes the types before it decides on runes mode.
 */
function isInType(node) {
    for (let target = node; target; target = target.parent) {
        if (isTypeOnlyNode(target)) {
            return true;
        }
    }
    return false;
}
/**
 * Checks whether Svelte treats the given rune name as a store subscription,
 * such as `$state` when the component declares `state`.
 * This follows the synthetic store bindings in `analyze_component` of `svelte/compiler`.
 */
function isStoreSubscription(name, topScope) {
    // Svelte removes the types, so a type does not declare the name.
    const def = topScope.set
        .get(name.slice(1))
        ?.defs.find((def) => !isTypeOnlyNode(def.node) && !isTypeOnlyNode(def.parent));
    if (!def) {
        return false;
    }
    // `import { derived } from 'svelte/store'` does not make `$derived` a store.
    if (name === "$derived" &&
        def.type === "ImportBinding" &&
        def.parent.source.value === "svelte/store") {
        return false;
    }
    // `$state` is still a rune in `let state = $state(0)`.
    return def.type !== "Variable" || !isRuneCall(def.node.init);
}
/**
 * Checks whether the given expression calls a rune, such as `$state(0)`, `$state.raw(0)` and `$inspect(1).with(f)`.
 * This is a simple version of `get_rune` in `svelte/compiler`. It does not check that the rune exists, such as `$state.foo`.
 */
function isRuneCall(node) {
    const expression = skipTypes(node);
    if (expression?.type !== "CallExpression") {
        return false;
    }
    let callee = skipTypes(expression.callee);
    while (callee?.type === "MemberExpression" && !callee.computed) {
        callee = skipTypes(callee.object);
    }
    if (callee?.type === "CallExpression") {
        callee = skipTypes(callee.callee);
    }
    return callee?.type === "Identifier" && runeSymbols.includes(callee.name);
}
/** Skips the TypeScript nodes around the expression, because Svelte removes them. */
function skipTypes(node) {
    let expression = node;
    while (expression && tsNodesWithExpression.has(expression.type)) {
        expression = expression.expression;
    }
    return expression;
}
/**
 * TypeScript nodes that hold a JavaScript expression.
 * Svelte keeps the expression and removes the type.
 */
const tsNodesWithExpression = new Set([
    "TSAsExpression",
    "TSSatisfiesExpression",
    "TSNonNullExpression",
    "TSTypeAssertion",
    "TSInstantiationExpression",
    "TSParameterProperty",
    "TSExportAssignment",
]);
/**
 * Checks whether Svelte removes the given node with the TypeScript types.
 * This is close to `remove_typescript_nodes` in `svelte/compiler`.
 */
function isTypeOnlyNode(node) {
    if (!node) {
        return false;
    }
    if (node.type.startsWith("TS")) {
        return !tsNodesWithExpression.has(node.type);
    }
    return (node.declare === true ||
        node.importKind === "type" ||
        node.exportKind === "type");
}
const functionTypes = new Set([
    "ArrowFunctionExpression",
    "FunctionExpression",
    "FunctionDeclaration",
]);
/**
 * Checks whether the component has an `await` that is not inside a function,
 * in the instance script or in the template.
 * Since Svelte 5.36, the compiler turns on runes mode for such an `await`.
 * An `await` in the module script does not count.
 */
export function hasTopLevelAwait(ast) {
    if (lt(compilerVersion, "5.36.0")) {
        return false;
    }
    let found = false;
    let skipped = null;
    let functionDepth = 0;
    traverseNodes(ast, {
        enterNode(node) {
            if (found || skipped) {
                return;
            }
            if (isModuleScript(node)) {
                skipped = node;
                return;
            }
            if (functionTypes.has(node.type)) {
                functionDepth++;
            }
            else if (node.type === "AwaitExpression" && functionDepth === 0) {
                found = true;
            }
        },
        leaveNode(node) {
            if (skipped) {
                if (skipped === node) {
                    skipped = null;
                }
                return;
            }
            if (functionTypes.has(node.type)) {
                functionDepth--;
            }
        },
    });
    return found;
}
/** Checks whether the given node is `<script module>` or `<script context="module">`. */
function isModuleScript(node) {
    if (node.type !== "SvelteScriptElement") {
        return false;
    }
    return node.startTag.attributes.some((attr) => attr.type === "SvelteAttribute" &&
        (attr.key.name === "module" ||
            (attr.key.name === "context" &&
                attr.value.length === 1 &&
                attr.value[0].type === "SvelteLiteral" &&
                attr.value[0].value === "module")));
}
