import { loadConfig } from "./config";
import { createAgentServer } from "./server";

const config = loadConfig();

const server = createAgentServer(config, (socket, claims) => {
  socket.send(JSON.stringify({ type: "ready", conversationId: claims.conversationId }));
});

const port = await server.listen();
console.info(`agent listening on :${port}`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    await server.close();
    process.exit(0);
  });
}
