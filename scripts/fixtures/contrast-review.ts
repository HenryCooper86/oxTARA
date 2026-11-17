import axe from "axe-core";

export interface ContrastReview {
  screen: string;
  theme: string;
  target: axe.UnlabelledFrameSelector;
  text: string;
  status: "pass" | "fail" | "unresolved";
  reason: string;
  phase?: "scrolled-target" | "after-dialog-close";
  data?: unknown;
  rect?: { x: number; y: number; width: number; height: number };
}

/** Keep axe's incomplete results intact. Recheck their actual elements after scrolling;
 * modal-obscured background elements are deferred until the dialog has closed. */
export function createContrastReviewer() {
  const reviews: ContrastReview[] = [];
  const deferred: { screen: string; theme: string; node: axe.NodeResult; element: HTMLElement }[] = [];
  const settle = () => new Promise<void>(resolve => setTimeout(resolve, 50));
  async function inspect(screen: string, theme: string, node: axe.NodeResult, element: HTMLElement, phase: ContrastReview["phase"] = "scrolled-target") {
    const base = { screen, theme, phase, target: node.target, text: (element.textContent ?? "").trim().slice(0, 200) };
    if (!element.isConnected) { reviews.push({ ...base, status: "unresolved", reason: "The original element was removed before rechecking" }); return; }
    const positions = Array.from(document.querySelectorAll<HTMLElement>("*")).filter(item => item.scrollHeight > item.clientHeight || item.scrollWidth > item.clientWidth).map(item => ({ item, top: item.scrollTop, left: item.scrollLeft }));
    try {
      element.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
      await settle();
      const rect = element.getBoundingClientRect();
      const geometry = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      const result = await axe.run(element, { runOnly: { type: "rule", values: ["color-contrast"] } });
      const failures = result.violations.flatMap(rule => rule.nodes);
      if (failures.length) { reviews.push({ ...base, rect: geometry, status: "fail", reason: "Contrast violation after scrolling into view", data: failures }); return; }
      const incomplete = result.incomplete.flatMap(rule => rule.nodes);
      if (incomplete.length) {
        // A one-digit count is real text. axe asks for manual classification because
        // its content is short, but supplies measured foreground/background and ratio.
        const checks = incomplete.flatMap(item => item.any);
        const measured = checks.filter(check => check.id === "color-contrast" && check.data?.messageKey === "shortTextContent" &&
          typeof check.data.fgColor === "string" && typeof check.data.bgColor === "string" && Number.isFinite(check.data.contrastRatio) && check.data.contrastRatio > 0);
        if (checks.length > 0 && measured.length === checks.length && element.matches(".nav-alert")) {
          const passed = measured.every(check => check.data.contrastRatio >= 4.5);
          reviews.push({ ...base, rect: geometry, status: passed ? "pass" : "fail", reason: "Visible navigation count requires 4.5:1 small-text contrast", data: measured.map(check => check.data) });
        } else reviews.push({ ...base, rect: geometry, status: "unresolved", reason: "Axe still requires manual review after scrolling", data: incomplete });
      } else {
        const original = result.passes.filter(rule => rule.id === "color-contrast").flatMap(rule => rule.nodes).filter(item =>
          item.target.length === 1 && typeof item.target[0] === "string" && document.querySelector(item.target[0]) === element);
        const checks = original.flatMap(item => item.any);
        const measured = checks.length > 0 && checks.every(check => check.id === "color-contrast" &&
          /^#[a-f0-9]{6}$/i.test(check.data?.fgColor ?? "") && /^#[a-f0-9]{6}$/i.test(check.data?.bgColor ?? "") &&
          Number.isFinite(check.data?.contrastRatio) && check.data.contrastRatio > 0 &&
          typeof check.data.expectedContrastRatio === "string" && /^(3|4\.5|7):1$/.test(check.data.expectedContrastRatio));
        if (measured) {
          const passed = checks.every(check => check.data.contrastRatio >= parseFloat(check.data.expectedContrastRatio));
          reviews.push({ ...base, rect: geometry, status: passed ? "pass" : "fail", reason: "Measured foreground/background contrast for the original target", data: checks.map(check => check.data) });
        } else reviews.push({ ...base, rect: geometry, status: "unresolved", reason: "No measured contrast for the original target; hidden/skipped checks are not passes" });
      }
    } finally {
      for (const { item, top, left } of positions) { item.scrollTop = top; item.scrollLeft = left; }
      await settle();
    }
  }
  return {
    reviews,
    async review(screen: string, theme: string, result: axe.AxeResults) {
      const pending = result.incomplete.filter(rule => rule.id === "color-contrast").flatMap(rule => rule.nodes);
      // Retain measured count evidence even once the badge passes the full scan.
      const counts = result.passes.filter(rule => rule.id === "color-contrast").flatMap(rule => rule.nodes).filter(node =>
        node.target.length === 1 && typeof node.target[0] === "string" && document.querySelector(node.target[0])?.matches(".nav-alert"));
      for (const node of [...pending, ...counts]) {
        const selector = node.target.length === 1 && typeof node.target[0] === "string" ? node.target[0] : undefined;
        const element = selector ? document.querySelector<HTMLElement>(selector) : null;
        if (!element) { reviews.push({ screen, theme, target: node.target, text: "", status: "unresolved", reason: "Cannot resolve the reported element" }); continue; }
        const dialog = document.querySelector('[role="dialog"][aria-modal="true"]');
        if (dialog && !dialog.contains(element)) deferred.push({ screen, theme, node, element });
        else await inspect(screen, theme, node, element);
      }
    },
    async afterDialogClosed() {
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) throw new Error("Close the modal before reviewing obscured background contrast");
      for (const item of deferred.splice(0)) await inspect(item.screen, item.theme, item.node, item.element, "after-dialog-close");
    },
    finish() { if (deferred.length) throw new Error("Unreviewed dialog-obscured contrast targets remain"); return reviews; },
  };
}


/** Regression fixture: a previously reported target can become clipped before recheck. */
export async function verifyContrastGuard() {
  const hidden = document.createElement("span");
  hidden.id = "contrast-hidden-guard";
  hidden.textContent = "Clipped text must not be counted as measured";
  hidden.style.cssText = "position:fixed;top:-1000px;left:0;color:#000;background:#fff";
  document.body.append(hidden);
  try {
    const result = await axe.run(hidden, { runOnly: { type: "rule", values: ["color-contrast"] } });
    const rule = [...result.inapplicable, ...result.passes, ...result.incomplete].find(item => item.id === "color-contrast");
    if (!rule) throw new Error("Contrast rule missing from guard fixture");
    const hiddenPass: axe.Result = { ...rule, nodes: [{ html: hidden.outerHTML, target: ["#contrast-hidden-guard"], any: [{ id: "color-contrast", data: { messageKey: "hidden" }, relatedNodes: [], message: "Hidden", impact: "serious" }], all: [], none: [] }] };
    const reviewer = createContrastReviewer();
    // Simulate pinned axe's documented hidden-pass shape. The eligibility filter may
    // otherwise omit fully hidden text before its color-contrast evaluator runs.
    const originalRun = axe.run;
    try {
      axe.run = (async () => ({ ...result, passes: [hiddenPass], violations: [], incomplete: [] })) as typeof axe.run;
      await reviewer.review("guard-fixture", "test", { ...result, incomplete: [hiddenPass], passes: [] });
    } finally { axe.run = originalRun; }
    const reviews = reviewer.finish();
    if (reviews.length !== 1 || reviews[0].status !== "unresolved") throw new Error("Hidden text was incorrectly counted as measured contrast");
  } finally { hidden.remove(); }
}
