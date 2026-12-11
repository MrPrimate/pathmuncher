import { defineConfig } from "vite";

export default defineConfig({
  publicDir: false,
  build: {
    target: "esnext",
    sourcemap: true,
    modulePreload: false,
    rolldownOptions: {
      input: "src/module.js",
      output: {
        entryFileNames: "main.js",
        codeSplitting: false,
        // Foundry derives render hook names from application class names.
        keepNames: true,
      },
    },
  },
});
