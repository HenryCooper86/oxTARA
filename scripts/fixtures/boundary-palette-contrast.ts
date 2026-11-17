type Color = [number, number, number, number];

function color(value: string): Color {
  const match = value.match(/^rgba?\((\d+(?:\.\d+)?), (\d+(?:\.\d+)?), (\d+(?:\.\d+)?)(?:, (\d+(?:\.\d+)?))?\)$/);
  if (!match) throw new Error(`Unsupported palette color: ${value}`);
  return [Number(match[1]), Number(match[2]), Number(match[3]), match[4] === undefined ? 1 : Number(match[4])];
}

function composite(front: Color, back: Color): Color {
  if (back[3] !== 1) throw new Error("Palette backdrop must be opaque");
  return [0, 1, 2].map(index => front[index] * front[3] + back[index] * (1 - front[3])).concat(1) as Color;
}

function contrast(a: Color, b: Color) {
  const luminance = (value: Color) => value.slice(0, 3).map(channel => channel / 255)
    .map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
    .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
  const [first, second] = [luminance(a), luminance(b)];
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

/** A palette regression check, not an axe pass or a claim about every rendered
 * pixel. Grid lines, overlapping zones and clipping remain separate review items. */
export function boundaryPaletteContrast() {
  const labels = Array.from(document.querySelectorAll<HTMLElement>(".architecture-boundary-label"));
  if (!labels.length) throw new Error("Boundary palette fixture has no labels");
  return labels.map(label => {
    const boundary = label.closest<HTMLElement>(".architecture-boundary");
    const canvas = label.closest<HTMLElement>(".architecture-canvas");
    if (!boundary || !canvas) throw new Error("Boundary palette context is missing");
    const [text, region, surface] = [label, boundary, canvas].map(element => getComputedStyle(element));
    for (const style of [text, region, surface]) {
      if (style.opacity !== "1" || style.mixBlendMode !== "normal" || style.filter !== "none" || style.backgroundImage !== "none") {
        throw new Error("Boundary palette check requires plain colors without element opacity, blending, filters or background images");
      }
    }
    const background = composite(color(text.backgroundColor), composite(color(region.backgroundColor), color(surface.backgroundColor)));
    const foreground = composite(color(text.color), background);
    return { label: label.textContent, foreground, background, canvas: surface.backgroundColor, fill: region.backgroundColor, contrastRatio: contrast(foreground, background), requiredRatio: 4.5 };
  });
}

export function verifyBoundaryPaletteMath() {
  if (contrast(color("rgb(0, 0, 0)"), color("rgb(255, 255, 255)")) !== 21 ||
      contrast(color("rgb(255, 255, 255)"), color("rgb(255, 255, 255)")) !== 1 ||
      Math.abs(contrast(color("rgb(119, 119, 119)"), color("rgb(255, 255, 255)")) - 4.478089453577214) > 0.000001 ||
      JSON.stringify(composite(color("rgba(0, 0, 0, 0.5)"), color("rgb(255, 255, 255)"))) !== "[127.5,127.5,127.5,1]") {
    throw new Error("Boundary palette contrast math regression");
  }
}
