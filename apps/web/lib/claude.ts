import Anthropic from "@anthropic-ai/sdk";

export const claude = new Anthropic();

export const jobModel = process.env.JOB_MODEL || "claude-opus-5-5";
