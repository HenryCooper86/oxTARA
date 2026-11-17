import { useEffect, useState } from "react";
import type { GeneratedThreat } from "../../lib/dfd";
import { loadThreatReading, markThreatRead, saveThreatReading, type ThreatReading } from "../../lib/generated-threat-reading";

// Keep failed writes available when this route unmounts to open an assessment.
const sessionReading = new Map<string, { reading: ThreatReading; stored: boolean }>();
function readingFor(projectId: string | null) {
  return { projectId, ...(projectId ? sessionReading.get(projectId) ?? { reading: loadThreatReading(projectId), stored: true } : { reading: {}, stored: true }) };
}

export function useThreatReading(projectId: string | null, threats: GeneratedThreat[]) {
  const [state, setState] = useState(() => readingFor(projectId));
  useEffect(() => {
    setState(readingFor(projectId));
  }, [projectId]);
  // Never display a different project's progress during the switch render.
  const reading = state.projectId === projectId ? state.reading : {};
  const mark = (threat: GeneratedThreat, read: boolean) => {
    const next = markThreatRead(reading, threat, read);
    if (projectId) {
      const saved = { reading: next, stored: saveThreatReading(projectId, next, threats) };
      sessionReading.set(projectId, saved);
      setState({ projectId, ...saved });
    }
    return next;
  };
  return { reading, mark, stored: state.projectId !== projectId || state.stored };
}
