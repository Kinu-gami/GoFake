import { useTitle } from '../hooks/useTitle.js';

export function Page({ title, updated, children }) {
  useTitle(title);
  return (
    <article className="mx-auto max-w-3xl">
      <h1 className="text-5xl leading-tight sm:text-6xl">{title}</h1>
      {updated && <p className="mt-2 text-muted">Last updated {updated}</p>}
      <div className="card mt-8 px-5 py-4 sm:px-10 sm:py-8"><div className="prose-page">{children}</div></div>
    </article>
  );
}
