import type { CanvasCommandPlan } from "../../lib/tara-canvas-commands";
import type {
  CanvasImpactCategory,
  CanvasImpactConsequence,
  CanvasImpactItem,
} from "../../lib/tara-canvas-impact";
import { IconWarning } from "../icons";
import { Button } from "../ui/button";
import { Modal } from "../ui/modal";

type ConfirmationPlan = Extract<CanvasCommandPlan, { status: "confirmation" }>;

export interface CanvasImpactGroup {
  category: CanvasImpactCategory;
  items: CanvasImpactItem[];
}

export interface CanvasImpactPreviewProps {
  open: boolean;
  plan: ConfirmationPlan;
  onCancel: () => void;
  onConfirm: (impactKey: string) => void;
}

const CATEGORY_LABELS: Record<CanvasImpactCategory, string> = {
  architecture: "Architecture",
  assets: "Assets",
  threats: "Threats",
  attackPaths: "Attack paths",
  treatment: "Treatment",
  evidence: "Evidence",
  savedViews: "Saved views",
  protectedHistory: "Protected history",
};

const CATEGORY_NOUNS: Record<CanvasImpactCategory, string> = {
  architecture: "architecture record",
  assets: "asset link",
  threats: "threat reference",
  attackPaths: "attack path reference",
  treatment: "treatment record",
  evidence: "evidence record",
  savedViews: "saved view reference",
  protectedHistory: "protected history record",
};

const CONSEQUENCE_COPY: Record<CanvasImpactConsequence, string> = {
  remove: "will be removed",
  unlink: "will be unlinked",
  "prune-presentation": "will be pruned from presentation state",
  "retain-unresolved": "will be retained and become unresolved",
  "retain-protected": "will be retained as protected history",
};

export function groupCanvasImpactItems(items: CanvasImpactItem[]): CanvasImpactGroup[] {
  const groups: CanvasImpactGroup[] = [];
  const byCategory = new Map<CanvasImpactCategory, CanvasImpactGroup>();
  for (const item of items) {
    let group = byCategory.get(item.category);
    if (!group) {
      group = { category: item.category, items: [] };
      byCategory.set(item.category, group);
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}

export function confirmCanvasImpact(
  plan: ConfirmationPlan,
  onConfirm: (impactKey: string) => void,
): void {
  onConfirm(plan.impactKey);
}

function consequenceSummary(category: CanvasImpactCategory, consequence: CanvasImpactConsequence, count: number): string {
  const noun = CATEGORY_NOUNS[category];
  return `${count} ${noun}${count === 1 ? "" : "s"} ${CONSEQUENCE_COPY[consequence]}`;
}

function ImpactSection({ group }: { group: CanvasImpactGroup }) {
  const counts = new Map<CanvasImpactConsequence, number>();
  for (const item of group.items) counts.set(item.consequence, (counts.get(item.consequence) ?? 0) + 1);
  return (
    <section className="tara-canvas-impact-section">
      <h3>{CATEGORY_LABELS[group.category]}</h3>
      <div className="tara-canvas-impact-counts">
        {[...counts].map(([consequence, count]) => (
          <p className={`is-${consequence}`} key={consequence}>
            {consequenceSummary(group.category, consequence, count)}
          </p>
        ))}
      </div>
      <ul>
        {group.items.map((item, index) => (
          <li key={`${item.consequence}:${item.ref.kind}:${item.ref.id}:${index}`}>
            <strong>{item.label}</strong>
            <span>{item.detail}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function CanvasImpactPreview({ open, plan, onCancel, onConfirm }: CanvasImpactPreviewProps) {
  const groups = groupCanvasImpactItems(plan.impact.items);
  const affectedCount = plan.impact.items.length;
  const status = affectedCount === 0
    ? "No downstream consequences were found"
    : `${affectedCount} consequence${affectedCount === 1 ? "" : "s"} require review`;
  return (
    <Modal
      open={open}
      title="Removal impact"
      onClose={onCancel}
      width={620}
      footer={(
        <>
          <Button variant="ghost" onClick={onCancel}>Cancel</Button>
          <Button variant="danger" onClick={() => confirmCanvasImpact(plan, onConfirm)}>
            Confirm removal ({affectedCount} affected)
          </Button>
        </>
      )}
    >
      <div className="tara-canvas-impact-intro">
        <IconWarning size={18} aria-hidden="true" />
        <p>Review every compatible removal and retained reference before continuing.</p>
      </div>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{status}</div>
      {groups.length > 0 ? groups.map((group) => <ImpactSection key={group.category} group={group} />) : (
        <p className="tara-canvas-impact-empty">{status}.</p>
      )}
    </Modal>
  );
}
