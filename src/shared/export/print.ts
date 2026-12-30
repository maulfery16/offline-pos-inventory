/**
 * Builds printable HTML for report exports. Browser print dialog handles PDF.
 */
import type { ExportCell, ExportDocument, ExportSection } from './document';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function printCell(value: ExportCell): string {
  if (value == null) return '';
  if (typeof value === 'number') {
    return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(value);
  }
  return escapeHtml(value);
}

function renderTable(section: ExportSection): string {
  if (section.headers) {
    const head = section.headers.map((cell) => `<th>${printCell(cell)}</th>`).join('');
    const body = section.rows
      .map((row) => `<tr>${row.map((cell) => `<td>${printCell(cell)}</td>`).join('')}</tr>`)
      .join('');
    return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
  }
  const body = section.rows
    .map(
      (row) =>
        `<tr>${row
          .map((cell, index) =>
            index === 0 ? `<th>${printCell(cell)}</th>` : `<td>${printCell(cell)}</td>`,
          )
          .join('')}</tr>`,
    )
    .join('');
  return `<table class="meta"><tbody>${body}</tbody></table>`;
}

/** Generates an A4 landscape print sheet with escaped title, sections, and rows. */
export function buildPrintHtml(doc: ExportDocument): string {
  const sections = doc.sections
    .map(
      (section) =>
        `${section.heading && section.heading !== doc.title ? `<h2>${escapeHtml(section.heading)}</h2>` : ''}${renderTable(section)}`,
    )
    .join('\n');

  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(doc.title)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: ui-sans-serif, system-ui, sans-serif; color: #182230; margin: 24px; font-size: 12px; }
  h1 { font-size: 16px; margin: 0 0 12px; }
  h2 { font-size: 13px; margin: 18px 0 8px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
  th, td { border: 1px solid #cbd2dc; padding: 6px 8px; text-align: left; vertical-align: top; }
  thead th { background: #f2f4f7; font-size: 10px; text-transform: uppercase; letter-spacing: .04em; }
  table.meta th { width: 180px; background: #f7f8fa; font-weight: 600; text-align: left; }
  td:nth-child(n+2) { font-variant-numeric: tabular-nums; }
  @page { size: A4 landscape; margin: 12mm; }
</style>
</head>
<body>
  <h1>${escapeHtml(doc.title)}</h1>
  ${sections}
  <script>
    window.addEventListener('load', function () {
      window.setTimeout(function () { window.print(); }, 50);
    });
  </script>
</body>
</html>`;
}
