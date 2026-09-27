import { BackendClient } from "./backend-client";
import { loadConfig } from "./config";
import { ClaudeResponder } from "./responder";
import { createAgentServer } from "./server";
import { Session } from "./session";

const config = loadConfig();
const responder = new ClaudeResponder();

const server = createAgentServer(config, (socket, _claims, token) => {
  const backend = new BackendClient({ baseUrl: config.backendUrl, token });
  new Session(socket, backend, responder).start().catch((error) => {
    console.error("session failed to start:", error);
    socket.close(1011, "failed to load conversation");
  });
});

const port = await server.listen();
console.info(`agent listening on :${port}`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    await server.close();
    process.exit(0);
  });
}
