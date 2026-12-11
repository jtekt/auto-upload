import { app, BrowserWindow, ipcMain, Menu, nativeImage, Tray } from "electron";
import path from "path";
import { initWatcher } from "./fileWatcher";
import { loadConfig, writeConfig } from "./configHandler";
import { initCron } from "./cron";
import started from "electron-squirrel-startup";

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
}

// Only one instance may run, otherwise every file would be uploaded once per instance
if (!app.requestSingleInstanceLock()) {
  app.quit();
}

const { NODE_ENV } = process.env;

// Passed when the app is started at login, so that it starts in the tray
const HIDDEN_ARG = "--hidden";

// 32x32 upload arrow
const TRAY_ICON =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAA8klEQVR42tWXwQ3DIAxFM0HuHYsRWKILZAVWYBfOXeOvEKmlknOpCMHmoxJL/5Io+o9gbLMsd4rH8+WyQlbKQtYugjz7vnNs0zVrE5N3oyDfrL3mXmlcAvFW89Bh/KugNY9E80ORvvIjaH9C9lxlboDwtWyHxVwJgeLpkGNjNldCbCUA9JorIFCqcBRzBYRrznxrNJ8IqeNU8waIdLn/rLjMA+loQ8wrEHsVYGAdKALgDwBoSsKBAMncekkAQVWIBgA4dSkmAsDcjEgAW1c77hROh9WzgYRcAb16JCMCBNNQSgKI9xnLp7iYTHE1m+JyOjo+rDD0kna+WooAAAAASUVORK5CYII=";

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;

const createWindow = (show = true) => {
  // Create the browser window.
  mainWindow = new BrowserWindow({
    width: 800,
    height: 600,
    show,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
    },
  });

  // and load the index.html of the app.
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`)
    );
  }

  // Open the DevTools.
  if (NODE_ENV === "development") mainWindow.webContents.openDevTools();

  // Closing the window keeps the app running in the tray so that uploads continue
  mainWindow.on("close", (event) => {
    if (isQuitting) return;
    event.preventDefault();
    mainWindow?.hide();
  });
  mainWindow.on("closed", () => (mainWindow = null));
};

const showWindow = () => {
  if (!mainWindow) createWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
};

// With Squirrel (Windows), the executable lives in a versioned folder that is replaced on update,
// so start the app through Squirrel's Update.exe which always launches the current version
const loginItemSettings = () => {
  if (process.platform !== "win32") return { args: [HIDDEN_ARG] };
  return {
    path: path.resolve(path.dirname(process.execPath), "..", "Update.exe"),
    args: [
      "--processStart",
      `"${path.basename(process.execPath)}"`,
      "--process-start-args",
      `"${HIDDEN_ARG}"`,
    ],
  };
};

const createTray = () => {
  let icon = nativeImage.createFromDataURL(TRAY_ICON);
  if (process.platform === "darwin") icon = icon.resize({ width: 16, height: 16 });

  tray = new Tray(icon);
  tray.setToolTip("Auto-upload");

  const menuItems: Electron.MenuItemConstructorOptions[] = [
    { label: "Open Auto-upload", click: showWindow },
  ];

  // Not supported by Electron on Linux
  if (process.platform !== "linux") {
    menuItems.push({
      label: "Start at login",
      type: "checkbox",
      checked: app.getLoginItemSettings(loginItemSettings()).openAtLogin,
      click: (item) =>
        app.setLoginItemSettings({ ...loginItemSettings(), openAtLogin: item.checked }),
    });
  }

  menuItems.push({ type: "separator" }, { label: "Quit", click: () => app.quit() });

  tray.setContextMenu(Menu.buildFromTemplate(menuItems));
  tray.on("click", showWindow);
};

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.on("ready", () => {
  // Registered once, not per window: on macOS windows can be closed and re-created
  // NOTE: the renderer side of those is defined in preload.ts
  ipcMain.on("set-config", (_, data) => writeConfig(data));
  ipcMain.on("get-config", (event) =>
    event.sender.send("config", loadConfig())
  );

  initWatcher();
  initCron();

  createTray();
  createWindow(!process.argv.includes(HIDDEN_ARG));
});

// Starting the app again brings up the window of the instance already running
app.on("second-instance", showWindow);

app.on("before-quit", () => (isQuitting = true));

// The app keeps running in the tray when its window is closed, so it only quits from the tray menu
app.on("window-all-closed", () => {
  // Intentionally empty: the default behaviour would quit the app
});

// macOS: clicking the dock icon brings the window back
app.on("activate", showWindow);
