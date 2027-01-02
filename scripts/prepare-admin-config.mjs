import { copyFile } from "node:fs/promises";
import { resolve } from "node:path";

// Cloudflare Pages sets CF_PAGES_BRANCH for each deployment.
// Local builds deliberately default to the Preview configuration.
const branch = process.env.CF_PAGES_BRANCH ?? "";
const source = branch === "main"
  ? "config/decap.production.yml"
  : "config/decap.preview.yml";

await copyFile(resolve(source), resolve("public/admin/config.yml"));
console.log(`[admin-config] ${branch || "local"} build uses ${source}`);
