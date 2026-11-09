/** Small CSV helpers shared by exports (audit, attendance) and the roster import. */

type CsvCell = string | number | null | undefined;

/** A cell Excel would run as a formula; plain numbers such as "-5" stay numbers. */
const FORMULA = /^[=+\-@\t\r]/;
const NUMBER = /^-?\d+(\.\d+)?$/;

/** RFC 4180–style escaping. Text that starts like a formula gets a leading ' so Excel shows it as text. */
export function escapeCsvCell(value: CsvCell): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (typeof value === "string" && FORMULA.test(s) && !NUMBER.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/** Rows (header row included) to CSV text; the BOM helps Excel on Windows recognize UTF-8. */
export function buildCsv(rows: CsvCell[][]): string {
  const lines = rows.map((r) => r.map(escapeCsvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}`;
}

export function triggerCsvDownload(filename: string, csvText: string): void {
  triggerDownload(filename, new Blob([csvText], { type: "text/csv;charset=utf-8" }));
}

export function triggerDownload(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * RFC 4180-style parser: quoted fields, escaped quotes, commas and newlines
 * inside quotes, CRLF or LF. Strips a leading BOM and skips blank lines.
 */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  const endCell = () => {
    row.push(cell);
    cell = "";
  };
  const endRow = () => {
    endCell();
    if (row.some((c) => c.trim() !== "")) rows.push(row);
    row = [];
  };

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') inQuotes = true;
    else if (ch === ",") endCell();
    else if (ch === "\r") {
      if (src[i + 1] === "\n") i++;
      endRow();
    } else if (ch === "\n") endRow();
    else cell += ch;
  }
  if (cell !== "" || row.length > 0) endRow();
  return rows;
}
