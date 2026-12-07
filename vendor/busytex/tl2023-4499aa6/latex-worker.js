/*
 * Jellykit LaTeX worker (classic worker, copied to public/vendor/busytex/<version>/ by
 * scripts/vendor-busytex.mjs). Runs BusyTeX, TeX Live 2023 compiled to WebAssembly, off the main thread.
 *
 * Files over 24 MB were split into .partN files because Cloudflare serves at most 25 MiB per file;
 * the fetch/XMLHttpRequest shims below reassemble them. BusyTeX's data packages cache themselves in
 * IndexedDB after the first download. pgf/TikZ (missing from BusyTeX's bundles) is loaded only for
 * documents that use it and passed in as local texmf files.
 *
 * Messages in:  {type: "init"} | {type: "compile", id, files: [{path, contents}], main, engine}
 * Messages out: {type: "progress", loaded, total} | {type: "ready"} | {type: "result", id, pdf, exitCode, log, fullLog}
 *               | {type: "error", id?, message}
 */
"use strict";

const BASE = self.location.href.replace(/[^/]*$/, "");
// LuaLaTeX is left out: it crashes in this BusyTeX build ("memory access out of bounds").
const DRIVERS = { pdflatex: "pdftex_bibtex8", xelatex: "xetex_bibtex8_dvipdfmx" };
const USES_PGF = /\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{[^}]*\b(?:tikz|pgf|pgfcore)\b[^}]*\}|\\documentclass\s*(?:\[[^\]]*\])?\s*\{beamer\}|\\usetikzlibrary/;

let manifest = null;
let pgfFiles = null;
const assembled = new Map();
const progress = new Map();
const nativeFetch = self.fetch.bind(self);

function report(name, loaded, total) {
  progress.set(name, [loaded, total]);
  let l = 0, t = 0;
  for (const [a, b] of progress.values()) { l += a; t += b; }
  postMessage({ type: "progress", loaded: l, total: t });
}

function info(url) {
  const name = new URL(url, BASE).pathname.split("/").pop();
  const file = manifest && manifest.files[name];
  return file ? { name, ...file } : null;
}

async function readAll(res, name, size, onBytes) {
  if (!res.ok) throw new Error(`Could not download ${name} (HTTP ${res.status})`);
  const reader = res.body.getReader();
  const chunks = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    n += value.length;
    onBytes(value.length);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

/** Downloads every part of a split file in parallel and joins them. */
function assemble(file) {
  if (!assembled.has(file.name)) {
    assembled.set(file.name, (async () => {
      let loaded = 0;
      const parts = await Promise.all(Array.from({ length: file.parts }, (_, i) =>
        nativeFetch(`${BASE}${file.name}.part${i}`).then((res) => readAll(res, file.name, file.size, (b) => report(file.name, (loaded += b), file.size)))));
      const out = new Uint8Array(file.size);
      let o = 0;
      for (const p of parts) { out.set(p, o); o += p.length; }
      return out.buffer;
    })());
  }
  return assembled.get(file.name);
}

self.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input.url;
  const file = info(url);
  if (!file || file.parts < 2) {
    if (!file || !url.endsWith(".wasm")) return nativeFetch(input, init);
    const bytes = await readAll(await nativeFetch(input, init), file.name, file.size, () => {});
    return new Response(bytes, { headers: { "Content-Type": "application/wasm" } });
  }
  const buf = await assemble(file);
  return new Response(buf, { headers: { "Content-Type": url.endsWith(".wasm") ? "application/wasm" : "application/octet-stream" } });
};

