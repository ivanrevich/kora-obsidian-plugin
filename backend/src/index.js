import { configFromEnv } from "./config.js";
import { createApp } from "./app.js";

const config = configFromEnv();
const { app } = createApp({ config });
app.listen(config.port, () => {
  console.log(`Kora backend on http://localhost:${config.port} (provider: ${config.provider}, free tokens: ${config.freeTokens})`);
  if (config.devExposeCodes) console.log("DEV_EXPOSE_CODES is on: confirmation codes are returned by the API. Do not use in production.");
});
