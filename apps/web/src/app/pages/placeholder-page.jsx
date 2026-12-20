import { useMatches } from 'react-router';

export function Component() {
  const route = useMatches().at(-1);
  const title = route?.handle?.title ?? 'Cinema';

  return (
    <section aria-labelledby="page-title" className="space-y-3">
      <h1 id="page-title" className="text-3xl font-bold tracking-tight">
        {title}
      </h1>
      <p className="text-muted-foreground">
        Nội dung đang được cập nhật. Vui lòng quay lại sau.
      </p>
    </section>
  );
}