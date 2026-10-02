import { defaultBuildLogger, Template } from "e2b";
import { template } from "./template";

const name = process.env.E2B_TEMPLATE ?? "voice-agent-dev";

const info = await Template.build(template, name, {
  cpuCount: 1,
  memoryMB: 1024,
  onBuildLogs: defaultBuildLogger(),
});
console.info(`built template ${name} (${info.templateId})`);
