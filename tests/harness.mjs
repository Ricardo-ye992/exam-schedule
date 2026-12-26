// Shared test harness for the CDP browser tests.
// - resolves paths relative to this repository (no machine-specific paths)
// - reuses a running DevTools endpoint (CDP_ENDPOINT) or launches a headless
//   Edge/Chrome automatically (BROWSER_PATH to override the binary)
// - copies fixtures/ into tests/out so tests can reference files by name
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

function findBrowser() {
  const envPath = process.env.BROWSER_PATH;
  if (envPath && fs.existsSync(envPath)) return envPath;
  const candidates = [];
  if (process.platform === 'win32') {
    const pf = process.env['ProgramFiles'] || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const local = process.env['LOCALAPPDATA'] || '';
    candidates.push(
      path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      local ? path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe') : ''
    );
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium'
    );
  } else {
    for (const bin of ['google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge']) {
      const r = spawnSync('which', [bin], { encoding: 'utf8' });
      if (r.status === 0 && r.stdout.trim()) candidates.push(r.stdout.trim());
    }
  }
  return candidates.find(p => p && fs.existsSync(p)) || '';
}

let cached = null;

export function createHarness(importMetaUrl) {
  if (cached) return cached;
  const outDir = process.env.TEST_OUT || path.join(HERE, 'out');
  fs.mkdirSync(outDir, { recursive: true });
  // seed fixtures (backup JSON, OCR images) where tests expect them
  const fixtures = path.join(HERE, 'fixtures');
  if (fs.existsSync(fixtures)) {
    for (const name of fs.readdirSync(fixtures)) {
      const dst = path.join(outDir, name);
      if (!fs.existsSync(dst)) fs.copyFileSync(path.join(fixtures, name), dst);
    }
  }
  const pagePath = process.env.TEST_PAGE || path.join(ROOT, 'index.html');
  const url = pathToFileURL(pagePath).href;
  const endpoint = (process.env.CDP_ENDPOINT || 'http://127.0.0.1:9334').replace(/\/$/, '');

  async function endpointAlive() {
    try {
      const res = await fetch(endpoint + '/json/version', { signal: AbortSignal.timeout(1500) });
      return res.ok;
    } catch (err) { return false; }
  }

  async function ensureBrowser() {
    if (await endpointAlive()) return 'existing';
    const bin = findBrowser();
    if (!bin) throw new Error('No Chromium-based browser found. Set BROWSER_PATH to msedge/chrome or start one with --remote-debugging-port.');
    const port = new URL(endpoint).port || '9334';
    const profile = path.join(outDir, 'browser-profile');
    fs.mkdirSync(profile, { recursive: true });
    const args = [
      '--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + profile,
      '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
      '--window-size=1440,1000', 'about:blank'
    ];
    // GitHub-hosted Linux runners execute as root, where Chromium refuses to
    // start without --no-sandbox (and containers often have no /dev/shm).
    if (process.platform === 'linux') args.unshift('--no-sandbox', '--disable-dev-shm-usage');
    const child = spawn(bin, args, { stdio: 'ignore', detached: true });
    child.unref();
    for (let i = 0; i < 60; i++) {
      await new Promise(r => setTimeout(r, 250));
      if (await endpointAlive()) return 'launched';
    }
    throw new Error('Browser did not expose DevTools on ' + endpoint + ' (binary: ' + bin + ')');
  }

  cached = {
    root: ROOT,
    outDir: () => outDir,
    url: () => url,
    endpoint: () => endpoint,
    ensureBrowser
  };
  return cached;
}

// Convenience top-level entry: `await createHarness();` then use the helpers.
export async function ensureBrowser() {
  const h = cached || createHarness();
  return h.ensureBrowser();
}
