#!/usr/bin/env node
/**
 * Package the WordPress plugin as public/downloads/autoblog-sync.zip.
 *
 *   node scripts/build-integrations.mjs          # zip CLI if available, else built-in writer
 *   node scripts/build-integrations.mjs --js     # force the built-in writer
 *
 * The archive contains a single top-level "autoblog-sync/" folder, which is
 * what WordPress expects from Plugins → Add New → Upload Plugin.
 * No dependencies: the fallback writer uses node:zlib (raw deflate) and a
 * small ZIP (PKWARE APPNOTE) implementation below.
 */

import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PLUGIN_PARENT = join(ROOT, "integrations", "wordpress");
const PLUGIN_DIR_NAME = "autoblog-sync";
const OUT_DIR = join(ROOT, "public", "downloads");
const OUT_FILE = join(OUT_DIR, "autoblog-sync.zip");

const IGNORED = new Set([".DS_Store", "Thumbs.db", ".git", "node_modules"]);

function collectFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    if (IGNORED.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...collectFiles(full));
    else out.push(full);
  }
  return out;
}

function buildWithZipCli() {
  const probe = spawnSync("zip", ["-v"], { stdio: "ignore" });
  if (probe.error || probe.status !== 0) return false;
  const res = spawnSync(
    "zip",
    ["-r", "-X", "-q", OUT_FILE, PLUGIN_DIR_NAME, "-x", "*.DS_Store", "-x", "*/Thumbs.db"],
    { cwd: PLUGIN_PARENT, stdio: "inherit" },
  );
  return res.status === 0;
}

// ── Minimal ZIP writer ───────────────────────────────────────────────────

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** MS-DOS date/time fields used by ZIP headers. */
function dosDateTime(date) {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time, day };
}

/**
 * @param {{ name: string, data: Buffer, mtime: Date }[]} entries
 * @returns {Buffer}
 */
function writeZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const isDir = entry.name.endsWith("/");
    const raw = entry.data;
    const deflated = isDir ? raw : deflateRawSync(raw, { level: 9 });
    // Store when deflate does not help (tiny files).
    const method = isDir || deflated.length >= raw.length ? 0 : 8;
    const data = method === 8 ? deflated : raw;
    const crc = crc32(raw);
    const { time, day } = dosDateTime(entry.mtime);
    const flags = 0x0800; // UTF-8 names.

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(day, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28); // extra length
    locals.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4); // made by: Unix, v2.0
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(day, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30); // extra
    central.writeUInt16LE(0, 32); // comment
    central.writeUInt16LE(0, 34); // disk
    central.writeUInt16LE(0, 36); // internal attrs
    const mode = isDir ? 0o40755 : 0o100644;
    central.writeUInt32LE(((mode << 16) | (isDir ? 0x10 : 0)) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);

    offset += local.length + name.length + data.length;
  }

  const centralSize = centrals.reduce((sum, b) => sum + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...locals, ...centrals, end]);
}

function buildWithJsWriter() {
  const pluginDir = join(PLUGIN_PARENT, PLUGIN_DIR_NAME);
  const files = collectFiles(pluginDir);
  const dirs = new Set();
  const entries = [];

  for (const file of files) {
    const rel = relative(PLUGIN_PARENT, file).split(sep).join("/");
    // Directory entries first, so unzip tools create folders cleanly.
    const parts = rel.split("/");
    for (let i = 1; i < parts.length; i++) {
      const dir = parts.slice(0, i).join("/") + "/";
      if (!dirs.has(dir)) {
        dirs.add(dir);
        entries.push({ name: dir, data: Buffer.alloc(0), mtime: statSync(join(PLUGIN_PARENT, dir)).mtime });
      }
    }
    entries.push({ name: rel, data: readFileSync(file), mtime: statSync(file).mtime });
  }

  writeFileSync(OUT_FILE, writeZip(entries));
  return true;
}

// ── Main ─────────────────────────────────────────────────────────────────

mkdirSync(OUT_DIR, { recursive: true });
rmSync(OUT_FILE, { force: true }); // zip CLI would otherwise update an old archive.

const forceJs = process.argv.includes("--js");
const usedCli = !forceJs && buildWithZipCli();
if (!usedCli) {
  rmSync(OUT_FILE, { force: true }); // Drop any partial output from a failed CLI run.
  buildWithJsWriter();
}

const size = statSync(OUT_FILE).size;
console.log(
  `Built ${relative(ROOT, OUT_FILE)} (${(size / 1024).toFixed(1)} KB) with ${usedCli ? "zip CLI" : "built-in writer"}`,
);
