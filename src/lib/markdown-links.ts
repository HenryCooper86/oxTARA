// Safe link validation and external-link opening for rendered markdown
import { isTauri } from "./store-context";

/**
 * Markdown rendered here comes from a model, so a link href is untrusted input. Allow only
 * schemes that cannot execute: anything else returns undefined and the caller renders plain
 * text instead of a link. Control characters are stripped before matching because browsers
 * ignore them in schemes -- "java\tscript:" navigates just fine.
 */
const SAFE_LINK_SCHEME = /^(https?|mailto):/i;

export function safeLinkHref(href: string): string | undefined {
  // Strip whitespace and C0 controls before matching. Browsers ignore them inside a
  // scheme, so " javascript:" and "java\tscript:" both navigate; matching the raw string
  // would let either through. Write the range as an escape, never as a literal control
  // byte -- a raw NUL here turns this very file into binary and breaks grep on it.
  // eslint-disable-next-line no-control-regex -- stripping C0 controls here is the point
  const cleaned = href.replace(/[\u0000-\u0020]/g, "");
  // The href is validated after stripping characters browsers ignore inside a scheme, so it must
  // also be REJECTED if stripping changed anything -- otherwise we would validate one string and
  // navigate to another. Returning `cleaned` instead would silently rewrite the target (a raw
  // space inside a path would vanish), which is a different hazard, not a fix.
  if (cleaned !== href) return undefined;
  // Redundant with the anchored scheme test below on purpose: SAFE_LINK_SCHEME currently
  // requires http/https/mailto, which can never start with "//", so this line is dead today.
  // It is deliberate defence-in-depth that only becomes load-bearing if SAFE_LINK_SCHEME is
  // ever widened to a scheme that could collide with a scheme-relative URL -- do not delete
  // it as unreachable.
  if (cleaned.startsWith("//")) return undefined;
  return SAFE_LINK_SCHEME.test(cleaned) ? href : undefined;
}

/**
 * Opens an already-validated link in a new tab with the opener connection cut.
 */
export function openExternalLink(href: string): void {
  if (isTauri()) {
    void import("@tauri-apps/plugin-opener").then(({ openUrl }) => openUrl(href));
    return;
  }
  window.open(href, "_blank", "noopener");
}
