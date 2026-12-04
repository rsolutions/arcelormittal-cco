// Derive backend location identifiers from the same geometry as the map.
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const cache = new Map();
function load(file) {
  if (cache.has(file)) return cache.get(file).exports;
  const module = { exports: {} };
  cache.set(file, module);
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const localRequire = (name) =>
    name.startsWith(".")
      ? load(path.resolve(path.dirname(file), name + (path.extname(name) ? "" : ".ts")))
      : require(name);
  new Function("require", "module", "exports", code)(localRequire, module, module.exports);
  return module.exports;
}
const root = path.resolve(__dirname, "..");
const { YARDS, SIGNALS } = load(path.join(root, "src/lib/cco/network.ts"));
const catalog = SIGNALS.map((signal) => ({
  yardId: signal.yardId,
  yardName: YARDS.find((yard) => yard.id === signal.yardId).name,
  signalLabel: signal.label,
  signalId: signal.id,
}));
fs.writeFileSync(
  path.join(root, "backend/telemetry/locations.json"),
  JSON.stringify(catalog, null, 2) + "\n",
);
console.log(`Generated ${catalog.length} signal locations from the shared map.`);
