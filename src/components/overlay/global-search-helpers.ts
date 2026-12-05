// Pure helpers for GlobalSearch
import type { SearchHit } from "../../lib/search";

// Namespaced by kind, not just the record's own id: ids are not guaranteed
// unique across different kinds, so without the kind prefix two hits of
// different kinds could in principle collide.
export const optionId = (hit: SearchHit) => `global-search-option-${hit.kind}-${hit.id}`;
