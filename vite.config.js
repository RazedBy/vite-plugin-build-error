import { defineConfig } from "vite";
import openaiBuildErrorsPlugin from "./vite-plugin-openai-build-error.js";

export default defineConfig({
  plugins: [
    openaiBuildErrorsPlugin({
      outputDir: ".openai-error-reports",
      model: "gpt-4.1-mini",
      sendToBrowserConsole: true,
    }),
  ],
});
