/**
 * Escapes one CSV cell and neutralizes spreadsheet formulas. Numbers are kept
 * numeric; only strings can carry a dangerous leading character.
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value == null) return '';
  if (typeof value === 'number') return String(value);

  let text = value;
  if (/^[\t\r]/.test(text) || /^[=+\-@]/.test(text.trimStart())) {
    text = `'${text}`;
  }
  return /[",;\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
