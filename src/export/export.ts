/** CSV and XLSX downloads, generated in the browser. */

export type Cell = string | number | null;
export interface Sheet {
  name: string;
  rows: Cell[][];
}

export function csvEscape(v: Cell): string {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCSV(rows: Cell[][]): string {
  return rows.map((r) => r.map(csvEscape).join(',')).join('\r\n') + '\r\n';
}

export function safeFileName(name: string): string {
  return name.replace(/[^\w\-. ]+/g, '').replace(/\s+/g, '-').slice(0, 80) || 'export';
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadCSV(baseName: string, rows: Cell[][]) {
  // BOM so Excel reads UTF-8 correctly.
  downloadBlob(new Blob(['﻿' + toCSV(rows)], { type: 'text/csv;charset=utf-8' }), `${safeFileName(baseName)}.csv`);
}

/** Money cells: pass dollars as numbers so spreadsheets can sum them. */
export function dollars(cents: number): number {
  return Math.round(cents) / 100;
}

export async function downloadXLSX(baseName: string, sheets: Sheet[]) {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  const used = new Set<string>();
  for (const s of sheets) {
    let name = s.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Sheet';
    let n = 2;
    while (used.has(name)) name = `${name.slice(0, 28)} ${n++}`;
    used.add(name);
    const ws = XLSX.utils.aoa_to_sheet(s.rows);
    // Reasonable column widths
    const widths = (s.rows[0] ?? []).map((_, c) =>
      Math.min(60, Math.max(8, ...s.rows.map((r) => String(r[c] ?? '').length + 2))),
    );
    ws['!cols'] = widths.map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  XLSX.writeFile(wb, `${safeFileName(baseName)}.xlsx`);
}

export function downloadJSON(filename: string, text: string) {
  downloadBlob(new Blob([text], { type: 'application/json' }), filename);
}

/** Export in the given format. CSV supports a single sheet; extra sheets are appended below with a blank row. */
export async function exportSheets(format: 'csv' | 'xlsx', baseName: string, sheets: Sheet[]) {
  if (format === 'xlsx') return downloadXLSX(baseName, sheets);
  const rows: Cell[][] = [];
  sheets.forEach((s, i) => {
    if (sheets.length > 1) {
      if (i > 0) rows.push([]);
      rows.push([s.name]);
    }
    rows.push(...s.rows);
  });
  downloadCSV(baseName, rows);
}
