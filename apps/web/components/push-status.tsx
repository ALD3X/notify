export function PushStatus({ project }: { project: string | null }) {
  return project ? (
    <>Push&nbsp;: projet {project}</>
  ) : (
    <span className="badge">Push non configuré</span>
  );
}
