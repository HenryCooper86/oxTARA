import { describe, expect, it, vi } from "vitest";
import { approvalFixture } from "./__fixtures__/team-approval";
import { commitTeamApproval } from "./team-approval-commit";
import { normalizeAiSettings, settingsWithoutPersistedSecrets } from "./providers";
import { validateImportedProject } from "./project-validate";

describe("approval import boundary", () => {
  async function setup() {
    const f = await approvalFixture();
    const currentRef = { current: f.project };
    const settingsRef = { current: normalizeAiSettings({ teamReview: f.trust }) };
    const scheduleSave = vi.fn();
    const ports = { currentRef, settingsRef, scheduleSave, applyCurrent: (p: typeof f.project) => { currentRef.current = p; }, isLocked: () => false };
    return { ...f, ports, text: JSON.stringify(await f.sign()) };
  }
  it("persists a verified receipt once and keeps trust outside assessment content", async () => {
    const f = await setup();
    expect(settingsWithoutPersistedSecrets(f.ports.settingsRef.current).teamReview).toEqual(f.trust);
    await commitTeamApproval(f.ports, f.text, f.project);
    expect(f.ports.currentRef.current.teamApprovals).toHaveLength(1);
    expect(validateImportedProject(f.ports.currentRef.current)).toBeNull();
    await commitTeamApproval(f.ports, f.text, f.ports.currentRef.current);
    expect(f.ports.scheduleSave).toHaveBeenCalledTimes(1);
    expect(validateImportedProject({ ...f.project, teamApprovals: [{}] })).toMatch(/receipt/i);
  });
  it("rejects a stale snapshot and changes while cryptography is pending", async () => {
    for (const change of ["content", "project", "trust", "trash"]) {
      const f = await setup();
      const pending = commitTeamApproval(f.ports, f.text, f.project);
      if (change === "content") f.ports.currentRef.current = { ...f.project, name: "Changed" };
      if (change === "project") f.ports.currentRef.current = { ...f.project, id: "another" };
      if (change === "trust") f.ports.settingsRef.current = normalizeAiSettings({ teamReview: { ...f.trust, origin: "https://other.example.com" } });
      if (change === "trash") f.ports.isLocked = () => true;
      await expect(pending).rejects.toThrow();
      expect(f.ports.scheduleSave).not.toHaveBeenCalled();
    }
    const f = await setup();
    f.ports.currentRef.current = { ...f.project, name: "Changed before file selected" };
    await expect(commitTeamApproval(f.ports, f.text, f.ports.currentRef.current)).rejects.toThrow(/snapshot/i);
    expect(f.ports.scheduleSave).not.toHaveBeenCalled();
  });
  it("refuses a file selection from an earlier project object", async () => {
    const f = await setup();
    f.ports.currentRef.current = { ...f.project };
    await expect(commitTeamApproval(f.ports, f.text, f.project)).rejects.toThrow(/changed/i);
  });
});
