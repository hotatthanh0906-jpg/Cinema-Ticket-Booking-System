// Pure rule shared by reads, list filtering (mirrored in SQL) and the catch-up job.
export function effectiveStatus(show, now = new Date()) {
  const { status } = show;
  if (status !== 'on_sale' && status !== 'started') return status;

  const current = now.getTime();
  const startsAt = new Date(show.startsAt).getTime();
  const endsAt = new Date(show.endsAt).getTime();
  // Invalid dates must not silently move a show forward in its lifecycle.
  if (!Number.isFinite(current) || !Number.isFinite(endsAt)) return status;

  if (endsAt <= current) return 'completed';
  if (status === 'on_sale' && Number.isFinite(startsAt) && startsAt <= current) return 'started';
  return status;
}
