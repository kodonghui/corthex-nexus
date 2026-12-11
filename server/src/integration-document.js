// Integration may define no new trace IDs. Keep the actual Markdown readable
// as text (never as application HTML) rather than showing an empty trace table.
export function integrationDocument({ text, key }) {
  const name = /^[ \t]*#[ \t]+([^\r\n]+)/m.exec(text)?.[1].trim() || key.split('/').at(-1);
  const elements = [];
  // Bound each element while preserving the source, including line endings.
  for (let start = 0; start < text.length;) {
    let end = Math.min(start + 65_536, text.length);
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end -= 1;
    elements.push({ key: `section:${elements.length + 1}`, kind: 'section', name: 'Integration', detail: { text: text.slice(start, end) } });
    start = end;
  }
  return { name, elements };
}
