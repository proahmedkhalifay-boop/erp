#!/usr/bin/env node
/* bump-build.mjs — مصدر واحد لرقم النسخة.
   الاستخدام: node scripts/bump-build.mjs audit94 "وصف التغيير"
   بيحدّث: version.json، js/config.js، index.html (B + ?v=)، sw.js (اسم الكاش)
   السبب: رقم النسخة كان متكرر في 4 ملفات وبيتنسى واحد فيهم، فشريط التحديث يفضل ظاهر للأبد. */
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const build = process.argv[2];
const notes = process.argv[3] || "";
if (!build || !/^[A-Za-z0-9._-]+$/.test(build)) {
  console.error("usage: node scripts/bump-build.mjs <build-id> [notes]");
  process.exit(1);
}
const now = new Date();
const pad = (n) => String(n).padStart(2, "0");
// توقيت القاهرة (+02:00) ثابت للطوابع الزمنية في المشروع
const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}:00+02:00`;
const qs = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${build}`;

function edit(file, fn) {
  const p = join(root, file);
  const before = readFileSync(p, "utf8");
  const after = fn(before);
  if (after === before) { console.log(`= ${file} (no change)`); return; }
  writeFileSync(p, after);
  console.log(`✓ ${file}`);
}

edit("version.json", (s) => {
  const j = JSON.parse(s);
  j.build = build;
  j.built = stamp;
  if (notes) j.notes = notes;
  return JSON.stringify(j, null, 2) + "\n";
});

edit("js/config.js", (s) => s.replace(/APP_BUILD:\s*"[^"]*"/, `APP_BUILD: "${build}"`));

edit("index.html", (s) => s
  .replace(/var B = "[^"]*"/, `var B = "${build}"`)
  .replace(/\?v=[A-Za-z0-9._-]+/g, `?v=${qs}`));

edit("sw.js", (s) => s.replace(/const CACHE = "[^"]*";/, `const CACHE = "sm-erp-${qs}";`));

console.log(`build=${build} qs=${qs} built=${stamp}`);
