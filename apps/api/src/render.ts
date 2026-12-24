const escapes: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Remplace {{variable}}. Avec html = true, les valeurs sont échappées. */
export function render(
  template: string,
  data: Record<string, unknown>,
  html = false,
): string {
  return template.replace(/\{\{\s*([\p{L}\p{N}_]+)\s*\}\}/gu, (_, name: string) => {
    const value = Object.hasOwn(data, name) ? String(data[name] ?? '') : '';
    return html ? value.replace(/[&<>"']/g, (c) => escapes[c]) : value;
  });
}
