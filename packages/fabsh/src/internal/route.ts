import type { Fault } from "../Reading.ts";
import type { Endpoint, Handler } from "../AST.ts";
import { read } from "./read.ts";

function reject(fault: Fault): never {
  const { explanation, expected, range } = fault;
  const detail = expected ? ` Expected ${expected}.` : "";
  throw new Error(`At offset ${range.start}: ${explanation}${detail}`, { cause: fault });
}

/** Project one grouped two-call handler without dropping any behavior. */
export function parseRoute(source: string) {
  const { nodes, faults } = read(source, "script");
  if (faults[0]) reject(faults[0]);
  const [node, extra] = nodes;
  if (node?._tag !== "handler" || extra) {
    reject({
      code: "expected",
      explanation: "Submit just one event handler.",
      range: extra?.range ?? node?.range ?? { start: source.length, end: source.length },
      related: [],
    });
  }
  return twoCallRoute(node);
}

export function twoCallRoute(node: Handler): {
  when: Endpoint;
  call: Endpoint;
  then: Endpoint;
  onError: readonly [string, string, string];
} {
  const { when, first, success, refusal, range } = node;
  if (!refusal) {
    reject({
      code: "expected",
      explanation: "This route needs an error handler after the second call.",
      expected: "on",
      range,
      related: [],
    });
  }
  const [then] = success;
  const { tag, failure } = refusal;
  // Only a grouped handler can have a refusal.
  if (
    success.length !== 1 || !then || !("call" in first) || !("call" in then) ||
    [first, then, failure].some(path => path.maps.length || path.call.binding)
  ) {
    reject({
      code: "unsupported-route",
      explanation: "Use one grouped handler with two plain calls and one plain error handler call.",
      range,
      related: [],
    });
  }
  return { when, call: first.call.target, then: then.call.target, onError: [tag, ...failure.call.target] };
}
