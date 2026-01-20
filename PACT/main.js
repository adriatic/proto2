import "dotenv/config";
import { app, BrowserWindow } from "electron";
import path from "path";
import { startPactServer } from "./pact/server.js";

let win;
let pactServer;

function createWindow() {
  win = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(process.cwd(), "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.loadFile("renderer/index.html");
}

app.whenReady().then(() => {
  pactServer = startPactServer({ port: 8787 });
  createWindow();
});
