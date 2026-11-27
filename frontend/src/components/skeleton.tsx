export function Skeleton({ label = 'Loading workspace' }: { label?: string }) {
  return (
    <div className="skeleton-group" role="status" aria-label={label} aria-busy="true">
      <span className="skeleton skeleton-title" />
      <span className="skeleton skeleton-line" />
      <span className="skeleton skeleton-card" />
      <span className="skeleton skeleton-card" />
    </div>
  );
}
