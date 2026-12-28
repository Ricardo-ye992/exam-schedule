// Builds the single-file app from src/ into index.html (zero dependencies).
//
//   node scripts/build.mjs          write index.html
//   node scripts/build.mjs --check  fail (exit 1) when index.html is out of date
//
// src/shell/head.html  ends with "<style>"
// src/styles/*.css     concatenated in filename order, separated by a blank line
// src/shell/mid.html   starts with "</style>" and ends with "<script>"
// src/js/*.js          concatenated in filename order (one IIFE body, 'use strict')
// src/shell/tail.html  starts with "</script>"
//
// The build is byte-deterministic: no timestamps, no variables.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src');
const OUT = path.join(ROOT, 'index.html');
const checkMode = process.argv.includes('--check');

function readList(dir, ext) {
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith(ext))
    .sort()
    .map((f) => ({ name: f, text: fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n') }));
}

function concatList(files) {
  // Every section file already ends with '\n'; concatenating with '' reproduces the original
  // single-file layout byte for byte (the blank lines between sections live at file boundaries).
  return files.map((f) => f.text).join('');
}

const head = fs.readFileSync(path.join(SRC, 'shell', 'head.html'), 'utf8').replace(/\r\n/g, '\n');
const mid = fs.readFileSync(path.join(SRC, 'shell', 'mid.html'), 'utf8').replace(/\r\n/g, '\n');
const tail = fs.readFileSync(path.join(SRC, 'shell', 'tail.html'), 'utf8').replace(/\r\n/g, '\n');

const css = concatList(readList(path.join(SRC, 'styles'), '.css'));
const js = concatList(readList(path.join(SRC, 'js'), '.js'));

// head file ends with "<style>\n", mid starts with "</style>" and ends with a blank line,
// tail starts with "})();\n". Joining everything with '' is byte-identical to the original.
const html = head + css + mid + js + tail;

if (checkMode) {
  const current = fs.readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n');
  if (current !== html) {
    console.error('index.html is out of date with src/ (run: npm run build)');
    process.exit(1);
  }
  console.log('build check ok — index.html matches src/');
  process.exit(0);
}

fs.writeFileSync(OUT, html);
console.log('built index.html:', (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1) + ' KB,',
  readList(path.join(SRC, 'styles'), '.css').length, 'css files,',
  readList(path.join(SRC, 'js'), '.js').length, 'js files');
