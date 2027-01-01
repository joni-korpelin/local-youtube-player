#!/usr/bin/env node
// Puts a new version live on the running TV queue. See ../SKILL.md.
//   node update.mjs --from <folder with the new version> [--dry-run]
//   node update.mjs [--dry-run]        when the files here were edited in place
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const LIVE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const PORT = Number(process.env.PORT) || 8080;
const QUEUE = process.env.STATE_FILE || path.join(LIVE, 'queue.json');
const NEEDS_RESTART = ['server.js', 'awards.js', 'parties.js'];
// In the order they go live: phones and TV may need something from the new server.
const FILES = [...NEEDS_RESTART,
  'public/index.html', 'public/tv-app.js', 'public/tv.html', 'public/awards.html', 'public/parties.html'];
const ARRIVES = {
  'public/tv-app.js': 'the TV swaps it in by itself',
  'public/index.html': 'each phone reloads when its guest isn’t busy with it',
  'public/awards.html': 'TO DO: reload it wherever it’s open',
  'public/parties.html': 'TO DO: reload it if it’s open',
  'public/tv.html': 'TO DO: reload /tv on the TV computer and press Start the TV',
};

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const from = args.includes('--from') ? path.resolve(args[args.indexOf('--from') + 1] ?? '') : null;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const fail = (message) => { console.error(`\nSTOPPED: ${message}`); process.exit(1); };
const read = (dir, file) => { try { return fs.readFileSync(path.join(dir, file)); } catch { return null; } };
const run = (command, ...rest) => {
  try { return execFileSync(command, rest, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, LC_ALL: 'C' } }).trim(); } catch { return ''; }
};
async function until(check, seconds) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(250)) {
    const result = await check();
    if (result) return result;
  }
  return null;
}

// What a TV page would be told. Asking as a TV doesn't count as a guest.
async function stateOf(port) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 3000);
  try {
    const res = await fetch(`http://localhost:${port}/api/events?tv=check`, { signal: stop.signal });
    let text = '';
    for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
      text += chunk;
      const data = text.match(/^data: (.*)\n\n/m)?.[1];
      if (data) return JSON.parse(data);
    }
  } catch { /* not running, or not working */ } finally {
    clearTimeout(timer);
    stop.abort();
  }
  return null;
}
const songs = (state) => [state.current, ...state.queue].filter(Boolean);

function serverProcess() {
  const pid = run('lsof', '-nP', `-tiTCP:${PORT}`, '-sTCP:LISTEN').split('\n')[0];
  if (!pid) return null;
  const folder = run('lsof', '-a', '-p', pid, '-d', 'cwd', '-Fn').match(/^n(.*)$/m)?.[1];
  const parent = run('ps', '-o', 'command=', '-p', run('ps', '-o', 'ppid=', '-p', pid));
  return {
    pid: Number(pid),
    ours: Boolean(folder) && fs.realpathSync(folder) === fs.realpathSync(LIVE),
    comesBack: parent.includes('start-party.command'),
    since: Date.parse(run('ps', '-o', 'lstart=', '-p', pid)),
  };
}

// ---------- what to do ----------

if (from && !read(from, 'server.js')) fail(`${from} has no server.js, so it isn’t a copy of this project.`);
if (from && fs.realpathSync(from) === fs.realpathSync(LIVE)) fail('That is the live folder itself. Leave out --from.');

const server = serverProcess();
if (server && !server.ours) fail(`Port ${PORT} is used by a server from another folder. Nothing was changed.`);

const changed = from ? FILES.filter((file) => read(from, file) && !read(from, file).equals(read(LIVE, file) ?? Buffer.alloc(0))) : [];
// The start time is rounded down to a whole second.
const edited = (file) => read(LIVE, file) && fs.statSync(path.join(LIVE, file)).mtimeMs > server?.since + 1000;
const restart = Boolean(server) && NEEDS_RESTART.some((file) => (from ? changed.includes(file) : edited(file)));

for (const file of changed) {
  console.log(`${file}: ${ARRIVES[file] ?? (server ? 'the server restarts' : 'used when the server starts')}`);
}
if (!from && restart) console.log('The server is running older code than the files here: it restarts.');
if (from && String(read(from, 'package.json')) !== String(read(LIVE, 'package.json'))) {
  fail('package.json differs. Installing packages isn’t part of this script: do that first, with the user’s OK.');
}
if (from && !changed.length) { console.log('Nothing to update: the live files are the same.'); process.exit(); }
if (!from && !restart && server) console.log('The running server already uses these files.');
if (restart && !server.comesBack) {
  fail('The server wasn’t started with start-party.command, so it wouldn’t come back after a restart. Nothing was changed.');
}

// ---------- try the new version next to the party ----------

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-queue-update-'));
const trial = path.join(work, 'trial');
process.on('exit', () => { // the trial has guests' names in it; the backup stays
  for (const name of ['trial', 'check.mjs', 'trial-queue.json', 'trial-queue.json.tmp', 'suggestions.txt']) {
    fs.rmSync(path.join(work, name), { recursive: true, force: true });
  }
  if (!fs.readdirSync(work).length) fs.rmdirSync(work);
});
fs.mkdirSync(path.join(trial, 'public'), { recursive: true });
for (const file of [...FILES, 'package.json']) {
  const content = (from && read(from, file)) ?? read(LIVE, file);
  if (content) fs.writeFileSync(path.join(trial, file), content);
}
fs.symlinkSync(path.join(LIVE, 'node_modules'), path.join(trial, 'node_modules'));
if (fs.existsSync(QUEUE)) fs.copyFileSync(QUEUE, path.join(work, 'trial-queue.json'));