const NativeXHR = self.XMLHttpRequest;
self.XMLHttpRequest = class extends NativeXHR {
  open(method, url, ...rest) {
    this._file = info(url);
    if (this._file && this._file.parts > 1) return;
    if (this._file) this.addEventListener("progress", (e) => report(this._file.name, e.loaded, this._file.size));
    super.open(method, url, ...rest);
  }
  send(body) {
    if (!this._file || this._file.parts < 2) return super.send(body);
    assemble(this._file).then((buf) => {
      Object.defineProperty(this, "response", { value: buf });
      Object.defineProperty(this, "status", { value: 200 });
      Object.defineProperty(this, "readyState", { value: 4 });
      if (this.onload) this.onload({ target: this });
    }, (err) => {
      if (this.onerror) this.onerror(err);
      postMessage({ type: "error", message: String(err && err.message || err) });
    });
  }
};

let pipeline = null;

async function init() {
  manifest = await (await nativeFetch(`${BASE}manifest.json`)).json();
  for (const name of ["busytex.wasm", "texlive-basic.data"]) report(name, 0, manifest.files[name].size);
  importScripts(`${BASE}busytex_pipeline.js`);
  const abs = (n) => BASE + n;
  pipeline = new BusytexPipeline( // eslint-disable-line no-undef -- declared by busytex_pipeline.js
    abs("busytex.js"), abs("busytex.wasm"), manifest.packages.map(abs), manifest.preload.map(abs), ["./texmf"],
    () => {}, () => postMessage({ type: "ready" }), true, BusytexPipeline.ScriptLoaderWorker, // eslint-disable-line no-undef
  );
}

// BusyTeX loads a package bundle only when the main file names a package from it in \usepackage, so
// packages pulled in indirectly (TikZ needs xcolor, Beamer needs its own bundle) are missed. Hint lines
// appended after \end{document} (TeX never reads them) make the resolver load the right bundle; a name no
// bundle provides makes it load all of them. Hints that fixed a compile are kept for the session.
const LOAD_ALL = "jellykit-load-all-bundles";
const learned = new Set();
const MISSING = /! LaTeX Error: File `([^']+)\.(sty|cls)' not found/;

async function compile({ id, files, main, engine }) {
  const source = files.find((f) => f.path === main);
  const needsPgf = files.some((f) => typeof f.contents === "string" && /\.(tex|sty|cls)$/i.test(f.path) && USES_PGF.test(f.contents));
  if (needsPgf && !pgfFiles) pgfFiles = await (await self.fetch(`${BASE}pgf.json`)).json();
  const hints = new Set(learned);
  if (needsPgf) hints.add("xcolor");
  if (source && /\\documentclass\s*(?:\[[^\]]*\])?\s*\{beamer\}/.test(source.contents)) hints.add("beamerbaseboxes");
  let res, lastMissing = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const withHints = files.map((f) => (f === source && hints.size ? { path: f.path, contents: `${f.contents}\n${[...hints].map((h) => `\\usepackage{${h}}`).join("\n")}\n` } : f));
    res = await pipeline.compile(needsPgf ? withHints.concat(pgfFiles) : withHints, main, true, "silent", DRIVERS[engine] || DRIVERS.pdflatex, null);
    const missing = MISSING.exec(res.log || "");
    if (lastMissing && (!missing || missing[0] !== lastMissing[0])) learned.add(lastMissing.hint);
    if (res.pdf || !missing) break;
    const hint = missing[2] === "sty" && !(lastMissing && lastMissing[0] === missing[0]) ? missing[1] : LOAD_ALL;
    if (hints.has(hint) && hint === LOAD_ALL) break;
    hints.add(hint);
    lastMissing = Object.assign(missing, { hint });
  }
  const texLogs = (res.logs || []).filter((l) => !/bibtex8/.test(l.cmd));
  const last = texLogs[texLogs.length - 1];
  const pdf = res.pdf || null;
  postMessage({ type: "result", id, pdf, exitCode: res.exit_code, log: last ? last.log : "", fullLog: res.log || "" }, pdf ? [pdf.buffer] : []);
}

onmessage = ({ data }) => {
  const run = data.type === "init" ? init() : data.type === "compile" ? compile(data) : Promise.resolve();
  run.catch((err) => postMessage({ type: "error", id: data.id, message: String((err && err.message) || err) }));
};
