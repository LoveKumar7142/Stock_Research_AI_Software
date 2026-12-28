import { useId, type ReactNode } from "react";
import { CircleAlert, ScanLine } from "lucide-react";

export function Chart({
  values,
  color = "#2355ed",
  area = false,
  label = "Price trend",
}: {
  values: number[];
  color?: string;
  area?: boolean;
  label?: string;
}) {
  const id = useId().replace(/:/g, "");
  if (!values.length) return <span>—</span>;
  const min = Math.min(...values),
    max = Math.max(...values),
    width = 260,
    height = 68;
  const points = values.map((v, i) => [
    (i / (values.length - 1 || 1)) * width,
    58 - (max === min ? 0.5 : (v - min) / (max - min)) * 48,
  ]);
  const line = points
    .map(([x, y]) => x.toFixed(2) + "," + y.toFixed(2))
    .join(" ");
  return (
    <svg
      className={area ? "areaChart" : "sparkline"}
      viewBox={"-1 0 262 " + height}
      role="img"
      aria-label={label}
      preserveAspectRatio="none"
    >
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor={color} stopOpacity=".23" />
          <stop offset="1" stopColor={color} stopOpacity=".01" />
        </linearGradient>
      </defs>
      {area && (
        <>
          <path
            d="M0 18H260 M0 43H260 M0 66H260"
            stroke="#e1e7f0"
            strokeDasharray="3 5"
            fill="none"
          />
          <polygon
            points={"0,68 " + line + " 260,68"}
            fill={"url(#" + id + ")"}
          />
        </>
      )}
      <polyline
        points={line}
        fill="none"
        stroke={color}
        strokeWidth={area ? 2.1 : 1.65}
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="empty">
      <ScanLine size={25} />
      <p>{children}</p>
    </div>
  );
}

export function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="notice">
      <CircleAlert size={17} />
      <span>{children}</span>
    </div>
  );
}

export function PageHeading({
  eyebrow,
  title,
  children,
  actions,
}: {
  eyebrow?: ReactNode;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="marketHeading">
      <div>
        {eyebrow && <div className="miniLabel">{eyebrow}</div>}
        <h1>{title}</h1>
        {children && <p>{children}</p>}
      </div>
      {actions}
    </header>
  );
}
