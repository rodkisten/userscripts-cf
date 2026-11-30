import { AgentReporter } from "@rodkisten/uai/logger";

const log = new AgentReporter("React root ownership");

import path from "node:path";
import { fileURLToPath } from "node:url";
import { auditReactRootOwnership } from "./react-root-audit.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const audit = await auditReactRootOwnership(root);
log.pass("React root ownership audit passed");
log.kvTable({
  "Userscript runtime": `${audit.runtime.owner} (${audit.runtime.roots} roots)`,
  "Standalone Studio": `${audit.standalone.owner} (${audit.standalone.roots} roots)`,
});
