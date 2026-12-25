export function Legend({ failures }: { failures?: string }) {
  return (
    <p className="legend">
      <span className="key-email">Email</span>
      <span className="key-push">Push</span>
      {failures && <span className="key-mark">{failures}</span>}
    </p>
  );
}
