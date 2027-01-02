/** read → Reading.nodes (AST.Node[]). hint asks the same grammar about a cursor. */
export * as AST from "./AST.ts";
export { Reading, type Entry, type Fault, type Hint } from "./Reading.ts";
export type { Range, SourceHandle, Token } from "./Source.ts";
export type { Node as Line } from "./AST.ts";
export { hint, read } from "./internal/read.ts";
export { parseRoute, twoCallRoute } from "./internal/route.ts";
export { readSelection } from "./internal/expressions.ts";
