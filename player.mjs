/* MIYORIA_PLAYER_PATCHED */
import createPlayer from "./prismatix-player.mjs";
import {WebFiles} from "./files.mjs";
import {WebVideo} from "./video.mjs";
import {WebEffects} from "./effects.mjs";
import {WebAccessibility} from "./accessibility.mjs";

const $ = id => document.getElementById(id);
const base = new URL("./", import.meta.url);
let module, manifest, running = false;
// The page's words in the game's language (web-export.json "text", written by
// the exporter); English until the manifest is read.
const fallbackText = {manifestFailed: "The game's information could not be loaded ({status})",
  incompatible: "This page cannot read this web build's format"};
const T = (key, values = {}) => (manifest?.text?.[key] ?? fallbackText[key] ?? key)
  .replace(/\{(\w+)\}/gu, (whole, name) => name in values ? String(values[name]) : whole);
let lastDiagnostic = "";
const error = value => {
  console.error(value);
  const msg = value?.message ?? String(value);
  lastDiagnostic = msg;
  $("status").textContent = msg;
};
async function purgeStaleShellAndReload() {
  try {
    if ("caches" in globalThis) {
      const keys = await caches.keys();
      await Promise.all(keys.filter(k => k.startsWith("prismatix-web-shell-")).map(k => caches.delete(k)));
    }
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map(r => r.unregister()));
    }
  } catch (e) { console.warn("Cache cleanup warning:", e); }
  location.reload();
}
function sendGameKey(type, key, code, keyCode) {
  const canvas = $("canvas");
  if (!canvas || !running) return;
  canvas.focus?.({preventScroll: true});
  const init = {key, code, keyCode, which: keyCode, bubbles: true, cancelable: true};
  const ev = new KeyboardEvent(type, init);
  canvas.dispatchEvent(ev);
  window.dispatchEvent(new KeyboardEvent(type, init));
}
function tapGameKey(key, code, keyCode) {
  sendGameKey("keydown", key, code, keyCode);
  setTimeout(() => sendGameKey("keyup", key, code, keyCode), 45);
}
async function enterLandscapeFullscreen() {
  try {
    if (!document.fullscreenElement) {
      await document.querySelector("main")?.requestFullscreen?.();
    } else {
      await document.exitFullscreen?.();
      return;
    }
  } catch (e) { console.warn("Fullscreen note:", e); }
  try {
    await screen.orientation?.lock?.("landscape");
  } catch {}
}
function abort(reason) {
  const problem = new Error(T("aborted", {reason}));
  const service = module?.prismatix;
  service?.flushRequested?.reject(problem); service?.flushActive?.reject(problem);
  if (service) { service.flushRequested = null; service.flushActive = null; }
  running = false;
  error(problem);
}
function sync(populate) {
  return new Promise((resolve, reject) => module.FS.syncfs(populate,
    problem => problem ? reject(problem) : resolve()));
}
async function flushPersistence() {
  if (!running) return sync(false);
  const service=module.prismatix;
  const existing=service.flushRequested??service.flushActive;
  const pending=existing??{};
  if(!existing){
    pending.promise=new Promise((resolve,reject)=>{pending.resolve=resolve;pending.reject=reject;});
    service.flushRequested=pending;
  }
  if(!await pending.promise)throw new Error(T("persistFailed"));
}
const encode = bytes => {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 16384)
    binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return btoa(binary);
};
function saveFiles(path = "/persist") {
  return module.FS.readdir(path).filter(name => name !== "." && name !== "..").flatMap(name => {
    const full = `${path}/${name}`, info = module.FS.stat(full);
    if (module.FS.isDir(info.mode)) return saveFiles(full);
    return /(?:\.pxsav|\/profile\.dat|\/config\.dat)$/u.test(full) ? [full] : [];
  });
}
async function boot() {
  const response = await fetch(new URL("web-export.json", base), {cache: "no-store"});
  if (!response.ok) throw new Error(T("manifestFailed", {status: response.status}));
  const read = await response.json();
  if (read.format !== "PrismatiXWebExport" || read.schemaRevision !== 1)
    throw new Error(T("incompatible"));
  manifest = read;
  document.title = $("title").textContent = manifest.title;
  document.documentElement.lang = manifest.locale ?? "und";
  // A WebGPU export has no WebGL fallback inside it; its author exports a
  // WebGL2 build for browsers without WebGPU.
  if (manifest.renderer === "webgpu" && !(await navigator.gpu?.requestAdapter().catch(() => null)))
    throw new Error(T("noWebGpu"));
  const accessibility = new WebAccessibility($("semantics"), manifest.locale ?? "und");
  const files = new WebFiles(manifest, base);
  const video = new WebVideo(manifest, base, resume => {
    $("resume").hidden = false;
    $("resume").onclick = () => { $("resume").hidden = true; resume(); $("canvas").focus(); };
  }, error);
  // The media service worker serves byte ranges from immutable chunks. This
  // also supplies seekable video while offline without loading a whole film.
  // Where a page cannot have one (some browsers in a site's iframe, private
  // windows), a game without videos plays from the chunks directly.
  let serviceWorker = false;
  if ("serviceWorker" in navigator) try {
    const registration = await navigator.serviceWorker.register(new URL("sw.mjs", base), {type: "module", scope: base.href, updateViaCache: "none"});
    const offerUpdate = () => {
      if (!registration.waiting || !navigator.serviceWorker.controller) return;
      $("update").hidden = false;
      $("update").onclick = async () => {
        try {
          await flushPersistence();
          navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), {once: true});
          registration.waiting?.postMessage("activate-update");
        } catch(problem){error(problem);}
      };
    };
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloadingForSw = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (hadController && !running && !reloadingForSw && !sessionStorage.getItem("px_sw_reloaded")) {
        reloadingForSw = true;
        sessionStorage.setItem("px_sw_reloaded", "1");
        location.reload();
      }
    });
    const autoOrOfferUpdate = () => {
      if (!registration.waiting || !navigator.serviceWorker.controller) return;
      if (!running) {
        registration.waiting.postMessage("activate-update");
        return;
      }
      offerUpdate();
    };
    autoOrOfferUpdate();
    registration.addEventListener("updatefound", () => registration.installing?.addEventListener("statechange", autoOrOfferUpdate));
    registration.update().catch(() => {});
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise(resolve => navigator.serviceWorker.addEventListener("controllerchange", resolve, {once: true}));
    serviceWorker = true;
  } catch (problem) { console.warn("Service Worker unavailable:", problem); }
  if (!serviceWorker) {
    if (Object.keys(manifest.videos).length) throw new Error(T("needsServiceWorker"));
    $("download-status").textContent = T("noServiceWorker");
  }
  module = await createPlayer({canvas: $("canvas"), noInitialRun: true,
    locateFile: path => new URL(path, base).href,
    print: text => console.log(text), printErr: text => { console.error(text); if (text) lastDiagnostic = String(text); },
    onAbort: abort,
    prismatix: {files, video, effects: new WebEffects(manifest, files, base), accessibility, error,
      stopped: code => { running = false; $("welcome").hidden = false;
        const service = module.prismatix;
        const problem = new Error(T("ended"));
        service.flushRequested?.reject(problem); service.flushActive?.reject(problem);
        service.flushRequested = null; service.flushActive = null;
        document.body.classList.remove("game-running");
        $("start").textContent = T("restart");
        $("start").onclick = () => code ? purgeStaleShellAndReload() : location.reload();
        if (code) {
          const detail = lastDiagnostic ? ` (${lastDiagnostic})` : "";
          const recoveryKey = "px_auto_recovered_" + (manifest?.exportId || "v1");
          if (!sessionStorage.getItem(recoveryKey)) {
            sessionStorage.setItem(recoveryKey, "1");
            $("status").textContent = "偵測到舊版快取或載入異常，正在自動清除快取並重新載入…";
            purgeStaleShellAndReload();
            return;
          }
          error(new Error(T("endedCode", {code}) + detail));
        } }}});
  module.FS.mkdirTree("/game"); module.FS.mkdirTree("/persist");
  module.FS.mount(module.FS.filesystems.IDBFS, {}, "/persist");
  await sync(true);
  module.FS.chdir("/game");
  // SDL_GetPrefPath stays game-specific through the native persistence helper.
  module.ENV.PRISMATIX_PLAYER_DATA_ROOT = "/persist";
  // A live game queues imports for the next boot, before native settings,
  // profile and slot readers open their files.
  const pendingRequest = indexedDB.open(`prismatix-save-import-${manifest.gameId}`, 1);
  pendingRequest.onupgradeneeded = () => pendingRequest.result.createObjectStore("pending");
  const pendingDatabase = await new Promise((resolve, reject) => {
    pendingRequest.onsuccess = () => resolve(pendingRequest.result);
    pendingRequest.onerror = () => reject(pendingRequest.error);
  });
  const pending = await new Promise((resolve, reject) => {
    const request = pendingDatabase.transaction("pending").objectStore("pending").get("files");
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
  });
  if (pending) {
    for (const entry of pending) {
      module.FS.mkdirTree(entry.path.slice(0, entry.path.lastIndexOf("/")));
      module.FS.writeFile(entry.path, entry.bytes);
    }
    await sync(false);
    await new Promise((resolve, reject) => {
      const transaction = pendingDatabase.transaction("pending", "readwrite");
      transaction.objectStore("pending").delete("files");
      transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error);
    });
  }
  pendingDatabase.close();
  sessionStorage.removeItem("px_sw_reloaded");
  $("start").disabled = false;
  $("loading").hidden = true; $("start-hint").hidden = false;
  $("export-saves").disabled = $("import-saves").disabled = false;
  $("start").onclick = () => {
    if (running) return;
    video.unlock().catch(error);
    $("welcome").hidden = true; document.body.classList.add("game-running"); $("canvas").focus(); running = true;
    try { module.callMain([]); }
    catch (problem) { if (problem !== "unwind") error(problem); }
  };
  $("download").disabled = !globalThis.caches;
  $("download").onclick = async () => {
    $("download").disabled = true; $("download-progress").hidden = false;
    try {
      await navigator.storage?.persist?.();
      await files.downloadAll((done, total) => {
        $("download-progress").max = total; $("download-progress").value = done;
        $("download-status").textContent = T("downloading", {percent: Math.round(done / total * 100)});
      });
      $("download-status").textContent = T("downloaded");
    } catch (problem) { error(problem); $("download-status").textContent = T("downloadIncomplete"); }
    finally { $("download").disabled = false; }
  };
  $("export-saves").onclick = async () => {
    try {
      await flushPersistence();
      const data = {format: "PrismatiXWebSaves", schemaRevision: 1, gameId: manifest.gameId,
        files: saveFiles().map(path => ({path: path.slice(9), bytes: encode(module.FS.readFile(path))}))};
      const url = URL.createObjectURL(new Blob([JSON.stringify(data)], {type: "application/json"}));
      const anchor = document.createElement("a");
      anchor.href = url; anchor.download = `${manifest.gameId}.pxwebsave`; anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (problem) { error(problem); }
  };
  $("import-saves").onchange = async event => {
    try {
      const file = event.target.files[0];
      if (!file || file.size > 128 * 1024 * 1024) throw new Error(T("savesTooLarge"));
      const data = JSON.parse(await file.text());
      if (data.format !== "PrismatiXWebSaves" || data.schemaRevision !== 1 || data.gameId !== manifest.gameId ||
          !Array.isArray(data.files) || data.files.length > 10000) throw new Error(T("savesOtherGame"));
      const prepared = data.files.map(entry => {
        if (typeof entry.path !== "string" || !/^Game [a-f0-9]{64}\/Save\/(?:save_\d+\.pxsav|autosave\.pxsav|profile\.dat|config\.dat)$/u.test(entry.path))
          throw new Error(T("savePathInvalid"));
        return {path: `/persist/${entry.path}`, bytes: Uint8Array.from(atob(entry.bytes), c => c.charCodeAt(0))};
      });
      const gameHash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(manifest.gameId)))]
        .map(value => value.toString(16).padStart(2, "0")).join("");
      if (prepared.some(entry => !entry.path.startsWith(`/persist/Game ${gameHash}/Save/`)))
        throw new Error(T("saveIdentity"));
      // Stop the page's game before replacing its saved state, so it cannot
      // overwrite imported slots on a subsequent frame or shutdown.
      if (running) {
        await flushPersistence();
        const request = indexedDB.open(`prismatix-save-import-${manifest.gameId}`, 1);
        request.onupgradeneeded = () => request.result.createObjectStore("pending");
        const database = await new Promise((resolve, reject) => {
          request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
        });
        await new Promise((resolve, reject) => {
          const transaction = database.transaction("pending", "readwrite");
          transaction.objectStore("pending").put(prepared, "files");
          transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error);
        });
        database.close(); location.reload(); return;
      }
      for (const entry of prepared) {
        module.FS.mkdirTree(entry.path.slice(0, entry.path.lastIndexOf("/")));
        module.FS.writeFile(entry.path, entry.bytes);
      }
      await sync(false); location.reload();
    } catch (problem) { error(problem); }
  };
}
$("fullscreen").onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.querySelector("main").requestFullscreen();
  } catch (problem) { error(problem); }
};
$("canvas").addEventListener("contextmenu", event => event.preventDefault());
boot().catch(error);

