import fs from "node:fs/promises";
import path from "node:path";

const versionPattern = /^\d+\.\d+\.\d+$/;

export async function loadVersionRegistry(root, definitions) {
  const filename = path.join(root, "userscripts.versions.json");
  const registry = JSON.parse(await fs.readFile(filename, "utf8"));
  if (registry.schemaVersion !== 1 || !registry.scripts || typeof registry.scripts !== "object") {
    throw new Error("Invalid userscripts.versions.json: expected schemaVersion 1 and scripts");
  }

  const expectedIds = new Set(definitions.map(({ id }) => id));
  const actualIds = Object.keys(registry.scripts);
  const missing = [...expectedIds].filter((id) => !actualIds.includes(id));
  const unknown = actualIds.filter((id) => !expectedIds.has(id));
  if (missing.length || unknown.length) {
    throw new Error(
      `Version registry IDs do not match discovered enabled userscript manifests (missing: ${missing.join(", ") || "none"}; unknown: ${unknown.join(", ") || "none"})`,
    );
  }

  for (const id of expectedIds) {
    const version = registry.scripts[id]?.version;
    if (!versionPattern.test(version || "")) {
      throw new Error(`Invalid version for ${id}: expected stable x.y.z`);
    }
  }

  for (const [id, entry] of Object.entries(registry.disabledScripts ?? {})) {
    if (expectedIds.has(id)) {
      throw new Error(`Version registry script ${id} cannot be both enabled and disabled`);
    }
    if (!versionPattern.test(entry?.version || "")) {
      throw new Error(`Invalid disabled version for ${id}: expected stable x.y.z`);
    }
  }
  return registry;
}

/** Keep the release version while making each CI build detectable by userscript managers.
 * Run ID and attempt are shared by all matrix workers and the merge job.
 */
export function publicationVersion(base, env = process.env) {
  const run = env.GITHUB_RUN_ID;
  const attempt = env.GITHUB_RUN_ATTEMPT || "1";
  if (!run) {
    return base;
  }
  if (!/^\d+$/.test(run) || !/^\d+$/.test(attempt)) {
    throw new Error("Invalid CI publication version");
  }
  return `${base}.${run}.${attempt}`;
}

export function versionForTarget(targetId, packageVersion, registry) {
  const base = targetId === "standalone" || targetId === "unified"
    ? packageVersion
    : registry.scripts[targetId].version;
  return publicationVersion(base);
}

export function bundleInventory(target, registry, commit) {
  if (target.id !== "standalone") return "";
  const lines = ["// ==RodBundle==", `// @rod-commit   ${commit || "local"}`];
  for (const definition of target.definitions) {
    lines.push(`// @rod-includes ${definition.id}@${registry.scripts[definition.id].version}`);
  }
  lines.push("// ==/RodBundle==");
  return lines.join("\n");
}
