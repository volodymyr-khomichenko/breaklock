import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const packages = { tinymce: "tinymce", ckeditor: "ckeditor4" };
const mime = { ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml",
  ".png": "image/png", ".gif": "image/gif", ".woff": "font/woff", ".woff2": "font/woff2" };

function editorHtml(kind) {
  const setup = kind === "tinymce" ? `
    tinymce.init({
      selector: "#editor", license_key: "gpl", base_url: "/tinymce", suffix: ".min",
      branding: false, promotion: false, menubar: false, toolbar: false, statusbar: false, height: 180,
      setup(editor) {
        editor.addShortcut("ctrl+shift+s", "Save draft", submitDraft);
        editor.on("init", () => ready(() => editor.getContent(), editor.getWin()));
      }
    });` : `
    const editor = CKEDITOR.replace("editor", { versionCheck: false, resize_enabled: false, height: 140 });
    editor.addCommand("saveDraft", { exec: submitDraft });
    editor.setKeystroke(CKEDITOR.CTRL + CKEDITOR.SHIFT + 83, "saveDraft");
    editor.on("instanceReady", () => ready(() => editor.getData(), editor.window.$));`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Disposable editor fixture</title>
    <form id="draft-form">
      <textarea id="editor" name="editor"><p>Unsaved editor draft</p></textarea>
      <button id="manual-save">Save draft</button>
      <button id="autosave" hidden>Autosave</button>
    </form>
    <script src="/${kind}/${kind === "tinymce" ? "tinymce.min" : "ckeditor"}.js"></script>
    <script>
      const form = document.querySelector("#draft-form");
      const saves = { manual: 0, autosave: 0, lastDraft: null };
      function submitDraft() { form.requestSubmit(document.querySelector("#manual-save")); }
      function ready(getDraft, editorWindow) {
        editorWindow.addEventListener("keydown", (event) => {
          if (event.ctrlKey && event.key === "Enter") {
            event.preventDefault();
            submitDraft();
          }
        }, true);
        form.addEventListener("submit", (event) => {
          event.preventDefault();
          saves[event.submitter?.id === "autosave" ? "autosave" : "manual"] += 1;
          saves.lastDraft = getDraft();
        });
        window.editorFixture = {
          snapshot: () => ({ draft: getDraft(), ...saves }),
          autosave: () => new Promise((resolve) => setTimeout(() => {
            form.requestSubmit(document.querySelector("#autosave"));
            resolve();
          }, 40)),
        };
      }
      ${setup}
    </script></html>`;
}

export async function serveEditor(t, kind) {
  const modules = fileURLToPath(new URL("./node_modules/", import.meta.url));
  const root = resolve(modules, packages[kind]);
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, "http://127.0.0.1").pathname;
    if (path === "/") {
      response.setHeader("content-type", "text/html; charset=utf-8");
      response.end(editorHtml(kind));
      return;
    }
    const prefix = `/${kind}/`;
    const filename = resolve(root, path.slice(prefix.length));
    if (path.startsWith(prefix) && filename.startsWith(root + sep)) {
      try {
        const file = await readFile(filename);
        response.setHeader("content-type", mime[extname(filename)] ?? "application/octet-stream");
        response.end(file);
        return;
      } catch {
        // Missing files return 404. The browser never fetches a CDN substitute.
      }
    }
    response.writeHead(404).end();
  });
  t.after(() => new Promise((done) => {
    server.close(done);
    server.closeAllConnections();
  }));
  await new Promise((done, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", done);
  });
  return `http://127.0.0.1:${server.address().port}`;
}
