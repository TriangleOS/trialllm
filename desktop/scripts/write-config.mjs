// Writes config.json from build-time environment variables. Public values only: they ship inside the app.
import { writeFileSync } from "node:fs";

const config = {
  ggufRepo: process.env.TRIANGLE_GGUF_REPO || "",
  ggufFile: process.env.TRIANGLE_GGUF_FILE || "",
  ggufMb: process.env.TRIANGLE_GGUF_MB || "",
  webUrl: process.env.TRIANGLE_WEB_URL || "https://triangleos.com/models",
};
writeFileSync(new URL("../config.json", import.meta.url), JSON.stringify(config, null, 2) + "\n");
console.log("config.json", config);
