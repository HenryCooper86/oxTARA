import { generatedThreatIdentity, type GeneratedThreat } from "./dfd";
import { evidenceFingerprint } from "./evidence";

/** Personal reading progress only. It never changes threat status or approval. */
export type ThreatReading = Record<string, string>;
export function isThreatRead(reading: ThreatReading, threat: GeneratedThreat): boolean {
  return reading[generatedThreatIdentity(threat)] === evidenceFingerprint(threat);
}
export function markThreatRead(reading: ThreatReading, threat: GeneratedThreat, read: boolean): ThreatReading {
  const next = { ...reading };
  const identity = generatedThreatIdentity(threat);
  if (read) next[identity] = evidenceFingerprint(threat);
  else delete next[identity];
  return next;
}
export function nextUnreadThreat(threats: GeneratedThreat[], reading: ThreatReading, currentId: string | null): GeneratedThreat | null {
  const start = threats.findIndex(threat => threat.id === currentId);
  for (let offset = 1; offset <= threats.length; offset++) {
    const threat = threats[(start + offset) % threats.length];
    if (!isThreatRead(reading, threat)) return threat;
  }
  return null;
}
const key = (projectId: string) => `oxtara.threat-reading.v1:${encodeURIComponent(projectId)}`;
export function loadThreatReading(projectId: string): ThreatReading {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key(projectId)) ?? "null");
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter(([, fingerprint]) => typeof fingerprint === "string" && /^fp1-[a-f0-9]{16}$/.test(fingerprint)));
  } catch { return {}; }
}
export function saveThreatReading(projectId: string, reading: ThreatReading, threats: GeneratedThreat[]): boolean {
  const current = Object.fromEntries(threats.filter(threat => isThreatRead(reading, threat)).map(threat => [generatedThreatIdentity(threat), reading[generatedThreatIdentity(threat)]]));
  try { localStorage.setItem(key(projectId), JSON.stringify(current)); return true; }
  catch { return false; }
}
