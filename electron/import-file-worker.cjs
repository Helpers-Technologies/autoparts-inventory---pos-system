"use strict";

const { parentPort, workerData } = require("node:worker_threads");
const { posix } = require("node:path");
const { TextDecoder } = require("node:util");

const MAX_BYTES = 25 * 1024 * 1024;
const MAX_EXPANDED = 128 * 1024 * 1024;
const MAX_ROWS = 50_000;
const MAX_COLUMNS = 256;

function readCsv(bytes) {
  let input;
  try { input = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { input = new TextDecoder("windows-1256").decode(bytes); }
  const first = input.match(/^(?:"(?:[^"]|"")*"|[^"\r\n])*/)?.[0] ?? "";
  const separators = first.replace(/"(?:[^"]|"")*"/g, "");
  const delimiter = separators.includes(",") ? "," : separators.includes(";") ? ";" : separators.includes("\t") ? "\t" : ",";
  let field = "", quoted = false, closed = false, row = [], number = 1, start = 1;
  const rows = [];
  function cell() {
    if (/^\s*[=@]/.test(field) || /^\s*[+-](?!\d|[٠-٩۰-۹]).+/.test(field)) {
      throw new Error("import_formula_cell");
    }
    row.push(field);
    field = "";
    closed = false;
    if (row.length > MAX_COLUMNS) throw new Error("import_too_many_columns");
  }
  function record() {
    cell();
    if (row.some(value => value.trim())) rows.push({ number: start, cells: row });
    if (rows.length > MAX_ROWS) throw new Error("import_too_many_rows");
    row = [];
    start = ++number;
  }
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') { quoted = false; closed = true; }
      else {
        field += char;
        if (char === "\n" || (char === "\r" && input[i + 1] !== "\n")) number++;
      }
    } else if (char === delimiter) cell();
    else if (char === "\r" || char === "\n") {
      if (char === "\r" && input[i + 1] === "\n") i++;
      record();
    } else if (char === '"' && field === "" && !closed) quoted = true;
    else if (char === '"' || (closed && char !== " " && char !== "\t")) throw new Error("import_invalid_csv");
    else if (!closed) field += char;
  }
  if (quoted) throw new Error("import_invalid_csv");
  if (field || row.length || closed) record();
  return rows;
}

function openWorkbook(bytes) {
  const zip = require("yauzl");
  return new Promise((resolve, reject) => {
    zip.fromBuffer(bytes, { lazyEntries: true, strictFileNames: true, validateEntrySizes: true }, (error, archive) => {
      if (error) { reject(error); return; }
      const parts = new Map();
      let size = 0, count = 0;
      function fail(error) {
        archive.close();
        reject(error);
      }
      archive.on("error", fail);
      archive.on("end", () => resolve(parts));
      archive.on("entry", entry => {
        size += entry.uncompressedSize;
        if (size > MAX_EXPANDED || ++count > 2048) { fail(new Error("import_workbook_too_large")); return; }
        if (/externalLinks|vbaProject/i.test(entry.fileName)) { fail(new Error("import_external_workbook_content")); return; }
        if (!/\.(xml|rels)$/i.test(entry.fileName)) { archive.readEntry(); return; }
        if (parts.has(entry.fileName)) { fail(new Error("import_invalid_workbook")); return; }
        archive.openReadStream(entry, (error, stream) => {
          if (error) { fail(error); return; }
          const chunks = [];
          stream.on("error", fail);
          stream.on("data", chunk => chunks.push(chunk));
          stream.on("end", () => {
            parts.set(entry.fileName, Buffer.concat(chunks).toString("utf8"));
            archive.readEntry();
          });
        });
      });
      archive.readEntry();
    });
  });
}

function xml(source, handlers) {
  if (typeof source !== "string") throw new Error("import_invalid_workbook");
  const { SaxesParser } = require("saxes");
  const parser = new SaxesParser();
  parser.on("doctype", () => { throw new Error("import_external_workbook_content"); });
  parser.on("error", error => { throw error; });
  const local = tag => tag.name.split(":").at(-1);
  if (handlers.open) parser.on("opentag", tag => handlers.open(local(tag), tag.attributes));
  if (handlers.close) parser.on("closetag", tag => handlers.close(local(tag)));
  if (handlers.text) parser.on("text", handlers.text);
  parser.write(source).close();
}

