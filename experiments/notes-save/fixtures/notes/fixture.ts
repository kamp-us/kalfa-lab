// Narrow test fixture: JSON leaves, one notebook, sequential commands, no transport.
import { Context, Effect, Schema } from "effect";
type Cells = Record<string, unknown>;
export class Read extends Context.Service<Read, Readonly<Cells>>()("Read") {}
export class Write extends Context.Service<Write, Cells>()("Write") {}
export class Announce extends Context.Service<Announce, (name: string, value: unknown) => void>()(
  "Announce",
) {}
export class Markdown extends Context.Service<
  Markdown,
  (source: string) => Effect.Effect<readonly string[]>
>()("Markdown") {}
export const ReadMarkdown = ({ source }: { source: string }) =>
  Effect.flatMap(Markdown, (read) => read(source));
export class Setup extends Context.Service<Setup, { path: string[]; claimed: Set<string> }>()(
  "Setup",
) {}
// One private service key. Each registration contributes its own error and
// requirements. Only the setup runner supplies the service.
declare const initializer: unique symbol;
export interface Registration<E, R> {
  readonly [initializer]: Effect.Effect<void, E, R>;
}
type AnyRegistration = Registration<unknown, unknown>;
type Job<T> = Extract<T, AnyRegistration>[typeof initializer];
const registry = <T extends AnyRegistration>() =>
  Context.Service<T, (job: Job<T>) => void>("test/Initializers");
export const Program = {
  addInitializer: <E, R>(
    body: Effect.Effect<void, E, R> &
      ([Extract<R, Setup | Announce | AnyRegistration>] extends [never] ? unknown : never),
  ) => Effect.map(registry<Registration<E, R>>(), (register) => register(body)),
};
type Build<A, R = Setup> = Effect.Effect<A, never, R>;
export const prepare = <A, T extends Setup | AnyRegistration>(build: Build<A, T>) =>
  Effect.gen(function* () {
    const jobs: Job<T>[] = [];
    const handlers = yield* build.pipe(
      Effect.provideService(Setup, { path: [], claimed: new Set<string>() }),
      Effect.provideService(registry<Extract<T, AnyRegistration>>(), (job) => {
        jobs.push(job);
      }),
    );
    const create = Effect.all(jobs, { discard: true, concurrency: 1 });
    return { handlers, create };
  });
export const State = {
  make: <S extends Schema.Top>(schema: S, initial: S["Type"]) =>
    Effect.gen(function* () {
      const { path, claimed } = yield* Setup;
      const key = JSON.stringify(path);
      if (!path.length || claimed.has(key)) throw Error("Invalid path: " + key);
      claimed.add(key);
      const checked = (value: unknown): S["Type"] => {
        if (!Schema.is(schema)(value)) throw Error("Invalid state at " + key);
        return value;
      };
      const take = (data: Readonly<Cells>) =>
        checked(Object.hasOwn(data, key) ? data[key] : initial);
      const modify = <A>(change: (old: S["Type"]) => readonly [A, S["Type"]]) =>
        Effect.map(Write, (data) => {
          const [result, next] = change(take(data));
          data[key] = checked(next);
          return result;
        });
      return {
        get: Effect.map(Read, take),
        modify,
        update: (f: (old: S["Type"]) => S["Type"]) => modify((old) => [undefined, f(old)]),
      };
    }),
  struct: <T extends Record<string, Build<unknown, Setup | AnyRegistration>>>(shape: T) => {
    const fields = Object.fromEntries(
      Object.entries(shape).map(([name, make]) => [
        name,
        Effect.updateService(make, Setup, (s) => ({ ...s, path: [...s.path, name] })),
      ]),
    ) as { [K in keyof T]: Build<Effect.Success<T[K]>, Setup | Effect.Services<T[K]>> };
    return Effect.all(fields, { concurrency: 1 });
  },
};
export const Sequence = {
  make: (first: number) =>
    Effect.gen(function* () {
      const n = yield* State.make(Schema.Int, first);
      return { next: n.modify((id) => [id, id + 1]) };
    }),
};
type Op = { input: Schema.Top; success: Schema.Top; error: Schema.Top };
type MapOfSchemas = Record<string, Schema.Top>;
type Shape = {
  args: MapOfSchemas;
  operations: Record<string, Op>;
  events: MapOfSchemas;
  outputs: MapOfSchemas;
};
type Values<T extends MapOfSchemas> = { [K in keyof T]: T[K]["Type"] };
export type Env<D extends Shape> = {
  args: Values<D["args"]>;
  emit: <K extends keyof D["events"] & string>(
    name: K,
    value: D["events"][K]["Type"],
  ) => Effect.Effect<void, never, Announce>;
};
export type Surface = Pick<Shape, "operations" | "outputs">;
type Methods<D extends Surface, out OpR, out OutR, out CallFailure = never> = {
  operations: {
    [K in keyof D["operations"]]: (
      input: D["operations"][K]["input"]["Type"],
    ) => Effect.Effect<
      D["operations"][K]["success"]["Type"],
      D["operations"][K]["error"]["Type"] | CallFailure,
      OpR
    >;
  };
  outputs: { [K in keyof D["outputs"]]: Effect.Effect<D["outputs"][K]["Type"], never, OutR> };
};
export type Handlers<D extends Surface> = Methods<D, Read | Write | Announce, Read>;
export interface Client<D extends Surface, out CallFailure> extends Methods<
  D,
  never,
  never,
  CallFailure
> {}
export const model = <D extends Shape>(declaration: D) =>
  Object.assign(declaration, {
    implement: <H extends Handlers<D>, R extends Setup | AnyRegistration>(
      setup: (env: Env<D>) => Build<H, R>,
    ) => setup,
  });
export const emit = (name: string, value: unknown) =>
  Effect.map(Announce, (publish) => publish(name, value));
