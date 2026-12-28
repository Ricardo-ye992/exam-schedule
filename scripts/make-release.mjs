// Builds the GitHub Release artifacts into release/ with zero dependencies:
//   release/exam-schedule-v<version>.html   standalone copy of index.html
//   release/exam-schedule-v<version>.zip    index.html + docs (LICENSE, README, CHANGELOG, THIRD-PARTY-NOTICES)
//   release/SHA256SUMS.txt                  `sha256sum -c` compatible checksums
//
//   node scripts/make-release.mjs
//
// The zip is byte-reproducible: file order, mtimes (release date from CHANGELOG)
// and compression settings are fixed. The same sources + the same Node/zlib
// release yield the same SHA-256; different zlib versions may differ slightly.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const version = pkg.version;
const html = fs.readFileSync(path.join(ROOT, 'index.html'));
const changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');

// --- sanity checks: refuse to ship a mismatched build -----------------------
const problems = [];
const htmlText = html.toString('utf8');
if (!/SPDX-License-Identifier:\s*MIT/.test(htmlText)) problems.push('index.html is missing the SPDX MIT header');
const m = htmlText.match(/const APP_VERSION\s*=\s*'([^']+)'/);
if (!m) problems.push("index.html has no APP_VERSION constant");
else if (m[1] !== version) problems.push(`APP_VERSION ${m[1]} != package.json ${version}`);
for (const f of ['manifest.webmanifest', 'sw.js', 'version.json', 'docs/icons/icon-192.png', 'docs/icons/icon-512.png', 'docs/icons/icon-maskable-512.png', 'docs/icons/apple-touch-icon.png']) {
  if (!fs.existsSync(path.join(ROOT, f))) problems.push('PWA asset missing: ' + f);
}
const changelogVersion = changelog.match(/^## \[(\d+\.\d+\.\d+)\]\s+-\s+(\d{4}-\d{2}-\d{2})/m);
if (!changelogVersion) problems.push('CHANGELOG.md has no "## [x.y.z] - YYYY-MM-DD" heading');
else if (changelogVersion[1] !== version) problems.push(`CHANGELOG.md top version ${changelogVersion[1]} != ${version}`);
if (problems.length) {
  console.error('Release aborted:\n - ' + problems.join('\n - '));
  process.exit(1);
}

const releaseDate = changelogVersion[2]; // YYYY-MM-DD, also used for zip mtimes
const [ry, rm, rd] = releaseDate.split('-').map(Number);
const dosTime = ((12 << 11) | (0 << 5) | 0) >>> 0; // 12:00:00
const dosDate = (((ry - 1980) << 9) | (rm << 5) | rd) >>> 0;

// --- minimal zip writer (deflate via Node's built-in zlib) ------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

/**
 * @param {{name: string, data: Buffer}[]} entries
 * @returns {Buffer}
 */
function buildZip(entries) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const raw = entry.data;
    const deflated = zlib.deflateRawSync(raw, { level: 9 });
    const useDeflate = deflated.length < raw.length;
    const body = useDeflate ? deflated : raw;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(raw);

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);            // version needed
    lh.writeUInt16LE(0x0800, 6);        // flags: UTF-8 names
    lh.writeUInt16LE(method, 8);
    lh.writeUInt16LE(dosTime, 10);
    lh.writeUInt16LE(dosDate, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(body.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(name.length, 26);
    lh.writeUInt16LE(0, 28);
    local.push(lh, name, body);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(0x031E, 4);        // made by: unix, 3.0
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt16LE(dosTime, 12);
    ch.writeUInt16LE(dosDate, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(body.length, 20);
    ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(name.length, 28);
    ch.writeUInt16LE(0, 30);            // extra
    ch.writeUInt16LE(0, 32);            // comment
    ch.writeUInt16LE(0, 34);            // disk
    ch.writeUInt16LE(0, 36);            // internal attrs
    ch.writeUInt32LE((0o100644 << 16) >>> 0, 38); // external attrs: -rw-r--r--
    ch.writeUInt32LE(offset, 42);
    central.push(ch, name);

    offset += lh.length + name.length + body.length;
  }
  const centralBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...local, centralBuf, eocd]);
}

// --- write artifacts --------------------------------------------------------
const outDir = path.join(ROOT, 'release');
fs.mkdirSync(outDir, { recursive: true });
for (const old of fs.readdirSync(outDir)) fs.rmSync(path.join(outDir, old), { force: true });

const base = `exam-schedule-v${version}`;
const htmlName = `${base}.html`;
const zipName = `${base}.zip`;

fs.writeFileSync(path.join(outDir, htmlName), html);

const zipEntries = [
  { name: 'index.html', data: html },
  { name: 'manifest.webmanifest', data: fs.readFileSync(path.join(ROOT, 'manifest.webmanifest')) },
  { name: 'sw.js', data: fs.readFileSync(path.join(ROOT, 'sw.js')) },
  { name: 'version.json', data: fs.readFileSync(path.join(ROOT, 'version.json')) },
  ...fs.readdirSync(path.join(ROOT, 'docs', 'icons')).filter(f => f.endsWith('.png')).sort()
    .map(f => ({ name: `docs/icons/${f}`, data: fs.readFileSync(path.join(ROOT, 'docs', 'icons', f)) })),
  { name: 'README.md', data: fs.readFileSync(path.join(ROOT, 'README.md')) },
  { name: 'LICENSE', data: fs.readFileSync(path.join(ROOT, 'LICENSE')) },
  { name: 'CHANGELOG.md', data: Buffer.from(changelog, 'utf8') },
  { name: 'THIRD-PARTY-NOTICES.md', data: fs.readFileSync(path.join(ROOT, 'THIRD-PARTY-NOTICES.md')) },
  { name: `docs/ARCHITECTURE.md`, data: fs.readFileSync(path.join(ROOT, 'docs', 'ARCHITECTURE.md')) }
];
const zip = buildZip(zipEntries);
fs.writeFileSync(path.join(outDir, zipName), zip);

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const lines = [
  sha256(html) + '  ' + htmlName,
  sha256(zip) + '  ' + zipName
];
fs.writeFileSync(path.join(outDir, 'SHA256SUMS.txt'), lines.join('\n') + '\n');

// self-check: the zip we just wrote must be readable by Node's own zlib for one entry
const check = zlib.inflateRawSync(zip.subarray(30 + 'index.html'.length, 30 + 'index.html'.length + zip.readUInt32LE(18)));

console.log(`Exam Schedule v${version}  (release date ${releaseDate})`);
console.log(`  release/${htmlName}   ${(html.length / 1024).toFixed(1)} KB`);
console.log(`  release/${zipName}    ${(zip.length / 1024).toFixed(1)} KB`);
console.log('  release/SHA256SUMS.txt');
console.log(lines.map(l => '  ' + l).join('\n'));
if (check.toString('utf8') !== htmlText) {
  console.error('Zip self-check failed: index.html inside the archive does not match.');
  process.exit(1);
}
console.log('OK');
