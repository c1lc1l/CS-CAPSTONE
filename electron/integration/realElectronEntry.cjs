/**
 * Entry point for realElectron.test.mjs: the real Electron binary loading the real compiled main.js.
 * Cloud calls cannot leave this process: net.fetch is replaced before main.js loads, and the shared key is
 * a placeholder. userData is a throwaway folder, which also keeps the single-instance lock away from any
 * real Runa on this PC.
 */
const { app, net, session, BrowserWindow } = require("electron");
const fs = require("fs");
const path = require("path");

const dir = process.env.RUNA_IT_DIR;
const role = process.env.RUNA_IT_ROLE;
const result = {};
const save = () => fs.writeFileSync(path.join(dir, `${role}.json`), JSON.stringify(result));

app.setPath("userData", path.join(dir, "userData"));
process.env.RUNA_API_KEY = "fixture-not-a-real-key";
process.env.PCU_PYTHON_EXE = "python-sidecar-disabled-in-this-test";
process.env.FLASK_PORT = "29871";
net.fetch = async () => {
  throw new Error("net::ERR_INTERNET_DISCONNECTED");
};

if (role === "second") fs.writeFileSync(path.join(dir, "second-started"), "1");
require(path.join(__dirname, "..", "..", "dist-electron", "electron", "main.js"));
if (role === "second") {
  // main.js must have ended this process before this line.
  fs.writeFileSync(path.join(dir, "second-survived-the-lock"), "1");
}

const config = path.join(dir, "userData", "config.json");
const read = () => JSON.parse(fs.readFileSync(config, "utf8"));
const edit = (fn) => {
  const c = read();
  fn(c);
  fs.writeFileSync(config, JSON.stringify(c));
};

if (role === "primary") {
  app.on("second-instance", () => {
    result.secondInstanceEvents = (result.secondInstanceEvents ?? 0) + 1;
    setTimeout(() => {
      const w = BrowserWindow.getAllWindows()[0];
      result.minimizedAfter = w.isMinimized();
      result.visibleAfter = w.isVisible();
      result.sessionAfter = read().session?.userId ?? null;
      save();
      setTimeout(() => app.quit(), 1000);
    }, 800);
  });
  app.whenReady().then(async () => {
    await session.defaultSession.enableNetworkEmulation({ offline: true });
    setTimeout(() => {
      edit((c) => {
        c.session = { userId: "gina@pcu.edu.ph", role: "student", displayName: "gina", token: "fixture", expiresAt: Date.now() + 3600e3 };
        c.attendanceSessions = [{ id: 1, studentEmail: "gina@pcu.edu.ph", comlabId: "08", workstationLabel: "PC-01", timeIn: new Date().toISOString(), timeOut: null }];
      });
      const w = BrowserWindow.getAllWindows()[0];
      w.minimize();
      setTimeout(() => {
        result.minimizedBefore = w.isMinimized();
        save();
        fs.writeFileSync(path.join(dir, "primary-ready"), "1");
      }, 500);
    }, 2500);
  });
}
