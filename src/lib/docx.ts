// oxTARA — minimal DOCX writer (zero dependencies, see zip.ts for the container).
//
// Produces a WordprocessingML document with the parts every consumer opens (Word,
// LibreOffice, Pages, Google Docs): document.xml over a small block model, styles.xml with
// Title/Heading1–5/Note styles so Word's navigation pane works, core/app properties naming
// oxTARA, and optional inline images (PNG with optional Microsoft Office SVG vector overlay
// via `asvg:svgBlip`) when image blocks are supplied.
import { xmlEscape } from "./xml";
import { zipSync } from "./zip";

export interface DocxRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
}

export type DocxBlock =
  | { kind: "title"; text: string }
  | { kind: "heading"; level: 1 | 2 | 3 | 4 | 5; text: string }
  | { kind: "paragraph"; runs: DocxRun[] }
  | { kind: "table"; headers: string[]; rows: (string | number | null)[][] }
  | { kind: "bullets"; items: DocxRun[][] }
  | { kind: "note"; text: string }
  | { kind: "callout"; text: string }
  | { kind: "image"; png: Uint8Array; svg?: string; widthPx: number; heightPx: number; alt: string; caption?: string }
  | { kind: "divider" }
  | { kind: "pageBreak" };

export interface DocxMeta {
  title: string;
  creator?: string;
  /** W3CDTF timestamp for the core properties; omitted from the file when absent. */
  createdAt?: string;
}

interface MediaAsset {
  rId: string;
  target: string;
  partName: string;
  data: Uint8Array;
}

const IMAGE_REL_TYPE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image";
const SVG_BLIP_URI = "{96DAC541-7B7A-43D3-8B79-37D633B846F1}";
// Printable A4 body width with 1134 twip margins on both sides: (11906 - 2268) twips ≈ 6.69 in;
// cap embedded figures at 6.2 in = 5,669,280 EMU (~595 px at 96 dpi) and max 4.8 in height.
const MAX_IMAGE_EMU_W = 5_669_280;
const MAX_IMAGE_EMU_H = 4_389_120;
const EMU_PER_PX = 9525;

