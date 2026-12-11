import { defineConfig } from "vite"

// https://vitejs.dev/config
export default defineConfig({
  resolve: {
    // Some libs that can run in both Web and Node.js, such as `axios`, we need to tell Vite to build them in Node.js.
    browserField: false,
    mainFields: ["module", "jsnext:main", "jsnext"],
  },
  build: {
    rollupOptions: {
      // fsevents is a macOS-only native optional dependency of chokidar; it cannot be bundled
      external: ["fsevents"],
      output: {
        externalLiveBindings: false,
      },
    },
  },
})
