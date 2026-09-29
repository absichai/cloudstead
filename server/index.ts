import { createApp } from "./app.js";
import { settings } from "./config.js";
const config = settings();
const { app } = await createApp(config, { logger: true });
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => {
    void app.close();
  });
await app.listen({ host: config.host, port: config.port });