function checkSyntax(file, code) {
  const target = path.join(work, 'check.mjs');
  fs.writeFileSync(target, code);
  try {
    execFileSync(process.execPath, ['--check', target], { stdio: 'pipe' });
  } catch (err) {
    fail(`${file} has a mistake. Nothing was changed.\n${String(err.stderr).split('\n').slice(0, 6).join('\n')}`);
  }
}
for (const file of FILES) {
  const code = read(trial, file)?.toString();
  if (!code) continue;
  if (file.endsWith('.js')) checkSyntax(file, code);
  if (file.endsWith('.html')) for (const [, script] of code.matchAll(/<script>([\s\S]*?)<\/script>/g)) checkSyntax(file, script);
}

const sparePort = await new Promise((resolve) => {
  const probe = net.createServer().listen(0, () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});
let output = '';
const child = spawn(process.execPath, ['server.js'], {
  cwd: trial,
  env: { ...process.env, PORT: String(sparePort), NAME: `tv-trial-${sparePort}`, STATE_FILE: path.join(work, 'trial-queue.json') },
});
for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => { output += data; });
const trialState = await until(() => (child.exitCode === null ? stateOf(sparePort) : 'stopped'), 10);
const pages = [];
if (trialState && trialState !== 'stopped') {
  for (const page of ['/', '/tv', '/tv-app.js', '/awards', '/parties', '/api/awards', '/api/history', '/api/parties']) {
    const res = await fetch(`http://localhost:${sparePort}${page}`).catch(() => null);
    if (!res?.ok) pages.push(page);
  }
}
child.kill();
if (!trialState || trialState === 'stopped' || pages.length) {
  fail(`The new version doesn’t work${pages.length ? ` (${pages.join(', ')})` : ''}. Nothing was changed.\n${output.trim().split('\n').slice(-12).join('\n')}`);
}
console.log('The new version works on a spare port with a copy of the queue.');
if (dryRun) { console.log('Dry run: nothing was changed.'); process.exit(); }

// ---------- live ----------

const backup = path.join(work, 'before');
fs.mkdirSync(path.join(backup, 'public'), { recursive: true });
if (fs.existsSync(QUEUE)) fs.copyFileSync(QUEUE, path.join(backup, 'queue.json'));
for (const file of changed) if (read(LIVE, file)) fs.copyFileSync(path.join(LIVE, file), path.join(backup, file));
console.log(`Backup: ${backup}`);

// Renaming swaps a file in one go, so nobody gets half of it.
function place(dir, files) {
  for (const file of files) {
    const target = path.join(LIVE, file);
    const content = read(dir, file);
    if (content) {
      fs.writeFileSync(`${target}.new`, content);
      fs.renameSync(`${target}.new`, target);
    } else fs.rmSync(target, { force: true }); // wasn't there before
  }
}

async function restarted(oldPid) {
  if (oldPid) try { process.kill(oldPid); } catch { /* already gone */ }
  return until(async () => {
    const now = serverProcess();
    return now && now.pid !== oldPid && stateOf(PORT);
  }, 12);
}

const before = server && await stateOf(PORT);
const forServer = changed.filter((file) => !file.startsWith('public/'));
const forPages = changed.filter((file) => file.startsWith('public/'));

place(from, forServer);
let after = before;
if (restart) {
  after = await restarted(server.pid);
  if (!after) {
    if (!from) fail(`The server didn’t come back. Look at its Terminal window. The queue is saved in ${backup}.`);
    place(backup, forServer);
    const old = await restarted(serverProcess()?.pid);
    fail(`The new version didn’t start. ${old ? 'The old one is running again.' : 'The old files are back, but the server isn’t: look at its Terminal window.'}`);
  }
  console.log('The server restarted.');
}
place(from, forPages);

if (!server) {
  console.log('The server isn’t running. To start the party, double-click start-party.command.');
  process.exit();
}

// ---------- is everything still there? ----------

if (before && restart) {
  // A song may have ended meanwhile, so only waiting songs have to be there.
  const saved = JSON.parse(fs.readFileSync(QUEUE, 'utf8'));
  const known = new Set(songs(after).map((song) => song.id));
  const played = new Set((saved.history ?? []).map((song) => song.videoId));
  const missing = songs(before).filter((song) => !known.has(song.id) && !played.has(song.videoId));
  if (missing.length) console.log(`WARNING: not in the queue any more: ${missing.map((song) => song.title).join(', ')}`);
  else console.log(`All songs are still there (${after.queue.length} in the queue).`);
}
if (after.current) {
  const back = await until(async () => (await stateOf(PORT))?.progress?.playing, 12);
  console.log(back ? 'The TV is connected and playing.' : 'WARNING: the TV isn’t playing, or isn’t connected. Look at the TV.');
}
for (const file of changed) if (ARRIVES[file]?.startsWith('TO DO')) console.log(`${file} – ${ARRIVES[file]}`);
console.log('Done.');
