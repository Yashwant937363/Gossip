import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["index.ts"],
  format: ["esm"],
  clean: true,
  noExternal: ["@gossip/shared", "@gossip/groq-pool"],
});
