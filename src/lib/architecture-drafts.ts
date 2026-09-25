// oxTARA — asset drafts staged from the architecture diagram. One proposal per unlinked,
// non-boundary element: a starter element mapped by `assetTemplate` drafts from that exact
// pack template (the diagram's own provenance names it — the vendor-placement rule holds),
// everything else drafts through the built-in catalog matcher, honestly labelled "Generic
// ECU draft" when nothing matches. Nothing is inserted without the analyst's explicit
// confirmation; drafts carry the same staged semantics as the Threat library.
import { draftAsset, draftAssetFromTemplate, templateFor } from "./catalog";
import type { AssetTemplate } from "./catalog";
import { PLATFORM_PACKS } from "./platform-catalog";
import type { Architecture, Asset } from "./types";

const GENERIC_LABEL = "Generic ECU / Electronic Control Unit";

export interface DiagramDraft {
  elementId: string;
  elementName: string;
  sourceLabel: string;
  asset: Asset;
}

export function draftAssetsFromArchitecture(architecture: Architecture): DiagramDraft[] {
  const starter = architecture.template
    ? PLATFORM_PACKS.flatMap((pack) => pack.architectures).find((candidate) => candidate.id === architecture.template?.id)
    : undefined;
  const assetTemplateByElementName = new Map(
    (starter?.elements ?? []).filter((element) => element.assetTemplate).map((element) => [element.name, element.assetTemplate!]),
  );
  const packTemplates = PLATFORM_PACKS.flatMap((pack) => pack.templates);

  const templateNamed = (name: string): AssetTemplate | undefined =>
    packTemplates.find((template) => template.name === name);

  return architecture.elements
    .filter((element) => element.kind !== "trustBoundary" && !element.assetId)
    .map((element) => {
      const platformTemplate = templateNamed(assetTemplateByElementName.get(element.name) ?? "");
      if (platformTemplate) {
        return {
          elementId: element.id,
          elementName: element.name,
          sourceLabel: `Platform pack · ${platformTemplate.name}`,
          asset: draftAssetFromTemplate(platformTemplate),
        };
      }
      const builtIn = templateFor(element.name, element.description);
      const generic = !builtIn || builtIn.name === GENERIC_LABEL;
      return {
        elementId: element.id,
        elementName: element.name,
        sourceLabel: generic ? "Generic ECU draft (no catalog match)" : `Built-in catalog · ${builtIn.name}`,
        asset: draftAsset(element.name, element.description),
      };
    });
}
