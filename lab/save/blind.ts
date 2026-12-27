import type { Notebook } from "../../examples/notes/Notes.ts";

type Route = (id: string) => Notebook;

export const blind = {
  // Save("A", "one"), Save("a", "two"): the second request conflicts.
  foldCase: route => id => route(id.toLowerCase()),

  // Save("007", "same"), Save("7", "same"): the second request replays.
  numericKeys: route => id => route(/^\d+$/.test(id) ? id.replace(/^0+(?=\d)/, "") : id),

  // Save("job+1", "one"), Save("job 1", "two"): the second request conflicts.
  formDecoding: route => id => route(id.replace(/\+/g, " ")),

  equivalent: route => id => route(`save:${id}`),
} satisfies Record<string, (route: Route) => Route>;