function contentTypes(hasPng: boolean, hasSvg: boolean): string {
  const mediaDefaults =
    (hasPng ? '<Default Extension="png" ContentType="image/png"/>' : "") +
    (hasSvg ? '<Default Extension="svg" ContentType="image/svg+xml"/>' : "");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${mediaDefaults}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`;
}

const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`;

function documentRels(media: MediaAsset[]): string {
  const extras = media
    .map((asset) => `<Relationship Id="${asset.rId}" Type="${IMAGE_REL_TYPE}" Target="${asset.target}"/>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${extras}</Relationships>`;
}

const APP = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>oxTARA</Application></Properties>`;

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:color w:val="1F2937"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="240"/></w:pPr><w:rPr><w:b/><w:sz w:val="40"/><w:szCs w:val="40"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="0"/><w:spacing w:before="320" w:after="160"/></w:pPr><w:rPr><w:b/><w:sz w:val="30"/><w:szCs w:val="30"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="1"/><w:spacing w:before="280" w:after="140"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/><w:szCs w:val="26"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="2"/><w:spacing w:before="240" w:after="120"/></w:pPr><w:rPr><w:b/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading4"><w:name w:val="heading 4"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="3"/><w:spacing w:before="200" w:after="100"/></w:pPr><w:rPr><w:b/><w:i/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading5"><w:name w:val="heading 5"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="4"/><w:spacing w:before="160" w:after="80"/></w:pPr><w:rPr><w:sz w:val="21"/><w:szCs w:val="21"/><w:caps/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Note"><w:name w:val="Note"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="160"/></w:pPr><w:rPr><w:i/><w:color w:val="595959"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr></w:style></w:styles>`;

function coreProps(meta: DocxMeta): string {
  const creator = xmlEscape(meta.creator?.trim() || "oxTARA");
  const created = meta.createdAt
    ? `<dcterms:created xsi:type="dcterms:W3CDTF">${xmlEscape(meta.createdAt)}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${xmlEscape(meta.createdAt)}</dcterms:modified>`
    : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xmlEscape(meta.title)}</dc:title><dc:creator>${creator}</dc:creator><cp:lastModifiedBy>${creator}</cp:lastModifiedBy>${created}</cp:coreProperties>`;
}

const run = ({ text, bold, italic }: DocxRun): string =>
  `<w:r>${bold || italic ? `<w:rPr>${bold ? "<w:b/>" : ""}${italic ? "<w:i/>" : ""}</w:rPr>` : ""}<w:t xml:space="preserve">${xmlEscape(text)}</w:t></w:r>`;

const paragraph = (runs: DocxRun[], properties = ""): string =>
  `<w:p>${properties ? `<w:pPr>${properties}</w:pPr>` : ""}${runs.map(run).join("")}</w:p>`;

const styledParagraph = (styleId: string, text: string): string =>
  `<w:p><w:pPr><w:pStyle w:val="${styleId}"/></w:pPr>${run({ text })}</w:p>`;

const TABLE_BORDERS = '<w:tblBorders><w:top w:val="single" w:sz="4" w:color="B9B9B9"/><w:left w:val="single" w:sz="4" w:color="B9B9B9"/><w:bottom w:val="single" w:sz="4" w:color="B9B9B9"/><w:right w:val="single" w:sz="4" w:color="B9B9B9"/><w:insideH w:val="single" w:sz="4" w:color="B9B9B9"/><w:insideV w:val="single" w:sz="4" w:color="B9B9B9"/></w:tblBorders>';

const table = (headers: string[], rows: (string | number | null)[][]): string => {
  const cell = (value: string | number | null, header: boolean) => {
    const shading = header ? '<w:shd w:val="clear" w:fill="E7E6E6"/>' : "";
    const alignment = !header && typeof value === "number" ? '<w:jc w:val="right"/>' : "";
    const content = value === null || value === undefined ? "" : String(value);
    return `<w:tc><w:tcPr>${shading}</w:tcPr>${paragraph([{ text: content, bold: header }], `${alignment}<w:spacing w:after="40" w:line="240" w:lineRule="auto"/>`)}</w:tc>`;
  };
  const headerRow = `<w:tr><w:trPr><w:tblHeader/></w:trPr>${headers.map((header) => cell(header, true)).join("")}</w:tr>`;
  const dataRows = rows.map((row) => `<w:tr>${row.map((value) => cell(value, false)).join("")}</w:tr>`).join("");
  return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/>${TABLE_BORDERS}<w:tblLayout w:type="autofit"/><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${headers.map(() => "<w:gridCol/>").join("")}</w:tblGrid>${headerRow}${dataRows}</w:tbl>${paragraph([])}`;
};

function fitEmu(widthPx: number, heightPx: number): { cx: number; cy: number } {
  const rawW = Math.max(1, widthPx) * EMU_PER_PX;
  const rawH = Math.max(1, heightPx) * EMU_PER_PX;
  const ratio = Math.min(1, MAX_IMAGE_EMU_W / rawW, MAX_IMAGE_EMU_H / rawH);
  return { cx: Math.round(rawW * ratio), cy: Math.round(rawH * ratio) };
}

function imageXml(
  docPrId: number,
  pngRId: string,
  svgRId: string | undefined,
  widthPx: number,
  heightPx: number,
  alt: string,
  caption?: string,
): string {
  const { cx, cy } = fitEmu(widthPx, heightPx);
  const safeAlt = xmlEscape(alt || "Figure");
  const svgExt = svgRId
    ? `<a:extLst><a:ext uri="${SVG_BLIP_URI}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="${svgRId}"/></a:ext></a:extLst>`
    : "";
  const drawing = `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="120" w:after="${caption ? "60" : "160"}"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${docPrId}" name="Figure ${docPrId}" descr="${safeAlt}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${docPrId}" name="Figure ${docPrId}" descr="${safeAlt}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${pngRId}">${svgExt}</a:blip><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  return caption ? `${drawing}${styledParagraph("Note", caption)}` : drawing;
}

/** Builds a .docx archive from the block model. Deterministic when `meta.createdAt` is absent. */
export function buildDocx(meta: DocxMeta, blocks: DocxBlock[]): Uint8Array {
  const encoder = new TextEncoder();
  const part = (xml: string) => encoder.encode(xml);
  const media: MediaAsset[] = [];
  let nextRel = 2; // rId1 is styles.xml
  let nextDocPr = 1;
  let hasPng = false;
  let hasSvg = false;

  const blockXml = (block: DocxBlock): string => {
    switch (block.kind) {
      case "title":
        return styledParagraph("Title", block.text);
      case "heading":
        return styledParagraph(`Heading${block.level}`, block.text);
      case "paragraph":
        return paragraph(block.runs);
      case "table":
        return table(block.headers, block.rows);
      case "bullets":
        return block.items.map((item) => paragraph(item, '<w:ind w:left="284"/>')).join("");
      case "note":
        return styledParagraph("Note", block.text);
      case "callout":
        return paragraph([{ text: block.text }], '<w:shd w:val="clear" w:fill="F3F4F6"/><w:pBdr><w:left w:val="single" w:sz="18" w:space="4" w:color="4B5563"/></w:pBdr><w:spacing w:before="120" w:after="160"/><w:ind w:left="141"/>');
      case "image": {
        const index = nextDocPr++;
        const pngRId = `rId${nextRel++}`;
        hasPng = true;
        media.push({
          rId: pngRId,
          target: `media/image${index}.png`,
          partName: `word/media/image${index}.png`,
          data: block.png,
        });
        let svgRId: string | undefined;
        if (block.svg) {
          svgRId = `rId${nextRel++}`;
          hasSvg = true;
          media.push({
            rId: svgRId,
            target: `media/image${index}.svg`,
            partName: `word/media/image${index}.svg`,
            data: part(block.svg),
          });
        }
        return imageXml(index, pngRId, svgRId, block.widthPx, block.heightPx, block.alt, block.caption);
      }
      case "divider":
        return paragraph([], '<w:pBdr><w:bottom w:val="single" w:sz="4" w:space="1" w:color="B9B9B9"/></w:pBdr><w:spacing w:before="200" w:after="200"/>');
      case "pageBreak":
        return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    }
  };

  const body = blocks.map(blockXml).join("");
  const relNs = media.length ? ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"' : "";
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"${relNs}><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;

  return zipSync([
    { name: "[Content_Types].xml", data: part(contentTypes(hasPng, hasSvg)) },
    { name: "_rels/.rels", data: part(ROOT_RELS) },
    { name: "docProps/core.xml", data: part(coreProps(meta)) },
    { name: "docProps/app.xml", data: part(APP) },
    { name: "word/document.xml", data: part(document) },
    { name: "word/_rels/document.xml.rels", data: part(documentRels(media)) },
    { name: "word/styles.xml", data: part(STYLES) },
    ...media.map((asset) => ({ name: asset.partName, data: asset.data })),
  ]);
}
