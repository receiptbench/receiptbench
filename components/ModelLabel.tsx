import { modelParts } from "@/lib/format";

/** Renders the full `org/model` repo id with subtle namespace hierarchy. */
export function ModelLabel({ repo, stacked = false }: { repo: string; stacked?: boolean }) {
  const { org, name } = modelParts({ model_repo: repo });
  if (!org) return <>{name}</>;
  if (stacked) {
    return (
      <>
        <span className="block font-mono text-xs font-medium leading-tight text-muted">{org}/</span>
        <span>{name}</span>
      </>
    );
  }
  return (
    <>
      <span className="font-normal text-muted">{org}/</span>
      <wbr />
      {name}
    </>
  );
}
