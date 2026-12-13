// Inventario común a los dos servidores. Sin resolución de rutas del cliente.
const assets = new Map([
  ["/studio", new URL("../src/view/index.html", import.meta.url)],
]);
for (const name of [
  "office.css",
  "office.mjs",
  "studio.css",
  "studio.mjs",
  "audio.css",
  "audio-panel.mjs",
  "audio.mjs",
  "score.mjs",
  "sounds.mjs",
  "site.mjs",
  "site-model.mjs",
  "expansion.mjs",
  "staffing.mjs",
  "staffing-ui.mjs",
  "staffing.css",
  "layout.mjs",
  "activity.mjs",
  "link.mjs",
  "visit.mjs",
  "settings.mjs",
  "day.mjs",
  "model.mjs",
  "shapes.mjs",
  "people.mjs",
  "stage.mjs",
  "editor.mjs",
  "project.mjs",
  "studio-link.mjs",
  "project-model.mjs",
  "project-ui.mjs",
  "project.css",
]) {
  assets.set("/" + name, new URL("../src/view/" + name, import.meta.url));
}
for (const name of ["three.module.js", "three.core.js"]) {
  const path = "/node_modules/three/build/" + name;
  assets.set(path, new URL(".." + path, import.meta.url));
}
export function studioAsset(path) {
  const url = assets.get(path);
  return url && new URL(url);
}
