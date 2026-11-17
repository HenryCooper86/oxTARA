import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

/** Build-owned assets only. Request paths never become filesystem paths. */
export function loadPortal(directory) {
  const assets = new Map();
  const visit = (relative = "") => {
    for (const entry of readdirSync(path.join(directory, relative), { withFileTypes: true })) {
      const name = path.posix.join(relative, entry.name);
      if (entry.isDirectory()) visit(name);
      else if (entry.isFile()) {
        const extension = path.extname(name);
        const type = name === "fonts/LICENSE" ? "text/plain; charset=utf-8" : { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".woff2": "font/woff2" }[extension];
        if (type) assets.set(name === "index.html" ? "/" : `/${name}`, { type, body: readFileSync(path.join(directory, name)) });
      }
    }
  };
  visit();
  if (!assets.has("/")) throw new Error("Build the review portal before starting the service");
  return assets;
}
