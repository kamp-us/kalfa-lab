// Shared by the two public modules and by a second installation in the same process.
// The package does not export this path.
export const TypeId: unique symbol = Symbol.for("@kalfa/diagnostics/Declared");
