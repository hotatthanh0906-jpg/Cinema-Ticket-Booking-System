export default function AuthShell({ title, description, children }) {
  return (
    <section className="mx-auto w-full max-w-lg rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-8">
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
      {description && <p className="mt-3 text-sm leading-6 text-muted-foreground">{description}</p>}
      <div className="mt-7 grid gap-6">{children}</div>
    </section>
  );
}
