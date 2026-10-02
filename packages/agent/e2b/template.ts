import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Template } from "e2b";

export const agentPath = "/app/agent.mjs";

const bundleDir = resolve(dirname(fileURLToPath(import.meta.url)), "..", "dist");

export const template = Template({ fileContextPath: bundleDir })
  .fromNodeImage("24")
  .copy("agent.mjs", agentPath);
