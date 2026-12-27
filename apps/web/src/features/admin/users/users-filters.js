import { listUsersQuerySchema } from '@cinema/shared/users';

export function parseUserFilters(searchParams) {
  return Object.fromEntries(
    Object.entries(listUsersQuerySchema.shape).map(([name, schema]) => {
      const parsed = schema.safeParse(searchParams.get(name) ?? undefined);
      return [name, parsed.success ? parsed.data : schema.parse(undefined)];
    }),
  );
}
export function updateUserFilters(searchParams, patch) {
  const next = listUsersQuerySchema.parse({
    ...parseUserFilters(searchParams),
    ...patch,
    page: patch.page ?? 1,
  });
  const params = new URLSearchParams(searchParams);
  const defaults = listUsersQuerySchema.parse({});
  for (const [key, value] of Object.entries(next)) {
    if (value == null || value === '' || value === defaults[key]) params.delete(key);
    else params.set(key, String(value));
  }
  return params;
}
