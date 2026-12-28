export type Source = {
  citation: number;
  document_id: string;
  name: string;
  page: number | null;
  chunk: number;
  text: string;
};

export const date = (value: number) =>
  new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
export const Heading = ({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children?: React.ReactNode;
}) => (
  <header className="marketHeading">
    <div>
      <div className="miniLabel">{eyebrow}</div>
      <h1>{title}</h1>
      {children && <p>{children}</p>}
    </div>
  </header>
);
export function Sources({ items }: { items: Source[] }) {
  return (
    <div className="sourceList">
      {items.map((source, i) => (
        <details key={source.document_id + ":" + source.chunk + ":" + i}>
          <summary>
            [{source.citation || i + 1}] {source.name} ·{" "}
            {source.page ? `Page ${source.page} · ` : ""}Chunk {source.chunk}
          </summary>
          <p>{source.text}</p>
        </details>
      ))}
    </div>
  );
}
