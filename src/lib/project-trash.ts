/** Metadata shared by the browser and native Trash implementations. */
export interface TrashedProject {
  entryId: string;
  projectId: string;
  name: string;
  deletedAt: number;
}

export interface TrashListing {
  entries: TrashedProject[];
  warnings: string[];
}

interface StoredProject {
  id: string;
  name: string;
  items: unknown[];
  [key: string]: unknown;
}

interface TrashEntry {
  entryId: string;
  deletedAt: number;
  project: StoredProject;
}

const TRASH_KEY = "tara-agent.trash.v1";
const SAFE_ID = /^[A-Za-z0-9_-]{1,128}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isSafeId(value: unknown): value is string {
  return typeof value === "string" && SAFE_ID.test(value);
}

function assertId(value: string): void {
  if (!isSafeId(value)) throw new Error("Invalid project or Trash entry ID");
}

function isTimestamp(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isProject(value: unknown): value is StoredProject {
  return isRecord(value) && isSafeId(value.id) && typeof value.name === "string" && Array.isArray(value.items);
}

function isTrashEntry(value: unknown): value is TrashEntry {
  return isRecord(value) && isSafeId(value.entryId) && isTimestamp(value.deletedAt) && isProject(value.project);
}

/**
 * Each transition writes the destination first. If the second write fails, the
 * caller receives the error and both copies remain available for recovery.
 * Unknown project fields and malformed unrelated rows survive every write.
 */
export function createBrowserTrash(
  storage: Pick<Storage, "getItem" | "setItem">,
  activeKey = "tara-agent.projects.v1",
) {
  if (activeKey === TRASH_KEY) throw new Error("Active projects and Trash must use separate storage keys");

  function readArray(key: string): unknown[] {
    const raw = storage.getItem(key);
    if (raw === null) return [];
    let parsed: unknown;
    try { parsed = JSON.parse(raw); }
    catch { throw new Error(`Storage "${key}" contains invalid JSON; its contents were preserved`); }
    if (!Array.isArray(parsed)) throw new Error(`Storage "${key}" must contain an array; its contents were preserved`);
    return parsed;
  }

  function writeArray(key: string, value: unknown[]): void {
    storage.setItem(key, JSON.stringify(value));
  }

  function findEntry(rows: unknown[], entryId: string): number {
    const matches = rows.flatMap((row, index) => isRecord(row) && row.entryId === entryId ? [index] : []);
    if (matches.length === 0) throw new Error("Trash entry was not found");
    if (matches.length !== 1) throw new Error("Duplicate Trash entry IDs require recovery before this entry can be changed");
    return matches[0];
  }

  return {
    list(): TrashListing {
      let rows: unknown[];
      try { rows = readArray(TRASH_KEY); }
      catch (error) {
        return { entries: [], warnings: [error instanceof Error ? error.message : "Trash could not be read"] };
      }
      const entries: TrashedProject[] = [];
      const warnings: string[] = [];
      const counts = new Map<string, number>();
      for (const row of rows) {
        if (isRecord(row) && typeof row.entryId === "string") counts.set(row.entryId, (counts.get(row.entryId) ?? 0) + 1);
      }
      rows.forEach((row, index) => {
        if (!isTrashEntry(row)) {
          warnings.push(`Trash entry ${index + 1} is malformed and was preserved`);
        } else if ((counts.get(row.entryId) ?? 0) > 1) {
          warnings.push(`Trash entry ${index + 1} has a duplicate entry ID and was preserved`);
        } else {
          entries.push({ entryId: row.entryId, projectId: row.project.id, name: row.project.name, deletedAt: row.deletedAt });
        }
      });
      return { entries, warnings };
    },

    archive(id: string, entryId: string, deletedAt: number): void {
      assertId(id);
      assertId(entryId);
      if (!isTimestamp(deletedAt)) throw new Error("Invalid Trash deletion timestamp");
      const projects = readArray(activeKey);
      const rows = readArray(TRASH_KEY);
      if (rows.some(row => isRecord(row) && row.entryId === entryId)) throw new Error("Trash entry ID already exists");
      const matches = projects.flatMap((row, index) => isRecord(row) && row.id === id ? [index] : []);
      if (matches.length === 0) throw new Error("Project was not found");
      if (matches.length !== 1) throw new Error("Duplicate active project IDs require recovery before archiving");
      const index = matches[0];
      const project = projects[index];
      if (!isProject(project)) throw new Error("Project is malformed; its contents were preserved");
      writeArray(TRASH_KEY, [...rows, { entryId, deletedAt, project } satisfies TrashEntry]);
      writeArray(activeKey, projects.filter((_, rowIndex) => rowIndex !== index));
    },

    restore(entryId: string): void {
      assertId(entryId);
      const rows = readArray(TRASH_KEY);
      const index = findEntry(rows, entryId);
      const entry = rows[index];
      if (!isTrashEntry(entry)) throw new Error("Trash entry is malformed; its contents were preserved");
      const projects = readArray(activeKey);
      if (projects.some(row => isRecord(row) && row.id === entry.project.id)) throw new Error("An active project with this ID already exists");
      writeArray(activeKey, [...projects, entry.project]);
      writeArray(TRASH_KEY, rows.filter((_, rowIndex) => rowIndex !== index));
    },

    purge(entryId: string): void {
      assertId(entryId);
      const rows = readArray(TRASH_KEY);
      const index = findEntry(rows, entryId);
      writeArray(TRASH_KEY, rows.filter((_, rowIndex) => rowIndex !== index));
    },
  };
}
