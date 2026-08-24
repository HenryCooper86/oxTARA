import type { Architecture } from "../lib/types";
import { buildArchitectureDiagram } from "../lib/architecture-diagram";

/**
 * The architecture diagram as inline SVG, for the report sheet.
 *
 * Rendered as React elements rather than a generated markup string: element and
 * zone names are user text, and building SVG by string concatenation would put
 * an escaping bug one careless template literal away from injecting markup into
 * the deliverable. React escapes text children by construction.
 *
 * Colour comes from the `--report-*` print palette, not the app's theme tokens.
 * The report sheet stays a light paper document whatever theme the app is in --
 * it is what gets printed -- so a figure using `--surface-raised` would turn
 * black inside a white page under the dark theme.
 */
export function ArchitectureFigure({ architecture, caption }: {
  architecture: Architecture | undefined;
  caption?: string;
}) {
  const diagram = buildArchitectureDiagram(architecture);
  // Nothing to draw: the caller's prose already says the model is empty, and an
  // empty framed box on a signed-off document reads like a rendering failure.
  if (diagram.nodes.length === 0) return null;

  return (
    <figure className="report-figure">
      <svg
        className="report-figure-svg"
        viewBox={`0 0 ${diagram.width} ${diagram.height}`}
        role="img"
        aria-label={caption ?? "Architecture data-flow diagram"}
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          <marker id="report-flow-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto" markerUnits="strokeWidth">
            <path d="M 0 0 L 7 3.5 L 0 7 z" className="report-figure-arrow" />
          </marker>
        </defs>

        {/* Zones first and shallowest-first, so a nested zone paints over its
            parent instead of disappearing inside it. */}
        {[...diagram.zones].sort((a, b) => a.depth - b.depth).map((zone) => (
          <g key={zone.id}>
            <rect
              className="report-figure-zone"
              x={zone.x} y={zone.y} width={zone.width} height={zone.height}
              rx={10}
            />
            <text className="report-figure-zone-label" x={zone.x + 10} y={zone.y + 18}>
              {zone.name.toUpperCase()}
            </text>
          </g>
        ))}

        {diagram.edges.map((edge) => (
          <path key={edge.id} className="report-figure-flow" d={edge.path} markerEnd="url(#report-flow-arrow)" />
        ))}

        {diagram.nodes.map((node) => (
          <g key={node.id}>
            <rect
              className="report-figure-node"
              x={node.x} y={node.y} width={node.width} height={node.height}
              rx={8}
            />
            <text className="report-figure-node-name" x={node.x + 12} y={node.y + 30}>
              {node.name.length > 22 ? `${node.name.slice(0, 21)}…` : node.name}
            </text>
            <text className="report-figure-node-kind" x={node.x + 12} y={node.y + 50}>
              {KIND_TEXT[node.kind] ?? node.kind}
            </text>
          </g>
        ))}

        {/* Labels last: a flow name must stay readable where it crosses a line. */}
        {diagram.edges.map((edge) => (
          <text key={edge.id} className="report-figure-flow-label" x={edge.labelX} y={edge.labelY} textAnchor="middle">
            {edge.label.length > 26 ? `${edge.label.slice(0, 25)}…` : edge.label}
          </text>
        ))}
      </svg>
      {caption ? <figcaption className="report-figure-caption">{caption}</figcaption> : null}
    </figure>
  );
}

const KIND_TEXT: Record<string, string> = {
  process: "Process / ECU",
  dataStore: "Data store",
  externalInteractor: "External interactor",
  trustBoundary: "Trust boundary",
};
