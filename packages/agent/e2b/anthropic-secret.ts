import { Secret } from "e2b";

const name = process.env.E2B_ANTHROPIC_SECRET;
const value = process.env.ANTHROPIC_API_KEY;
if (!name || !value) throw new Error("Set E2B_ANTHROPIC_SECRET and ANTHROPIC_API_KEY");

const info = (await Secret.exists(name))
  ? await Secret.update(name, value)
  : await Secret.create(name, value);
console.info(`stored E2B secret ${info.name} (version ${info.version})`);
