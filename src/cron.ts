import { loadConfig } from "./configHandler";
import cron from "node-cron";
import { errorMessage, handleFile, notifyUi } from "./utils";
import fs from "fs";
import path from "path";
import { processedDirName } from "./constants";

// Files modified more recently than this are assumed to still be being written
const MIN_FILE_AGE_MS = 2000;

let running = false;

async function stopAllJobs() {
  const tasks = cron.getTasks();
  for (const taskId of tasks.keys()) {
    const task = tasks.get(taskId);
    await task?.destroy();
  }
}

function getAllFiles(dirPath: string, arrayOfFiles: string[]) {
  arrayOfFiles = arrayOfFiles || [];

  const files = fs.readdirSync(dirPath).filter((f) => f !== processedDirName);

  files.forEach(function (file) {
    if (fs.statSync(dirPath + "/" + file).isDirectory()) {
      arrayOfFiles = getAllFiles(dirPath + "/" + file, arrayOfFiles);
    } else {
      arrayOfFiles.push(path.join(dirPath, "/", file));
    }
  });

  return arrayOfFiles;
}

export async function initCron() {
  await stopAllJobs();

  const { mode, cron: cronString, path: dirPath } = loadConfig();

  if (mode !== "cron") return;

  const handler = async () => {
    // Skip this run if the previous one is still uploading, otherwise files get uploaded twice
    if (running) return;
    running = true;
    try {
      const now = Date.now();
      const filePaths = getAllFiles(dirPath, []).filter(
        (filePath) => now - fs.statSync(filePath).mtimeMs >= MIN_FILE_AGE_MS
      );
      for (const file of filePaths) {
        await handleFile(file);
      }
    } catch (error) {
      console.error(error);
      notifyUi({
        path: dirPath,
        time: new Date(),
        success: false,
        error: errorMessage(error),
      });
    } finally {
      running = false;
    }
  };

  const opts = { timezone: "Asia/Tokyo" };

  cron.schedule(cronString, handler, opts);
}
