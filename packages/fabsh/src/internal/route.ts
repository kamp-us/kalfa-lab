import { Cursor, isName, Refused } from "./cursor.ts";
import { scan } from "./scan.ts";

type Endpoint = readonly [string, string];

function event(cursor: Cursor): Endpoint {
  const { kind, text } = cursor.peek();
  const hash = text.indexOf("#");
  const alias = text.slice(1, hash);
  const name = text.slice(hash + 1);
  if (kind !== "word" || !text.startsWith("@") || hash < 2 || !isName(alias) || !isName(name)) {
    cursor.reject("event", "Give the event as @alias#event.");
  }
  cursor.take();
  return [alias, name];
}

function call(cursor: Cursor): Endpoint {
  cursor.want("->");
  const alias = cursor.name("@", { expected: "actor" });
  const colon = cursor.want(":");
  if (colon.range.start !== alias.range.end || cursor.peek().range.start !== colon.range.end) {
    cursor.reject("gap", "Write @alias:operation without spaces.");
  }
  const name = cursor.name("", { expected: "operation" });
  return [alias.text, name.text];
}

function route(cursor: Cursor) {
  function breaks() {
    while (cursor.peek().kind === "break") cursor.take();
  }

  breaks();
  cursor.want("on");
  const when = event(cursor);
  const outer = cursor.want("(");
  breaks();
  const first = call(cursor);
  breaks();
  const then = call(cursor);
  breaks();
  if (!cursor.eat("on")) {
    cursor.reject("expected", "This route needs an error handler after the second call.", {
      expected: "on",
    });
  }
  const tag = cursor.name("", { expected: "error tag" });
  const inner = cursor.eat("(");
  if (inner) breaks();
  const handler = call(cursor);
  breaks();
  if (inner) {
    cursor.want(")", [inner.range]);
    breaks();
  }
  cursor.want(")", [outer.range]);
  breaks();
  if (cursor.peek().kind !== "end") cursor.reject("trailing-text", "Submit just one route.");
  return { when, call: first, then, onError: [tag.text, ...handler] as const };
}

/** Parse one complete two-call route, leaving declaration binding to the host. */
export function parseRoute(source: string) {
  const { tokens, faults } = scan(source);
  try {
    if (faults[0]) throw new Refused(faults[0]);
    return route(new Cursor(tokens, source.length));
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    const { explanation, expected, range } = error.fault;
    const detail = expected ? ` Expected ${expected}.` : "";
    throw new Error(`At offset ${range.start}: ${explanation}${detail}`, { cause: error.fault });
  }
}
