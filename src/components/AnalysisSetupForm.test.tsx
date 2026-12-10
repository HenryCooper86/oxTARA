import React, { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ANALYSIS_SETUP_EXAMPLES, type AnalysisSetupDraft } from "../lib/guided-experience";
import * as setupComponents from "./AnalysisSetupForm";
import { AnalysisSetupForm } from "./AnalysisSetupForm";

const draft: AnalysisSetupDraft = {
  name: "Central gateway ECU",
  vehicleType: "Connected passenger vehicle",
  description: "CAN FD, Ethernet and diagnostic interfaces",
};

function findElement(node: ReactNode, predicate: (element: ReactElement) => boolean): ReactElement {
  if (isValidElement(node)) {
    if (predicate(node)) return node;
    const children = Children.toArray((node.props as { children?: ReactNode }).children);
    for (const child of children) {
      try {
        return findElement(child, predicate);
      } catch {
        // Keep walking siblings until the requested control is found.
      }
    }
  }
  throw new Error("requested setup control was not rendered");
}

function props(overrides: Partial<React.ComponentProps<typeof AnalysisSetupForm>> = {}): React.ComponentProps<typeof AnalysisSetupForm> {
  return {
    draft,
    selectedExampleId: "central-gateway-ecu",
    onDraftChange: () => {},
    onSelectExample: () => {},
    onClearExample: () => {},
    onSubmit: () => {},
    ...overrides,
  };
}

describe("AnalysisSetupForm", () => {
  it("distinguishes the analysis name from optional context and keeps examples", () => {
    const markup = renderToStaticMarkup(<AnalysisSetupForm {...props()} />);
    expect(markup).toContain("Analysis name");
    expect(markup).toContain("Name the assessment. You’ll define its system boundaries next.");
    expect(markup).toContain('placeholder="Central gateway TARA"');
    expect(markup).toContain("Vehicle or operating environment (optional)");
    expect(markup).toContain("Describe who uses the vehicle, platform, or service, and where it operates.");
    expect(markup).toContain('placeholder="Connected passenger vehicle used by fleet operators"');
    expect(markup).toContain("Assessment context (optional)");
    expect(markup).toContain("Note important interfaces, external services, or assumptions. Add detail as the assessment develops.");
    expect(markup).toContain('placeholder="Telematics cloud, diagnostic tools, mobile app, CAN and Ethernet networks"');
    expect(markup).toContain("Connected passenger vehicle");
    expect(markup).toContain("Central gateway ECU");
    expect(markup).toContain("EV charging station");
  });

  it("exposes exactly one selected example with native pressed-state semantics", () => {
    const markup = renderToStaticMarkup(<AnalysisSetupForm {...props()} />);
    expect(markup.match(/<button[^>]*class="analysis-setup-example/g) ?? []).toHaveLength(3);
    expect(markup.match(/aria-pressed="true"/g) ?? []).toHaveLength(1);
    expect(markup.match(/aria-pressed="false"/g) ?? []).toHaveLength(2);
  });

  it("sends the chosen complete example draft to its controlled owner", () => {
    const onSelectExample = vi.fn();
    const tree = AnalysisSetupForm(props({ onSelectExample }));
    const choice = findElement(tree, (element) => element.type === "button"
      && (element.props as { children?: ReactNode }).children === "EV charging station");
    (choice.props as { onClick: () => void }).onClick();
    expect(onSelectExample).toHaveBeenCalledOnce();
    expect(onSelectExample).toHaveBeenCalledWith(ANALYSIS_SETUP_EXAMPLES[2]);
  });

  it("keeps edits controlled and clears example selection only after the user types", () => {
    const onDraftChange = vi.fn();
    const onClearExample = vi.fn();
    const tree = AnalysisSetupForm(props({ onDraftChange, onClearExample }));
    const field = findElement(tree, (element) => (element.props as { name?: string }).name === "vehicleType");
    (field.props as { onChange: (event: { target: { value: string } }) => void }).onChange({ target: { value: "Fleet shuttle" } });
    expect(onDraftChange).toHaveBeenCalledWith({ ...draft, vehicleType: "Fleet shuttle" });
    expect(onClearExample).toHaveBeenCalledOnce();
  });

  it("submits from the first field on Enter only when the assessment name is non-empty", () => {
    const onSubmit = vi.fn();
    const validTree = AnalysisSetupForm(props({ onSubmit }));
    const validName = findElement(validTree, (element) => (element.props as { name?: string }).name === "name");
    (validName.props as { onKeyDown: (event: { key: string }) => void }).onKeyDown({ key: "Enter" });
    expect(onSubmit).toHaveBeenCalledOnce();

    const blankTree = AnalysisSetupForm(props({ draft: { ...draft, name: "   " }, onSubmit }));
    const blankName = findElement(blankTree, (element) => (element.props as { name?: string }).name === "name");
    (blankName.props as { onKeyDown: (event: { key: string }) => void }).onKeyDown({ key: "Enter" });
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it("renders the complete setup dialog with one disabled primary action for a blank assessment", () => {
    const Dialog = (setupComponents as typeof setupComponents & {
      AnalysisSetupDialog?: React.ComponentType<React.ComponentProps<typeof AnalysisSetupForm> & {
        open: boolean;
        onClose: () => void;
      }>;
    }).AnalysisSetupDialog;
    expect(Dialog).toBeTypeOf("function");
    if (!Dialog) return;
    const markup = renderToStaticMarkup(
      <Dialog {...props({ draft: { name: "", vehicleType: "", description: "" } })} open onClose={() => {}} />,
    );
    expect(markup).toContain("Start an analysis");
    expect(markup).toContain("Create and define boundary");
    const actionAt = markup.indexOf("Create and define boundary");
    const actionButton = markup.slice(markup.lastIndexOf("<button", actionAt), markup.indexOf("</button>", actionAt));
    expect(actionButton).toContain("btn-primary");
    expect(actionButton).toContain("disabled");
    expect(actionButton).toContain("aria-describedby=\"analysis-setup-name-reason\"");
    expect(markup).toContain("Enter a name to continue");
  });
});
