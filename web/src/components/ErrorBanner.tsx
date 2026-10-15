export function ErrorBanner({ title, detail }: { title: string; detail?: string }) {
  return (
    <div className="banner" role="alert">
      <strong className="banner__title">{title}</strong>
      {detail ? <span className="banner__detail">{detail}</span> : null}
    </div>
  );
}
