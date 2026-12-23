import {buildSync} from "esbuild";

import {
  batchSize,
  button,
  hasInteropResult,
  interopScenarios,
  validateInterop,
} from "./interop-scenarios.mjs";
import {checkConfiguredMerge, checkUtilityContract} from "./merge-parity.mjs";
import {installLatestCn, installReleasedTV} from "./released.mjs";
import {slotsConfig} from "./workloads.mjs";
import assert from "node:assert/strict";
import {readFileSync, writeFileSync} from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {brotliCompressSync, gzipSync} from "node:zlib";

const root = path.resolve(import.meta.dirname, "..");
const moduleUrl = (bytes) => "data:text/javascript;base64," + Buffer.from(bytes).toString("base64");

// The compiler and scanner run here, never in the measured app.
const projectTables = async (load, defaults) => {
  const {extractTokens} = await load("build");
  const {subsetConfig, compileToSource} = await load("compiler");
  // Include dynamic padding, the slot override, and the #332 fixture below.
  const tokens = new Set(["px-[0px]", "px-8", "p-2", "p-4", "font-bold"]);
  extractTokens(JSON.stringify([button, slotsConfig]), tokens);
  const {config, usedGroups, totalGroups} = subsetConfig(defaults, tokens);

  return {url: moduleUrl(compileToSource(config)), usedGroups, totalGroups};
};

const appBundle = (dir, source, cnDir) => {
  const {contents} = buildSync({
    stdin: {contents: source, resolveDir: dir},
    alias: {cn: path.join(cnDir, "index.js"), "cn/engine": path.join(cnDir, "engine.js")},
    bundle: true,
    write: false,
    minify: true,
    format: "esm",
    platform: "browser",
    target: "es2020",
    define: {"process.env.NODE_ENV": '"production"'},
  }).outputFiles[0];
  return {
    size: {
      minified: contents.length,
      gzip: gzipSync(contents).length,
      brotli: brotliCompressSync(contents).length,
    },
    // Distinct module records give every deployment its own engine and caches.
    load: async (id) => ({id, kind: "tv", ...(await import(moduleUrl(contents) + "#" + id))}),
  };
};

const shared = 'export {tv, cn} from "./index.js"';
const injected = (from) => `import {createTV} from "./lite.js";
  import {cn,twMerge} from "${from}";
  export {cn}; export const tv = createTV({twMerge});`;

export const runInterop = async (options, jsonPath, {measure, formatOps, formatDelta}) => {
  const cn = installLatestCn();
  const released = installReleasedTV();
  const cnDir = path.dirname(cn.entryPath);
  const dist = path.join(root, "dist");
  const loadCn = (name) => import(pathToFileURL(path.join(cnDir, name + ".js")).href);
  const {defaultConfig, createTwMerge} = await loadCn("config");
  checkConfiguredMerge(createTwMerge);
  checkUtilityContract(await loadCn("index"));

  const project = await projectTables(loadCn, defaultConfig());
  const build = (source, dir = dist) => appBundle(dir, source, cnDir);
  const apps = {
    tv: build(shared),
    "lite-cn": build(injected("cn")),
    "lite-tv": build(injected("./merge-entry.js")),
    released: build(shared, path.dirname(released.distPath)),
    "released-lite-cn": build(injected("cn"), path.dirname(released.distPath)),
  };
  const fixtures = {
    ...apps,
    mixed: build('export {tv} from "./index.js"; export {cn} from "cn"'),
    "tv-merge": build('export {tv} from "./index.js"; export {cn} from "./merge-entry.js"'),
    "lite-project": build(`import {createTV} from "./lite.js";
      import {createCn} from "cn/engine";
      import tables from "${project.url}";
      export const cn = createCn(tables); export const tv = createTV({twMerge: cn});`),
  };
  const validation = await Promise.all(
    Object.entries(fixtures).map(([id, app]) => app.load(id + "-check")),
  );
  for (const app of validation) assert.equal(app.cn("px-2", "px-4"), "px-4", app.id);
  validateInterop(validation);
  // #332 changed the child base order after 4.1.0. Check current builds
  // separately so a release without that fix remains a valid timing control.
  for (const {tv, id} of validation) {
    if (id.startsWith("released")) continue;
    const parent = tv({base: "p-2 text-sm"});
    const child = tv({extend: parent, base: "p-4", slots: {title: "font-bold"}});

    assert.equal(child().base(), "text-sm p-4", id);
  }

  const versions = {
    node: process.version,
    tv: JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).version,
    released: released.version,
    cn: cn.version,
  };
  const sizes = Object.fromEntries(Object.entries(fixtures).map(([id, app]) => [id, app.size]));
  const groups = {used: project.usedGroups, total: project.totalGroups};
  console.log("Interop", versions, "project groups", groups);
  console.table(sizes);

  const adapters = await Promise.all(Object.entries(apps).map(([id, app]) => app.load(id)));
  if (process.env.TV_INTEROP_REVERSE === "1") adapters.reverse();
  const order = adapters.map((app) => app.id);
  console.log("Batches/s of", batchSize, "calls", options.quick ? "[UNRELIABLE]" : "", order);
  const results = await measure(interopScenarios, adapters, options);
  assert.ok(hasInteropResult());
  console.table(
    interopScenarios.map(({id}) => {
      const values = Object.fromEntries(
        results.filter((row) => row.scenarioId === id).map((row) => [row.implementation, row]),
      );
      return {
        scenario: id,
        ...Object.fromEntries(Object.keys(apps).map((key) => [key, formatOps(values[key])])),
        "TV vs release": formatDelta(values.tv, values.released, options.quick),
        "Lite vs release": formatDelta(
          values["lite-cn"],
          values["released-lite-cn"],
          options.quick,
        ),
      };
    }),
  );
  const report = {versions, options, batchSize, order, sizes, groups, results};
  if (jsonPath) writeFileSync(jsonPath, JSON.stringify(report, null, 2) + "\n");
  return report;
};
