import type * as ESTree from "estree";
import type { Comment, Token } from "../ast/index.js";
import type { Context } from "./index.js";
/** Fix locations */
export declare function fixLocations(node: ESTree.Node, tokens: Token[], comments: Comment[], offset: number, visitorKeys: {
    [type: string]: string[];
} | undefined, ctx: Context): void;
/** Recompute the locations of the given AST from its ranges. */
export declare function fixLocationsFromRanges(node: ESTree.Node, tokens: Token[], comments: Comment[], visitorKeys: {
    [type: string]: string[];
} | undefined, ctx: Context): void;
/**
 * Fix the location of an error thrown while parsing the given virtual code,
 * when the line breaks in the virtual code differ from the original code.
 */
export declare function fixErrorLocation(error: unknown, virtualCode: string, ctx: Context): void;
