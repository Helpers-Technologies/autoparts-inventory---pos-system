import { createApp } from "./server/index.js";

const port = Number(process.env.PORT || 3000);
const host = "0.0.0.0";

createApp()
  .then(({ app }) => {
    app.listen(port, host, () => {
      console.log(`[try-partflow-platform] listening on http://${host}:${port}`);
    });
  })
  .catch((err) => {
    console.error("[try-partflow-platform] failed to start:", err);
    process.exit(1);
  });
