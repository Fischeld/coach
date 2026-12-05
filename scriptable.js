// Volleyball Coach – Scriptable
// Lädt die App-Logik von GitHub (nur Code, keine Daten). Offline: letzte Version.
// Deine Daten liegen in iCloud Drive → Scriptable → VolleyCoach.
const SRC = "https://fischeld.github.io/coach/host.js";
const lfm = FileManager.local();
const hostCache = lfm.joinPath(lfm.documentsDirectory(), "volleycoach-host-cache.js");
let hostCode = null;
try {
  const r = new Request(SRC + "?t=" + Date.now());
  r.timeoutInterval = 10;
  hostCode = await r.loadString();
  if (!hostCode.includes("VolleyCoach")) throw new Error("ungültig");
  lfm.writeString(hostCache, hostCode);
} catch (e) {
  if (lfm.fileExists(hostCache)) hostCode = lfm.readString(hostCache);
}
try {
  if (!hostCode) throw new Error("Kein Internet und keine gespeicherte Version.");
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  await new AsyncFunction(hostCode)();
} catch (e) {
  const a = new Alert();
  a.title = "Volleyball Coach – Fehler";
  a.message = "Schritt: " + (globalThis.__vcStage || "Start") + "\n\n" + String(e && e.message || e);
  a.addAction("OK");
  await a.presentAlert();
}
Script.complete();
