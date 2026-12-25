// Writes src/about/licences.generated.json for the in-app Licences page: every open-source package bundled into the
// app, its licence and copyright line. MIT, BSD and Apache-2.0 ask that these notices ship with the app.
//
//   npx expo export --platform android --dump-sourcemap --output-dir /tmp/bundle
//   node scripts/gen-licences.mjs /tmp/bundle
//
// The bundle's source map says exactly which JavaScript packages are inside; the native Android libraries that
// React Native and llama.rn compile in are listed by hand below. CI runs both steps before every APK build.
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const bundleDir = process.argv[2];
if (!bundleDir) throw new Error("Usage: node scripts/gen-licences.mjs <expo export output dir>");

const findMaps = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? findMaps(p) : p.endsWith(".map") ? [p] : [];
});
const bundled = new Set();
for (const map of findMaps(bundleDir)) {
  for (const s of JSON.parse(readFileSync(map, "utf8")).sources) {
    const i = s.lastIndexOf("node_modules/");
    if (i < 0) continue;
    const parts = s.slice(i + 13).split("/");
    bundled.add(parts[0].startsWith("@") ? `${parts[0]}/${parts[1]}` : parts[0]);
  }
}
if (bundled.size === 0) throw new Error(`No source map with node_modules found in ${bundleDir}`);
bundled.delete("@expo/cli"); // dev-only error overlay shim, stripped from release builds

const copyrightLine = (text) => text.split(/\r?\n/).map((l) => l.trim())
  .find((l) => (/^copyright\b/i.test(l) && !/^copyright (notice|holder|owner|licen|and|law)/i.test(l)) || /^(\(c\)|©)\s*\d{4}/i.test(l)) ?? "";

const out = [];
for (const name of bundled) {
  const dir = join(root, "node_modules", name);
  if (!existsSync(join(dir, "package.json"))) continue;
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  const licence = typeof pkg.license === "string" ? pkg.license : pkg.license?.type ?? "See package";
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)/i.test(f));
  const author = typeof pkg.author === "string" ? pkg.author : pkg.author?.name;
  const copyright = (file && copyrightLine(readFileSync(join(dir, file), "utf8")))
    || (name.startsWith("@react-native/") ? "Copyright (c) Meta Platforms, Inc. and affiliates." : "")
    || (author ? `Copyright ${author}` : "");
  out.push({ name: pkg.name, version: pkg.version, licence, copyright });
}

// Native code in the APK, and the open models the app downloads when asked.
out.push(
  { name: "llama.cpp and ggml (native, inside llama.rn)", version: "", licence: "MIT", copyright: "Copyright (c) 2023-2024 The ggml authors" },
  { name: "Hermes JavaScript engine (native)", version: "", licence: "MIT", copyright: "Copyright (c) Meta Platforms, Inc. and affiliates." },
  { name: "Yoga layout engine (native)", version: "", licence: "MIT", copyright: "Copyright (c) Meta Platforms, Inc. and affiliates." },
  { name: "Fresco image library (native)", version: "", licence: "MIT", copyright: "Copyright (c) Meta Platforms, Inc. and affiliates." },
  { name: "fbjni and SoLoader (native)", version: "", licence: "Apache-2.0", copyright: "Copyright (c) Meta Platforms, Inc. and affiliates." },
  { name: "Folly (native)", version: "", licence: "Apache-2.0", copyright: "Copyright (c) Meta Platforms, Inc. and affiliates." },
  { name: "fmt (native)", version: "", licence: "MIT", copyright: "Copyright (c) 2012 - present, Victor Zverovich and {fmt} contributors" },
  { name: "glog and double-conversion (native)", version: "", licence: "BSD-3-Clause", copyright: "Copyright (c) 2008 Google Inc.; Copyright 2006-2011 the V8 project authors" },
  { name: "Boost (native headers)", version: "", licence: "BSL-1.0", copyright: "Boost Software License 1.0, the Boost authors" },
  { name: "OkHttp and Okio (native)", version: "", licence: "Apache-2.0", copyright: "Copyright (C) Square, Inc." },
  { name: "AndroidX libraries (native)", version: "", licence: "Apache-2.0", copyright: "Copyright (C) The Android Open Source Project" },
  { name: "Kotlin standard library (native)", version: "", licence: "Apache-2.0", copyright: "Copyright 2010-2024 JetBrains s.r.o. and Kotlin Programming Language contributors" },
  { name: "Qwen3 0.6B and 1.7B models (downloaded when you choose Fast or Smarter)", version: "", licence: "Apache-2.0", copyright: "Copyright 2025 Alibaba Cloud. 4-bit GGUF files by Unsloth AI." },
);
out.sort((a, b) => a.name.localeCompare(b.name));
const target = join(root, "src/about/licences.generated.json");
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, "[\n" + out.map((o) => JSON.stringify(o)).join(",\n") + "\n]\n");
console.log(`${out.length} notices written to src/about/licences.generated.json`);