/* MIYORIA_MOBILE_CONTROLS */
(() => {
  const bindTap = (id, key, code, keyCode) => {
    const el = $(id);
    if (!el) return;
    el.addEventListener("click", ev => {
      ev.preventDefault();
      tapGameKey(key, code, keyCode);
    });
  };
  bindTap("m-next", " ", "Space", 32);
  bindTap("m-log", "b", "KeyB", 66);
  bindTap("m-qsave", "F5", "F5", 116);
  bindTap("m-qload", "F9", "F9", 120);
  bindTap("m-menu", "Escape", "Escape", 27);
  bindTap("ls-menu", "Escape", "Escape", 27);
  bindTap("ls-log", "b", "KeyB", 66);

  const skipBtn = $("m-skip");
  if (skipBtn) {
    let skipping = false;
    const startSkip = ev => {
      ev.preventDefault();
      if (skipping) return;
      skipping = true;
      skipBtn.classList.add("active");
      sendGameKey("keydown", "Control", "ControlLeft", 17);
    };
    const endSkip = () => {
      if (!skipping) return;
      skipping = false;
      skipBtn.classList.remove("active");
      sendGameKey("keyup", "Control", "ControlLeft", 17);
    };
    skipBtn.addEventListener("pointerdown", startSkip);
    skipBtn.addEventListener("pointerup", endSkip);
    skipBtn.addEventListener("pointercancel", endSkip);
    skipBtn.addEventListener("pointerleave", endSkip);
  }

  for (const id of ["m-landscape", "m-landscape-top"]) {
    const el = $(id);
    if (el) el.addEventListener("click", ev => { ev.preventDefault(); enterLandscapeFullscreen(); });
  }
})();
