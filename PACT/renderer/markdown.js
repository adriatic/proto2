let configured = false;

export function renderMarkdown(mdText) {
  const m = window.marked;
  if (!m) {
    return `<pre>[PACT] marked not loaded. Check index.html script tag.</pre>`;
  }

  // Configure once, globally (but only after marked is present)
  if (!configured) {
    m.setOptions({
      gfm: true,
      breaks: false,
      headerIds: false,
      mangle: false,
    });
    configured = true;
  }

  return m.parse(mdText || "");
}
