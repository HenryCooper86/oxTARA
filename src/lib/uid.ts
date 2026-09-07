// oxTARA — record id generation.
//
// Lives in its own module rather than in engine.ts because mitigations.ts needs it and
// engine.ts imports mitigations.ts: keeping `uid` here is what stops that pair becoming
// an import cycle. engine.ts re-exports it, so every existing importer is unaffected.
export function uid(prefix = "id"): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