async function readWorkbook(bytes, options = {}) {
  const allowCachedFormulaValues = options.allowCachedFormulaValues === true;
  const parts = await openWorkbook(bytes);
  const relationships = new Map();
  for (const [part, source] of parts) {
    if (!part.endsWith(".rels")) continue;
    xml(source, { open(name, attrs) {
      if (name !== "Relationship") return;
      if (attrs.TargetMode?.toLowerCase() === "external") throw new Error("import_external_workbook_content");
      if (part === "xl/_rels/workbook.xml.rels" && attrs.Type?.endsWith("/worksheet")) {
        const target = attrs.Target ?? "";
        const resolved = target.startsWith("/") ? posix.normalize(target).slice(1) : posix.normalize(posix.join("xl", target));
        if (!resolved.startsWith("xl/") || !resolved.endsWith(".xml")) throw new Error("import_invalid_workbook");
        relationships.set(attrs.Id, resolved);
      }
    }});
  }
  const shared = [];
  const strings = parts.get("xl/sharedStrings.xml");
  if (strings) {
    let value = "", inText = false;
    xml(strings, {
      open(name) { if (name === "si") value = ""; if (name === "t") inText = true; },
      text(text) { if (inText) value += text; },
      close(name) { if (name === "t") inText = false; if (name === "si") shared.push(value); },
    });
  }
  const sheets = [];
  xml(parts.get("xl/workbook.xml"), { open(name, attrs) {
    if (name !== "sheet") return;
    const rel = Object.keys(attrs).find(key => key.endsWith(":id"));
    sheets.push({ name: attrs.name, source: relationships.get(attrs[rel]) });
  }});
  if (!sheets.length || sheets.length > 100) throw new Error("import_invalid_workbook");
  let rowCount = 0;
  return sheets.map(sheet => {
    const rows = [];
    let row, numericColumns, number = 0, value, type, column, inText;
    xml(parts.get(sheet.source), {
      open(name, attrs) {
        if (name === "f" && !allowCachedFormulaValues) throw new Error("import_formula_cell");
        if (name === "row") { row = []; numericColumns = []; number = Number(attrs.r || number + 1); column = -1; }
        if (name === "c" && row) {
          const ref = attrs.r?.match(/^([A-Z]+)[1-9]\d*$/);
          column = ref ? [...ref[1]].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0) - 1 : column + 1;
          if (column >= MAX_COLUMNS) throw new Error("import_too_many_columns");
          value = ""; type = attrs.t ?? "n";
        }
        if (name === "v" || name === "t") inText = true;
      },
      text(text) { if (inText && row) value += text; },
      close(name) {
        if (name === "v" || name === "t") inText = false;
        if (name === "c" && row) {
          if (type === "e") throw new Error("import_workbook_cell_error");
          if (type === "s" && (!/^\d+$/.test(value) || Number(value) >= shared.length)) throw new Error("import_invalid_workbook");
          row[column] = type === "s" ? shared[Number(value)] : value;
          if (type === "n" && value !== "") numericColumns.push(column);
        }
        if (name === "row") {
          if (row.some(cell => cell.trim())) {
            if (++rowCount > MAX_ROWS) throw new Error("import_too_many_rows");
            rows.push({ number, numericColumns, cells: Array.from(row, cell => cell ?? "") });
          }
          row = null;
        }
      },
    });
    return { name: sheet.name, rows };
  });
}

async function readFiles(input, options = {}) {
  const files = Array.isArray(input) ? input : input?.files;
  const effectiveOptions = Array.isArray(input) ? options : (input?.options ?? options);
  if (!Array.isArray(files) || files.length < 1 || files.length > 20 ||
      files.some(file => typeof file?.name !== "string" || !(file.bytes instanceof Uint8Array))) throw new Error("import_invalid_files");
  if (files.reduce((sum, file) => sum + file.bytes.byteLength, 0) > MAX_BYTES) throw new Error("import_files_too_large");
  const sheets = [];
  let rowCount = 0;
  for (const [fileIndex, file] of files.entries()) {
    const bytes = Buffer.from(file.bytes.buffer, file.bytes.byteOffset, file.bytes.byteLength);
    const source = /\.csv$/i.test(file.name) ? [{ name: file.name, rows: readCsv(bytes) }]
      : /\.xlsx$/i.test(file.name) ? await readWorkbook(bytes, effectiveOptions) : null;
    if (!source) throw new Error("import_unsupported_format");
    for (const [sheetIndex, sheet] of source.entries()) {
      rowCount += sheet.rows.length;
      if (rowCount > MAX_ROWS) throw new Error("import_too_many_rows");
      sheets.push({ id: `${fileIndex}:${sheetIndex}`, ...sheet });
    }
  }
  if (rowCount < 1) throw new Error("import_empty");
  return sheets;
}

if (parentPort) {
  readFiles(workerData).then(
    sheets => parentPort.postMessage({ ok: true, sheets }),
    error => parentPort.postMessage({ ok: false, error: /^import_[a-z_]+$/.test(error.message) ? error.message : "import_invalid_file" }),
  );
}

module.exports = { readFiles };
