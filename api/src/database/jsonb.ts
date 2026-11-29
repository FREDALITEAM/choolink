/**
 * TypeORM's insert/update typing (QueryDeepPartialEntity) cannot express a free-form jsonb value, so it rejects
 * a plain object for a jsonb column. This wrapper keeps those few call sites compiling; the value is stored unchanged.
 */
export const jsonb = (value: Record<string, unknown> | null | undefined): never => (value ?? null) as never;