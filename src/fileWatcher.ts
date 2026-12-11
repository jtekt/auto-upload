import chokidar from "chokidar";
import { loadConfig } from "./configHandler";
import { handleFile } from "./utils";
import { processedDirName } from "./constants";
import path from "path";

export let watcher: chokidar.FSWatcher;

export const initWatcher = () => {
  if (watcher) watcher.close();

  const { path: watchedPath, mode, moveProcessed } = loadConfig();

  if (mode !== "watch") return;

  const watcherOptions: chokidar.WatchOptions = {
    ignored: path.join(watchedPath, processedDirName),
    persistent: true,
    // Files already present at startup are only pending uploads if processed files get moved away.
    // Otherwise they were most likely uploaded already and would be sent again on every start or settings save.
    ignoreInitial: !moveProcessed,
    // Wait until a file has stopped growing so that partially written files are not uploaded
    awaitWriteFinish: { stabilityThreshold: 2000, pollInterval: 100 },
  };

  watcher = chokidar.watch(watchedPath, watcherOptions);

  watcher.on("add", (filePath) => handleFile(filePath));
  watcher.on("error", (error) => console.error(error));
};
