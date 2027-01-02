import { Node as Line, type Normalized } from "../AST.ts";

export const normalize = (lines: ReadonlyArray<Line>): ReadonlyArray<Normalized> =>
  lines.flatMap((line) =>
    Line.matchOrElse(
      line,
      {
        imports: ({ room, names, range }) =>
          names.map((name): Normalized => ({
            _tag: "import",
            room,
            name,
            group: range,
            range: name.range,
          })),
      },
      (node): ReadonlyArray<Normalized> => [node],
    ),
  );
