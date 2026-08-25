// Table's selection contract. The regression this guards is specific: a
// clickable row used to be a `<tr tabIndex={0}>` with a keydown handler, which
// is operable but announces as a plain row -- no indication it can be pressed,
// and Enter silently doing nothing whenever focus sat on cell content. Nothing
// else in the suite can see that, so it is pinned here.
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Table } from "./table";

interface Row { id: string; name: string; risk: string }

const rows: Row[] = [
  { id: "r1", name: "Spoof the gateway", risk: "high" },
  { id: "r2", name: "Replay chassis frames", risk: "medium" },
];

const columns = [
  { key: "name", header: "Threat" },
  { key: "risk", header: "Risk" },
];

describe("a static table", () => {
  const markup = renderToStaticMarkup(<Table<Row> columns={columns} rows={rows} />);

  it("renders no interactive controls at all", () => {
    expect(markup).not.toContain("<button");
  });

  it("leaves rows out of the tab order", () => {
    expect(markup).not.toContain("tabindex");
  });

  it("still renders every cell's content", () => {
    expect(markup).toContain("Spoof the gateway");
    expect(markup).toContain("medium");
  });
});

describe("a selectable table", () => {
  const markup = renderToStaticMarkup(
    <Table<Row>
      columns={columns}
      rows={rows}
      selectedId="r2"
      onSelectRow={() => {}}
      rowActionLabel={(row) => `Open ${row.name}`}
    />,
  );

  // The heart of it: the row must not be the focusable thing.
  it("puts no tabindex on any row", () => {
    expect(markup).not.toContain("tabindex");
  });

  it("gives each row exactly one action button", () => {
    expect(markup.match(/<button/g) ?? []).toHaveLength(rows.length);
  });

  it("names each button from rowActionLabel rather than leaving it to cell text", () => {
    expect(markup).toContain('aria-label="Open Spoof the gateway"');
    expect(markup).toContain('aria-label="Open Replay chassis frames"');
  });

  it("keeps the first cell's own content inside the button", () => {
    expect(markup).toContain(">Spoof the gateway</button>");
  });

  // A button in every cell would put three tab stops on one row and make the
  // risk pill sound activatable.
  it("leaves later columns as plain cells", () => {
    expect(markup).toContain("<td>high</td>");
  });

  it("marks only the selected row as current", () => {
    expect(markup.match(/aria-current="true"/g) ?? []).toHaveLength(1);
    // r2 is selected, and its label is the one adjacent to the marker.
    const currentIndex = markup.indexOf('aria-current="true"');
    expect(markup.slice(0, currentIndex)).toContain("Open Replay chassis frames");
  });

  it("marks nothing as current when no row is selected", () => {
    const unselected = renderToStaticMarkup(
      <Table<Row> columns={columns} rows={rows} onSelectRow={() => {}} rowActionLabel={(row) => row.name} />,
    );
    expect(unselected).not.toContain("aria-current");
  });
});

describe("an empty table", () => {
  it("shows its empty label", () => {
    const markup = renderToStaticMarkup(
      <Table<Row> columns={columns} rows={[]} emptyLabel="No threats identified yet." />,
    );
    expect(markup).toContain("No threats identified yet.");
    // Case-insensitive: React 19 emits the prop as written (`colSpan`) rather
    // than lowercasing it. HTML attribute names are case-insensitive, so it
    // parses identically -- the assertion should not care, but it is worth
    // knowing the markup says colSpan.
    expect(markup).toMatch(/colspan="2"/i);
  });

  it("renders no action button with no rows", () => {
    const markup = renderToStaticMarkup(
      <Table<Row> columns={columns} rows={[]} onSelectRow={() => {}} rowActionLabel={() => "x"} emptyLabel="Empty" />,
    );
    expect(markup).not.toContain("<button");
  });
});
