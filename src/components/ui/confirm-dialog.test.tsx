// ConfirmDialog / ConfirmHost and the lib/confirm.ts queue behind them.
// Static rendering covers the markup contract (role, labelling, buttons); the
// focus and Escape mechanics are Modal's own (see modal.test.tsx) and are
// exercised end to end by `npm run test:keyboard:journey`.
import { afterEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ConfirmDialog } from "./confirm-dialog";
import confirmDialogSource from "./confirm-dialog.tsx?raw";
import { confirmAction, currentConfirmRequest, registerConfirmHost, settleConfirm } from "../../lib/confirm";

const request = { id: 1, title: "Delete control?", message: "Delete CT-001 Firewall? It will be unlinked.\n\nSecond paragraph.", confirmLabel: "Delete control" };

describe("ConfirmDialog markup", () => {
  it("is a labelled modal dialog whose body is the message and whose confirm button names the action", () => {
    const markup = renderToStaticMarkup(<ConfirmDialog request={request} onSettle={() => {}} />);
    expect(markup).toContain('role="dialog"');
    expect(markup).toContain('aria-modal="true"');
    expect(markup).toMatch(/aria-labelledby="([^"]+)"/);
    expect(markup).toMatch(/aria-describedby="([^"]+)"/);
    expect(markup).toContain(">Delete control?</div>");
    expect(markup).toContain("Delete CT-001 Firewall? It will be unlinked.");
    expect(markup).toMatch(/<button[^>]*class="btn btn-danger[^"]*"[^>]*>Delete control<\/button>/);
    expect(markup).toMatch(/<button[^>]*class="btn btn-ghost[^"]*"[^>]*>Cancel<\/button>/);
  });

  it("describes the dialog with the very element that holds the message", () => {
    const markup = renderToStaticMarkup(<ConfirmDialog request={request} onSettle={() => {}} />);
    const describedBy = /aria-describedby="([^"]+)"/.exec(markup)![1];
    expect(markup).toContain(`<p class="confirm-message" id="${describedBy}">`);
  });

  it("uses the primary style for a non-destructive tone", () => {
    const markup = renderToStaticMarkup(<ConfirmDialog request={{ ...request, tone: "default", confirmLabel: "Continue" }} onSettle={() => {}} />);
    expect(markup).toMatch(/btn-primary[^>]*>Continue</);
    expect(markup).not.toContain("btn-danger");
  });

  it("starts focus on Cancel (the safe choice) and cancels on Escape/backdrop via Modal's onClose", () => {
    expect(confirmDialogSource).toMatch(/<Button variant="ghost" onClick=\{cancel\} autoFocus>/);
    expect(confirmDialogSource).toMatch(/onClose=\{cancel\}/);
    expect(confirmDialogSource).toMatch(/const cancel = \(\) => onSettle\(request\.id, false\)/);
  });
});

describe("confirmAction queue", () => {
  const unmounts: (() => void)[] = [];
  afterEach(() => { while (unmounts.length) unmounts.pop()!(); });

  it("declines immediately when no host is mounted, so a destructive action never proceeds unasked", async () => {
    await expect(confirmAction({ title: "t", message: "m", confirmLabel: "Go" })).resolves.toBe(false);
  });

  it("resolves with the answer given to the request on screen, and shows queued requests one at a time", async () => {
    unmounts.push(registerConfirmHost());
    const first = confirmAction({ title: "One", message: "m1", confirmLabel: "Go" });
    const second = confirmAction({ title: "Two", message: "m2", confirmLabel: "Go" });
    expect(currentConfirmRequest()?.title).toBe("One");
    settleConfirm(currentConfirmRequest()!.id, true);
    await expect(first).resolves.toBe(true);
    expect(currentConfirmRequest()?.title).toBe("Two");
    settleConfirm(currentConfirmRequest()!.id, false);
    await expect(second).resolves.toBe(false);
    expect(currentConfirmRequest()).toBeUndefined();
  });

  it("declines anything still pending when the host unmounts", async () => {
    const unmount = registerConfirmHost();
    const pending = confirmAction({ title: "t", message: "m", confirmLabel: "Go" });
    unmount();
    await expect(pending).resolves.toBe(false);
  });
});
