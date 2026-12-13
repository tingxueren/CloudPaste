// Fetch static bytes without importing. A failed speculative import can poison
// the document's module map even after connectivity returns.
const warmed = new Set();

export function warmView(name) {
  const network = navigator.connection;
  if (document.hidden || !navigator.onLine || network?.saveData || network?.effectiveType?.includes("2g")) return;
  const list = document.querySelector('meta[name="warm-' + name + '"]')?.content;
  for (const path of list?.split(" ") ?? []) {
    if (!/^assets\/[\w.-]+-[\w-]{8}\.(js|css)$/.test(path) || warmed.has(path)) continue;
    warmed.add(path);
    fetch("/" + path, { priority: "low", cache: "force-cache", redirect: "error" })
      .then(response => {
        if (!response.ok) warmed.delete(path);
        return response.arrayBuffer();
      })
      .catch(() => warmed.delete(path));
  }
}
