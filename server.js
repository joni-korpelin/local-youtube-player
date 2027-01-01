// Shared YouTube queue. Guests on the wifi use "/", the TV computer shows "/tv", and "/awards" is for the end of the night.
// The host ends the party and looks back at earlier ones at "/parties", which only opens on this computer.
import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import qrcode from 'qrcode-generator';
import { latestParty, pickAwards } from './awards.js';
import { keepParties, listParties, playsOf, showParty, summary } from './parties.js';

const PORT = Number(process.env.PORT) || 8080;
const BASE_PATH = (process.env.BASE_PATH || '').replace(/\/+$/, ''); // e.g. '/youtube', empty for root
const NAME = `${process.env.NAME || 'tv'}.local`; // what guests type, e.g. http://tv.local
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const STATE_FILE = process.env.STATE_FILE || path.join(ROOT, 'queue.json');
const SUGGESTIONS_FILE = path.join(path.dirname(STATE_FILE), 'suggestions.txt');
const PARTIES_FOLDER = path.join(path.dirname(STATE_FILE), 'parties');
const MAX_QUEUE = 200;

// ---------- queue state (survives a restart) ----------

let current = null; // { id, videoId, title, channel, addedBy, clientId, addedAt, jumpedAt?, heard? }
let queue = [];
let history = []; // the songs that have been on the TV, for /awards; see songRecord()
let lateUntil = 0; // late evening mode is on until then; see votesNeeded()
let tvId = null; // the one screen allowed to play; saved so a restart doesn't interrupt it
const lastSeen = new Map(); // guest's clientId -> when they disconnected
const addresses = new Map(); // guest's clientId -> network address of their phone
const lastJump = new Map(); // clientId -> when they last jumped the queue
// What guests think of the current song.
// voters and likers: clientId -> name, tookBack: clientId -> when, emojis: emoji -> how many
const newBallot = (songId) => ({ songId, voters: new Map(), tookBack: new Map(), likers: new Map(), emojis: new Map() });
let ballot = newBallot(null);

try {
  const saved = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  current = saved.current ?? null;
  queue = saved.queue ?? [];
  history = saved.history ?? [];
  lateUntil = saved.lateUntil ?? 0;
  tvId = saved.tvId ?? null;
  for (const [id, time, address] of saved.guests ?? []) {
    lastSeen.set(id, time);
    if (address) addresses.set(id, address);
  }
  for (const [id, time] of saved.jumps ?? []) lastJump.set(id, time);
  if (saved.ballot) {
    ballot = {
      songId: saved.ballot.songId,
      voters: new Map(saved.ballot.voters),
      tookBack: new Map(saved.ballot.tookBack),
      likers: new Map(saved.ballot.likers),
      emojis: new Map(saved.ballot.emojis),
    };
  }
} catch (err) {
  if (err.code !== 'ENOENT') console.warn(`Ignoring unreadable ${STATE_FILE}: ${err.message}`);
}

function save() {
  const saved = {
    current,
    queue,
    lateUntil,
    tvId,
    guests: [...guests()].map((id) => [id, isConnected(id) ? Date.now() : lastSeen.get(id) ?? Date.now(), addresses.get(id)]),
    ballot: {
      songId: ballot.songId,
      voters: [...ballot.voters],
      tookBack: [...ballot.tookBack],
      likers: [...ballot.likers],
      emojis: [...ballot.emojis],
    },
    history,
    jumps: [...lastJump].filter(([id]) => jumpWaitMs(id)),
  };
  const tmp = `${STATE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(saved, null, 2));
  fs.renameSync(tmp, STATE_FILE);
}

// What the awards need to know about the current song. A live stream has no meaningful play time.
function songRecord(votedOff, at) {
  const { videoId, title, addedBy, clientId, addedAt } = current;
  const progress = progressNow();
  const playedS = progress && !progress.live ? Math.min(progress.position, progress.duration || Infinity) : null;
  const jumped = Boolean(current.jumpedAt);
  const { emojis } = currentBallot();
  return {
    videoId, title, addedBy, clientId, addedAt, jumped, votedOff, at, playedS,
    likers: [...likers()], voters: [...voters()], emojis: [...emojis],
  };
}

function endSong({ votedOff = false } = {}) {
  history.push(songRecord(votedOff, Date.now()));
  current = null;
}

// Everything that has been on the TV, including the song that is there now. That one is dated by when
// it was last heard of: a song left over from last night must not look like the start of a new party.
function playsSoFar() {
  if (!current?.heard) return history;
  const at = playback?.songId === current.id ? playback.at : history.at(-1)?.at;
  return [...history, songRecord(false, at ?? Date.now())];
}

// Keeps what played in the parties folder, and leaves an empty queue for the next party.
function endParty() {
  const waiting = current && !current.heard ? [current, ...queue] : queue;
  keepParties(PARTIES_FOLDER, playsSoFar(), waiting.map(({ videoId, title, channel, addedBy }) => ({ videoId, title, channel, addedBy })));
  current = null;
  queue = [];
  history = [];
  playback = null;
  lateUntil = 0;
  lastJump.clear();
  lastSeen.clear(); // last night's guests don't count in the next party's votes
  changed();
}

function changed() {
  queue = inPlayOrder(queue);
  if (!current && queue.length) current = queue.shift();
  save();
  broadcast();
}

// ---------- live updates (server-sent events) ----------

const listeners = new Set(); // { res, clientId, tvId, host }

function viewFor({ clientId, host, tvId: listenerTv }) {
  const view = (item) =>
    item && {
      id: item.id,
      videoId: item.videoId,
      title: item.title,
      channel: item.channel,
      addedBy: item.addedBy,
      jumped: Boolean(item.jumpedAt),
      canRemove: host || item.clientId === clientId,
    };
  return {
    current: view(current),
    queue: queue.map(view),
    partyOver: !current && !history.length, // nothing has played, or the party has just been ended
    late: { on: isLate(), canChange: host },
    joinUrl: joinUrl(),
    joinName: joinName(),
    isTv: Boolean(tvId) && listenerTv === tvId,
    wifi: wifiFor(listenerTv),
    version: listenerTv ? versions.tv : versions.guest,
    jumpWaitMs: jumpWaitMs(clientId),
    jumpedWith: jumpedWith(clientId),
    progress: progressNow(),
    likes: current && {
      count: likers().size,
      liked: likers().has(clientId),
      names: listenerTv ? [...likers().values()] : undefined, // latest last
    },
    skip: current && {
      ...skipCount(),
      voted: voters().has(clientId),
      waitMs: voteWaitMs(clientId),
      voters: listenerTv ? [...voters().values()] : undefined, // names, latest last
    },
  };
}

function send(listener, event, data) {
  listener.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function broadcast() {
  for (const l of listeners) send(l, 'state', viewFor(l));
}

function notify(message) {
  for (const l of listeners) send(l, 'notice', { message });
}

setInterval(() => {
  for (const l of listeners) l.res.write(': ping\n\n');
}, 20_000).unref();

// ---------- how far the current video is ----------

// Only the TV knows. It reports when something changes (started, paused, jumped), not every second;
// in between, everyone can count along.
let playback = null; // { songId, position, duration, live, playing, at }

function progressNow() {
  if (!playback || playback.songId !== current?.id) return null;
  const { position, duration, live, playing, at } = playback;
  return { position: position + (playing ? (Date.now() - at) / 1000 : 0), duration, live, playing };
}

// ---------- jumping the queue ----------

const JUMP_AGAIN_AFTER_MS = 60 * 60_000;
const SONGS_BETWEEN_JUMPS = 2; // so at most every third song that plays has jumped the queue

function jumpWaitMs(clientId) {
  return Math.max(0, (lastJump.get(clientId) ?? 0) + JUMP_AGAIN_AFTER_MS - Date.now());
}

// The song a guest's last jump went to, while they wait for the next one.
function jumpedWith(clientId) {
  if (!jumpWaitMs(clientId)) return null;
  const at = lastJump.get(clientId);
  const song = [current, ...queue].find((s) => s?.jumpedAt === at && s.clientId === clientId)
    ?? history.find((play) => play.jumped && play.clientId === clientId && play.at >= at);
  return song ? { title: song.title, at } : null;
}

function checkJump(who) {
  if (!(who.host || guests().has(who.clientId))) throw new UserError('Reload the page and try again.');
  const minutes = Math.ceil(jumpWaitMs(who.clientId) / 60_000);
  if (minutes) throw new UserError(`You can jump the queue again in ${minutes} min.`);
}

// For a song that never got to play.
function giveBackJump({ clientId, jumpedAt }) {
  if (jumpedAt && lastJump.get(clientId) === jumpedAt) lastJump.delete(clientId);
}

// Counting the one on the TV.
function songsSinceJump() {
  if (current?.jumpedAt) return 0;
  const last = history.findLastIndex((play) => play.jumped);
  return last < 0 ? Infinity : history.length - 1 - last + (current ? 1 : 0);
}

// The queue is always kept in the order it will play, so everyone sees where their song really is.
// Jumped songs go first in the order they came, with enough others in between while there are any.
function inPlayOrder(songs) {
  const jumped = songs.filter((song) => song.jumpedAt);
  const others = songs.filter((song) => !song.jumpedAt);
  const order = [];
  let since = songsSinceJump();
  while (jumped.length || others.length) {
    const jump = jumped.length > 0 && (since >= SONGS_BETWEEN_JUMPS || !others.length);
    order.push(jump ? jumped.shift() : others.shift());
    since = jump ? 0 : since + 1;
  }
  return order;
}

// ---------- voting to skip ----------

// Phones disconnect whenever they lock, so a guest keeps counting for a while after they were
// last connected. Otherwise one person could skip a song while the other phones are in pockets.
const COUNT_GUEST_FOR_MS = 60 * 60_000;
// Taking a vote back and voting again makes a show on the TV each time, so there is a wait in between.
const VOTE_AGAIN_AFTER_MS = 60_000;

const isConnected = (id) => [...listeners].some((l) => l.clientId === id && !l.host);

function currentBallot() {
  if (ballot.songId !== (current?.id ?? null)) ballot = newBallot(current?.id ?? null);
  return ballot;
}
const voters = () => currentBallot().voters;
const likers = () => currentBallot().likers;

// The TV and the server computer aren't counted: they can skip without a vote.
function guests() {
  const ids = new Set(voters().keys());
  for (const l of listeners) if (l.clientId && !l.host) ids.add(l.clientId);
  for (const [id, time] of lastSeen) {
    if (Date.now() - time < COUNT_GUEST_FOR_MS) ids.add(id);
    else lastSeen.delete(id);
  }
  return ids;
}

// How long this guest still has to wait before voting on this song again.
function voteWaitMs(clientId) {
  return Math.max(0, (currentBallot().tookBack.get(clientId) ?? 0) + VOTE_AGAIN_AFTER_MS - Date.now());
}

// How many phones these guests have between them. One phone can be several guests: a browser keeps
// separate storage, and so a separate id, for tv.local, for the numeric address in the QR code and
// for private tabs. They all come from the same network address, though.
const countPhones = (ids) => new Set([...ids].map((id) => addresses.get(id) ?? id)).size;

// Late in the evening many phones still count although their owners have left or fallen asleep, so
// the host can turn on a mode that needs fewer votes. It ends by itself, so the next party starts as usual.
const LATE_LASTS_MS = 12 * 60 * 60_000;
const isLate = () => Date.now() < lateUntil;

function votesNeeded(phones) {
  const majority = Math.floor(phones / 2) + 1;
  return isLate() ? Math.min(majority, Math.max(2, Math.ceil(phones / 3))) : majority;
}

function skipCount() {
  // A guests' page left open on the TV computer isn't a guest, unless someone votes there.
  const tvAddress = [...listeners].find((l) => l.tvId && l.tvId === tvId)?.address;
  const counted = [...guests()].filter((id) => voters().has(id) || !tvAddress || addresses.get(id) !== tvAddress);
  return { votes: countPhones(voters().keys()), needed: votesNeeded(countPhones(counted)) };
}

// Runs after every vote, and as guests come and go, since that changes how many votes are needed.
let lastNeeded = null;
function countVotes() {
  if (!current) return;
  const { votes, needed } = skipCount();
  if (votes >= needed) {
    notify(`“${current.title}” was voted off.`);
    endSong({ votedOff: true });
    changed();
  } else if (needed !== lastNeeded) {
    broadcast();
  }
  lastNeeded = needed;
}
setInterval(countVotes, 5_000).unref();

// ---------- GIF search ----------

// Reads Tenor's public search page, which needs no key. It isn't meant for programs, so it can change
// without warning; the chat works without it.
const GIF_RESULTS = 24;
const gifSearches = new Map(); // query -> { at, results }
const offeredGifs = new Map(); // id -> { url, w, h }: only these can be sent to the TV

async function searchGifs(query) {
  const key = query.toLowerCase();
  const known = gifSearches.get(key);
  if (known && Date.now() - known.at < SEARCH_FRESH_MS) return known.results;

  let found;
  try {
    const res = await fetch(`https://tenor.com/search/${encodeURIComponent(query)}-gifs`, {
      headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'en' },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) throw new Error(`GIF search answered ${res.status}`);
    const data = (await res.text()).match(/<script id="store-cache"[^>]*>([\s\S]*?)<\/script>/)?.[1];
    if (!data) throw new Error('GIF search: the page has changed');
    found = Object.values(JSON.parse(data).universal.search).flatMap((search) => search.results);
  } catch (err) {
    console.warn(err.message);
    throw new UserError('GIF search isn’t working right now. Messages still work.');
  }

  const isTenors = (file) => /^https:\/\/media1?\.tenor\.com\/[\w./-]+$/.test(file?.url ?? '');
  const results = [];
  for (const { id, media_formats: files = {}, content_description: about } of found) {
    const big = [files.webp, files.gif].find(isTenors);
    const small = [files.tinywebp, files.tinygif].find(isTenors);
    const [w, h] = big?.dims ?? [];
    if (!small || !(w > 0 && h > 0) || results.length === GIF_RESULTS) continue;
    offeredGifs.delete(String(id)); // so that it counts as new again
    offeredGifs.set(String(id), { url: big.url, w, h });
    results.push({ id: String(id), preview: small.url, about: clean(about, 120) });
  }
  while (offeredGifs.size > 6000) offeredGifs.delete(offeredGifs.keys().next().value); // the oldest
  gifSearches.set(key, { at: Date.now(), results });
  if (gifSearches.size > 200) gifSearches.delete(gifSearches.keys().next().value);
  return results;
}

// ---------- chat and emoji reactions ----------

// Both only pass through to the TV. Chat messages aren't kept anywhere; emojis are counted for the awards.
function tellTv(event, data) {
  const tvs = [...listeners].filter((l) => l.tvId && l.tvId === tvId);
  for (const l of tvs) send(l, event, data);
  return tvs.length > 0;
}

const MAX_CHAT_LENGTH = 120;
const CHAT_AGAIN_AFTER_MS = 2_000;
const GIF_AGAIN_AFTER_MS = 10_000; // they cover more of the video
const lastChat = new Map(); // clientId -> when
const lastGif = new Map(); // clientId -> when

// Ideas from guests, one line each, for the host to read. Nothing acts on them.
const MAX_SUGGESTION_LENGTH = 300;
const MAX_SUGGESTIONS_BYTES = 200_000;
const SUGGEST_AGAIN_AFTER_MS = 10_000;
const lastSuggestion = new Map(); // clientId -> when

function saveSuggestion(name, text) {
  const size = fs.statSync(SUGGESTIONS_FILE, { throwIfNoEntry: false })?.size ?? 0;
  if (size > MAX_SUGGESTIONS_BYTES) throw new UserError('The suggestion box is full. Tell the host in person.');
  const when = new Date().toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' });
  fs.appendFileSync(SUGGESTIONS_FILE, `${when} | ${name} | ${text}\n`);
}

// Guests may tap emojis as fast as they like. Phones bundle their taps and this bundles the phones,
// so the TV gets ten messages a second at most.
const EMOJI = /^\p{Extended_Pictographic}[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{1F3FB}-\u{1F3FF}]{0,10}$/u;
const MAX_TAPS_PER_MESSAGE = 50; // more than fingers can do between two messages
let reactions = new Map(); // emoji -> taps the TV hasn't heard about yet

function addReactions(taps) {
  if (!reactions.size) setTimeout(sendReactions, 100);
  const { emojis } = currentBallot();
  for (const [emoji, count] of taps) {
    const taken = Math.min(count, MAX_TAPS_PER_MESSAGE);
    reactions.set(emoji, (reactions.get(emoji) ?? 0) + taken);
    if (current) emojis.set(emoji, (emojis.get(emoji) ?? 0) + taken);
  }
}

function sendReactions() {
  tellTv('react', [...reactions]);
  reactions = new Map();
}

// ---------- pushing changed pages ----------

// Every update carries the version of the page's file, so open pages notice a change and
// replace themselves: guests reload when idle, the TV swaps tv-app.js without stopping the video.
function readVersions() {
  const hash = (file) =>
    createHash('sha256').update(fs.readFileSync(path.join(ROOT, file))).digest('hex').slice(0, 12);
  return { guest: hash('public/index.html'), tv: hash('public/tv-app.js') };
}

let versions = readVersions();
let lastPushed = JSON.stringify([versions, wifi()]);
setInterval(() => {
  try {
    versions = readVersions();
  } catch {
    return; // a file is being replaced right now; look again shortly
  }
  const now = JSON.stringify([versions, wifi()]);
  if (now === lastPushed) return;
  lastPushed = now;
  broadcast();
}, 2_000).unref();

// ---------- the address guests type or scan ----------

function lanAddress() {
  const virtual = /^(lo|utun|bridge|vmnet|vmenet|docker|veth|awdl|llw|br-|tailscale|vEthernet)/i;
  const found = Object.entries(os.networkInterfaces())
    .filter(([name]) => !virtual.test(name))
    .flatMap(([, addrs]) => addrs)
    .filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))
    .map((a) => a.address);
  const isPrivate = (ip) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
  return found.find(isPrivate) ?? found[0] ?? null;
}

// Port 80 needs no number in the address. PORT always works too, whether or not we get 80.
let onPort80 = false;
const portSuffix = () => (onPort80 ? '' : `:${PORT}`);

// The QR code uses the numeric address: nobody types it, and older Androids can't look up .local names.
function joinUrl() {
  const ip = lanAddress();
  return ip ? `http://${ip}${portSuffix()}${BASE_PATH}/` : null;
}

function joinName() {
  return announced.active ? `http://${NAME}${portSuffix()}${BASE_PATH}/` : null;
}

// Announce NAME on the wifi through macOS's own Bonjour tool. If that isn't possible
// (not a Mac, or another device has the name) the TV shows the numeric address instead.
const announced = { ip: null, child: null, active: false, unsupported: process.platform !== 'darwin' };

function stopAnnouncing() {
  announced.child?.kill();
  announced.child = null;
  announced.active = false;
}

function announce(ip) {
  stopAnnouncing();
  announced.ip = ip;
  if (!ip || announced.unsupported) return;
  const port = String(onPort80 ? 80 : PORT);
  const child = spawn('dns-sd', ['-P', 'TV queue', '_http._tcp', 'local', port, NAME, ip], {
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  announced.child = child;
  const lost = () => {
    if (announced.child !== child) return; // already replaced
    stopAnnouncing();
    broadcast();
  };
  child.on('error', () => { announced.unsupported = true; lost(); });
  child.on('exit', lost);
  child.stdout.setEncoding('utf8').on('data', (text) => {
    if (announced.child !== child) return;
    if (text.includes(`record ${NAME}: Name now registered`)) {
      announced.active = true;
      console.log(`  Easy address: ${joinName()}`);
      broadcast();
    } else if (text.includes(`record ${NAME}: Name in use`)) {
      console.warn(`  Another device already uses ${NAME}. Pick another, e.g. NAME=party npm start`);
      announced.unsupported = true;
      lost();
    }
  });
}

process.on('exit', () => {
  stopAnnouncing();
  // Not if this copy never got going: another one is running and owns the file.
  if (server.listening) save();
});
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit());

// The computer can move to another network mid-evening; keep the name and QR code right.
setInterval(() => {
  const ip = lanAddress();
  if (ip === announced.ip && (announced.child || announced.unsupported || !ip)) return;
  announce(ip);
  broadcast();
}, 5_000).unref();

// Wifi details shown on the TV. Edit or delete wifi.json to change or hide them.
function wifi() {
  try {
    const { name, password } = JSON.parse(fs.readFileSync(path.join(ROOT, 'wifi.json'), 'utf8'));
    return name ? { name: String(name), password: String(password ?? '') } : null;
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn(`Ignoring unreadable wifi.json: ${err.message}`);
    return null;
  }
}

// The TV shows the password only for a moment, when a guest asks for it, so that it doesn't end up in
// every photo with the TV in it. Outside that moment it isn't sent to the TV page at all.
const SHOW_WIFI_MS = 20_000;
const SHOW_WIFI_AGAIN_AFTER_MS = 10_000;
const lastWifi = new Map(); // clientId -> when
let wifiShownUntil = 0;
let wifiTimer = null;

function showWifi(show) {
  clearTimeout(wifiTimer);
  wifiShownUntil = show ? Date.now() + SHOW_WIFI_MS : 0;
  if (show) wifiTimer = setTimeout(showWifi, SHOW_WIFI_MS, false);
  broadcast();
}

function wifiFor(isTvPage) {
  const network = wifi();
  if (!network) return null;
  const leftMs = Math.max(0, wifiShownUntil - Date.now());
  if (!isTvPage) return { leftMs };
  return { leftMs, name: network.name, password: leftMs ? network.password : undefined };
}

// The text format phones understand as "join this network".
function wifiQrText({ name, password }) {
  const escape = (value) => value.replace(/[\\;,:"]/g, '\\$&');
  return password
    ? `WIFI:T:WPA;S:${escape(name)};P:${escape(password)};;`
    : `WIFI:T:nopass;S:${escape(name)};;`;
}

// ---------- YouTube ----------

class UserError extends Error {}

const VIDEO_ID = /^[\w-]{11}$/;

// Accepts a bare link or the text a phone's share sheet copies around it.
function parseVideoId(text) {
  const match = String(text).match(
    /(?<![\w.-])(?:https?:\/\/)?(?:[\w-]+\.)*(?:youtube\.com|youtube-nocookie\.com|youtu\.be)\/[^\s<>"']*/i,
  );
  if (!match) throw new UserError('That doesn’t look like a YouTube link.');
  let url;
  try {
    url = new URL(/^https?:/i.test(match[0]) ? match[0] : `https://${match[0]}`);
  } catch {
    throw new UserError('That doesn’t look like a YouTube link.');
  }
  const parts = url.pathname.split('/').filter(Boolean);
  const id = url.hostname.toLowerCase().endsWith('youtu.be')
    ? parts[0]
    : url.searchParams.get('v') ??
      (['shorts', 'live', 'embed', 'v'].includes(parts[0]) ? parts[1] : null);
  if (id && VIDEO_ID.test(id)) return id;
  if (url.searchParams.has('list')) {
    throw new UserError('That’s a link to a whole playlist. Open one video and copy its link.');
  }
  throw new UserError('That link doesn’t point to a video.');
}

async function lookUp(videoId) {
  const target = new URL('https://www.youtube.com/oembed');
  target.searchParams.set('format', 'json');
  target.searchParams.set('url', `https://www.youtube.com/watch?v=${videoId}`);
  let res;
  try {
    res = await fetch(target, { signal: AbortSignal.timeout(8_000) });
  } catch {
    throw new UserError('Couldn’t reach YouTube. Try again in a moment.');
  }
  if (res.status === 401 || res.status === 403) {
    throw new UserError('The owner only allows this video on YouTube itself. Try another upload of it.');
  }
  if (res.status === 400 || res.status === 404) {
    throw new UserError('That video doesn’t exist or is private.');
  }
  if (!res.ok) throw new UserError('YouTube didn’t answer properly. Try again in a moment.');
  const info = await res.json();
  return { title: String(info.title || 'Untitled video'), channel: String(info.author_name || '') };
}

// Searching uses the same request as youtube.com's own search page. The official search API needs a
// Google key and stops after about 100 searches a day. This one is undocumented, so it can change
// without warning; pasting links doesn't depend on it.
const SEARCH_FRESH_MS = 10 * 60_000;
const SEARCH_RESULTS = 12;
const searches = new Map(); // query -> { at, results }

async function searchYouTube(query) {
  const key = query.toLowerCase();
  const known = searches.get(key);
  if (known && Date.now() - known.at < SEARCH_FRESH_MS) return known.results;

  let data;
  try {
    const res = await fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        context: { client: { clientName: 'WEB', clientVersion: '2.20261215.01.00', hl: 'en' } },
        query,
        params: 'EgIQAQ==', // videos only
      }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) throw new Error(`YouTube search answered ${res.status}`);
    data = await res.json();
  } catch (err) {
    console.warn(err.message);
    throw new UserError('Search isn’t working right now. You can still paste a YouTube link.');
  }

  const results = findVideos(data).slice(0, SEARCH_RESULTS);
  searches.set(key, { at: Date.now(), results });
  if (searches.size > 200) searches.delete(searches.keys().next().value); // the oldest
  return results;
}

// Picks the videos out of the answer wherever they are, since the layout around them changes.
function findVideos(node, found = []) {
  if (!node || typeof node !== 'object') return found;
  const video = node.videoRenderer;
  if (video && VIDEO_ID.test(video.videoId ?? '') && !found.some((v) => v.videoId === video.videoId)) {
    const text = (part) => part?.simpleText ?? part?.runs?.map((r) => r.text).join('') ?? '';
    const length = text(video.lengthText); // missing for live streams
    found.push({
      videoId: video.videoId,
      title: text(video.title) || 'Untitled video',
      channel: text(video.ownerText),
      length,
      seconds: length ? length.split(':').reduce((sum, part) => sum * 60 + Number(part), 0) : null,
    });
  }
  for (const child of Object.values(node)) findVideos(child, found);
  return found;
}

// ---------- actions ----------

const clean = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function rejectDuplicate(videoId) {
  if (current?.videoId === videoId) throw new UserError('That one is playing right now.');
  if (queue.some((q) => q.videoId === videoId)) throw new UserError('That one is already in the queue.');
}

const lastSearch = new Map(); // clientId -> when

const actions = {
  async search({ query }, who) {
    if (!who.clientId || !(who.host || guests().has(who.clientId))) {
      throw new UserError('Reload the page and try again.');
    }
    const words = clean(query, 100);
    if (words.length < 2) throw new UserError('Type a song or an artist to search for.');
    if (Date.now() - (lastSearch.get(who.clientId) ?? 0) < 1000) throw new UserError('One moment, then search again.');
    lastSearch.set(who.clientId, Date.now());
    return { results: await searchYouTube(words) };
  },

  async add({ link, name, jump }, who) {
    if (!who.clientId) throw new UserError('Reload the page and try again.');
    if (queue.length >= MAX_QUEUE) throw new UserError('The queue is full. Try again after a few songs.');
    const videoId = parseVideoId(link);
    rejectDuplicate(videoId);
    if (jump) checkJump(who);
    const info = await lookUp(videoId);
    rejectDuplicate(videoId); // someone may have added it during the lookup
    if (jump) checkJump(who); // or this guest may have jumped with another song
    const song = {
      id: randomUUID(),
      videoId,
      ...info,
      addedBy: clean(name, 30) || 'Someone',
      clientId: who.clientId,
      addedAt: Date.now(),
    };
    if (jump) {
      // Nobody loses their jump on a song that would play just as soon without it.
      const place = (added) => inPlayOrder([...queue, added]).indexOf(added);
      const now = Date.now();
      if (place({ ...song, jumpedAt: now }) < place(song)) {
        song.jumpedAt = now;
        lastJump.set(who.clientId, now);
      }
    }
    queue.push(song);
    changed();
    return { title: song.title, jumped: Boolean(song.jumpedAt), place: queue.indexOf(song) + 1 }; // 0: on the TV already
  },

  // Guests can take back their own videos; the TV computer can remove any.
  remove({ id }, who) {
    const item = current?.id === id ? current : queue.find((q) => q.id === id);
    if (!item) return {}; // already gone
    if (!who.host && item.clientId !== who.clientId) {
      throw new UserError('Only the person who added it, or the TV computer, can remove it.');
    }
    if (item === current) endSong();
    else {
      queue = queue.filter((q) => q !== item);
      giveBackJump(item);
    }
    changed();
    return {};
  },

  // Naming the song keeps a late tap from counting against the next one.
  voteSkip({ id, vote, name }, who) {
    if (!guests().has(who.clientId)) throw new UserError('Reload the page and try again.');
    if (!current || current.id !== id) return {};
    if (vote) {
      const seconds = Math.ceil(voteWaitMs(who.clientId) / 1000);
      if (seconds) throw new UserError(`You took your vote back. You can vote again in ${seconds} s.`);
      voters().set(who.clientId, clean(name, 30) || 'Someone');
    } else if (voters().delete(who.clientId)) {
      ballot.tookBack.set(who.clientId, Date.now());
    }
    broadcast();
    countVotes();
    return {};
  },

  lateMode({ on }, who) {
    if (!who.host) throw new UserError('Only the computer that runs the party can do that.');
    lateUntil = on ? Date.now() + LATE_LASTS_MS : 0;
    save();
    broadcast();
    countVotes(); // there may already be enough votes
    return {};
  },

  endParty(_, who) {
    if (!who.here) throw new UserError('Only the computer that runs the party can do that.');
    if (!current && !queue.length && !history.length) throw new UserError('There is no party to end.');
    try {
      endParty();
    } catch (err) {
      console.error(err);
      throw new UserError('The party couldn’t be saved, so it wasn’t ended. Is the disk full?');
    }
    return {};
  },

  // One like per guest and song, and it stays: each one sets off a dance on the TV.
  like({ id, name }, who) {
    if (!who.clientId || !(who.host || guests().has(who.clientId))) {
      throw new UserError('Reload the page and try again.');
    }
    if (!current || current.id !== id || likers().has(who.clientId)) return {};
    likers().set(who.clientId, clean(name, 30) || 'Someone');
    broadcast();
    return {};
  },

  async gifs({ query }, who) {
    if (!who.clientId || !(who.host || guests().has(who.clientId))) {
      throw new UserError('Reload the page and try again.');
    }
    const words = clean(String(query ?? '').replace(/[\\/?#%.]+/g, ' '), 60);
    if (!words) throw new UserError('Type what the GIF should be about.');
    if (Date.now() - (lastSearch.get(who.clientId) ?? 0) < 1000) throw new UserError('One moment, then search again.');
    lastSearch.set(who.clientId, Date.now());
    return { results: await searchGifs(words) };
  },

  // gif: the id of a search result, with or without a text
  chat({ text, gif, name }, who) {
    if (!who.clientId || !(who.host || guests().has(who.clientId))) {
      throw new UserError('Reload the page and try again.');
    }
    const message = clean(text, MAX_CHAT_LENGTH);
    const picture = gif ? offeredGifs.get(String(gif)) : null;
    if (gif && !picture) throw new UserError('Search for that GIF again, then send it.');
    if (!message && !picture) throw new UserError('Write something first.');
    if (picture && Date.now() - (lastGif.get(who.clientId) ?? 0) < GIF_AGAIN_AFTER_MS) {
      throw new UserError('One GIF every 10 seconds. Try again in a moment.');
    }
    if (Date.now() - (lastChat.get(who.clientId) ?? 0) < CHAT_AGAIN_AFTER_MS) {
      throw new UserError('One moment, then send the next one.');
    }
    if (!tellTv('chat', { name: clean(name, 30) || 'Someone', text: message, gif: picture })) {
      throw new UserError('The TV isn’t connected right now. Try again in a moment.');
    }
    lastChat.set(who.clientId, Date.now());
    if (picture) lastGif.set(who.clientId, Date.now());
    return {};
  },

  suggest({ text, name }, who) {
    if (!who.clientId || !(who.host || guests().has(who.clientId))) {
      throw new UserError('Reload the page and try again.');
    }
    const plain = (value, max) => clean(String(value ?? '').replace(/\p{Cc}/gu, ' '), max);
    const idea = plain(text, MAX_SUGGESTION_LENGTH);
    if (!idea) throw new UserError('Write something first.');
    if (Date.now() - (lastSuggestion.get(who.clientId) ?? 0) < SUGGEST_AGAIN_AFTER_MS) {
      throw new UserError('One moment, then send the next one.');
    }
    saveSuggestion(plain(name, 30).replaceAll('|', '/') || 'Someone', idea);
    lastSuggestion.set(who.clientId, Date.now());
    return {};
  },

  react({ taps }, who) {
    if (!who.clientId || !(who.host || guests().has(who.clientId))) {
      throw new UserError('Reload the page and try again.');
    }
    const valid = Object.entries(taps ?? {}).filter(([emoji, n]) => EMOJI.test(emoji) && Number.isInteger(n) && n > 0);
    if (valid.length) addReactions(valid.slice(0, 20));
    return {};
  },

  // Anyone who is already on the wifi can show it to someone who isn't, and put it away again.
  showWifi({ show, tvId: sender }, who) {
    const fromTv = Boolean(tvId) && sender === tvId;
    if (!fromTv && !(who.clientId && (who.host || guests().has(who.clientId)))) {
      throw new UserError('Reload the page and try again.');
    }
    if (!wifi()) throw new UserError('The wifi details haven’t been set up.');
    const shown = wifiShownUntil > Date.now();
    if (Boolean(show) === shown) return {};
    if (show && !fromTv) {
      if (![...listeners].some((l) => l.tvId && l.tvId === tvId)) {
        throw new UserError('The TV isn’t connected right now. Try again in a moment.');
      }
      if (Date.now() - (lastWifi.get(who.clientId) ?? 0) < SHOW_WIFI_AGAIN_AFTER_MS) {
        throw new UserError('One moment, then try again.');
      }
      lastWifi.set(who.clientId, Date.now());
    }
    showWifi(Boolean(show));
    return {};
  },

  // Any computer on the wifi can be the TV, but only one at a time: two players would
  // fight over the queue. Taking over from a running one has to be asked for.
  startTv({ tvId: id, takeOver }) {
    const wanted = clean(id, 64);
    if (!wanted) throw new UserError('Reload the page and try again.');
    const running = [...listeners].some((l) => l.tvId && l.tvId === tvId);
    if (running && tvId !== wanted && !takeOver) return { busy: true };
    tvId = wanted;
    changed();
    return { busy: false };
  },

  progress({ id, position, duration, live, playing, tvId: sender }) {
    if (!tvId || sender !== tvId) throw new UserError('Only the TV can do that.');
    if (current?.id !== id || !(position >= 0) || !(duration >= 0)) return {};
    current.heard = true;
    playback = {
      songId: id,
      position: Number(position),
      duration: Number(duration),
      live: Boolean(live),
      playing: Boolean(playing),
      at: Date.now(),
    };
    broadcast();
    return {};
  },

  // Sent by the TV when a video ends or fails. Naming the video makes repeats harmless.
  finished({ id, failed, tvId: sender }) {
    if (!tvId || sender !== tvId) throw new UserError('Only the TV can do that.');
    if (current?.id !== id) return {};
    if (failed) {
      notify(`Skipped “${current.title}”: YouTube wouldn’t play it here.`);
      giveBackJump(current);
      current = null; // nobody saw it, so it isn't in the running for an award
    } else {
      endSong();
    }
    changed();
    return {};
  },
};

// ---------- http ----------

const isLoopback = (addr = '') => addr === '::1' || /^(::ffff:)?127\./.test(addr);
const realIp = (req) => req.headers['x-real-ip'] || req.socket.remoteAddress;

// This computer also when it uses tv.local or its number address, as anyone would type them.
const isThisComputer = (addr = '') =>
  isLoopback(addr) || Object.values(os.networkInterfaces()).flat().some((a) => a.address === addr.replace(/^::ffff:/, ''));

const pages = {
  [`${BASE_PATH}/`]: 'index.html',
  [`${BASE_PATH}/tv`]: 'tv.html',
  [`${BASE_PATH}/tv-app.js`]: 'tv-app.js',
  [`${BASE_PATH}/awards`]: 'awards.html',
  [`${BASE_PATH}/parties`]: 'parties.html',
};

function reply(res, status, body, type = 'application/json') {
  res.writeHead(status, {
    'Content-Type': `${type}; charset=utf-8`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

async function readJson(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 10_000) throw new UserError('That’s too much text.');
  }
  try {
    const data = JSON.parse(body);
    if (data && typeof data === 'object') return data;
  } catch {}
  throw new UserError('Bad request.');
}

// Not every computer can look up .local names, and the server can't tell which. So /tv on the numeric
// address tries the names from that computer and moves on to the first one that answers. The second is a
// public service that turns a name with an address in it into that address; it needs internet, as YouTube does.
function findNamePage(ip) {
  const names = [joinName(), `http://${ip.replaceAll('.', '-')}.sslip.io${portSuffix()}`].filter(Boolean);
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>TV queue: player</title>
<style>body { display: grid; place-content: center; min-height: 90vh; background: #111; color: #eee; font: 24px/1.5 system-ui, sans-serif; text-align: center; }</style>
</head><body><p id="note">Opening the TV page…</p>
<script>
  // A picture, because browsers don't let a page read anything else from another address
  const answers = (name) => new Promise((done) => {
    const picture = new Image();
    picture.onload = () => done(true);
    picture.onerror = () => done(false);
    setTimeout(done, 4000, false);
    picture.src = name + '/qr.svg?' + Date.now();
  });
  (async () => {
    for (const name of ${JSON.stringify(names)}) {
      if (await answers(name)) return location.replace(name + '/tv');
    }
    document.getElementById('note').textContent = 'This computer can’t open the TV page. Check that it has internet, then reload.';
  })();
</script></body></html>`;
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://local');
  const host = isLoopback(realIp(req));
  const here = isThisComputer(realIp(req));
  try {
    // For everyone else these addresses don't exist.
    const onlyHere = new RegExp(`^${BASE_PATH}/(api/)?parties(/|$)`).test(url.pathname) || url.searchParams.has('party');
    if (onlyHere && !here) return reply(res, 404, 'Not found', 'text/plain');

    if (req.method === 'GET' && pages[url.pathname]) {
      // YouTube refuses most music videos on pages opened by a numeric address, so play from a name.
      const numeric = /^(\d+(?:\.\d+){3})(?::|$)/.exec(req.headers.host ?? '');
      if (url.pathname === `${BASE_PATH}/tv` && numeric) {
        if (host) {
          res.writeHead(302, { Location: `http://localhost:${PORT}${BASE_PATH}/tv`, 'Cache-Control': 'no-store' });
          return res.end();
        }
        return reply(res, 200, findNamePage(numeric[1]), 'text/html');
      }
      const file = pages[url.pathname];
      const type = file.endsWith('.js') ? 'text/javascript' : 'text/html';
      let content = fs.readFileSync(path.join(ROOT, 'public', file), 'utf8');
      if (type === 'text/html') {
        content = content.replace('<head>', `<head>\n<script>const BASE_PATH=${JSON.stringify(BASE_PATH)};</script>`);
      }
      return reply(res, 200, content, type);
    }

    if (req.method === 'GET' && (url.pathname === `${BASE_PATH}/qr.svg` || url.pathname === `${BASE_PATH}/wifi.svg`)) {
      const network = wifi();
      const target = url.pathname === '/qr.svg' ? joinUrl() : network && wifiQrText(network);
      if (!target) return reply(res, 404, 'Not available', 'text/plain');
      const qr = qrcode(0, 'M');
      qr.addData(target);
      qr.make();
      return reply(res, 200, qr.createSvgTag({ cellSize: 8, margin: 32, scalable: true }), 'image/svg+xml');
    }

    // For the guests’ page: what has been on tonight, latest first
    if (req.method === 'GET' && url.pathname === `${BASE_PATH}/api/history`) {
      const songs = latestParty(history).slice(-200).reverse();
      return reply(res, 200, {
        songs: songs.map(({ videoId, title, addedBy, votedOff, at, likers }) => (
          { videoId, title, addedBy, votedOff, at, likes: likers.length }
        )),
      });
    }

    // ?party= is for an earlier one. Without it: this party, or the latest one until the next begins.
    if (req.method === 'GET' && url.pathname === `${BASE_PATH}/api/awards`) {
      const id = url.searchParams.get('party');
      const plays = playsSoFar();
      if (id || plays.length) return reply(res, 200, pickAwards(id ? playsOf(PARTIES_FOLDER, id) ?? [] : plays));
      const [latest] = listParties(PARTIES_FOLDER);
      return reply(res, 200, pickAwards(latest ? playsOf(PARTIES_FOLDER, latest.id) : []));
    }

    if (req.method === 'GET' && url.pathname === `${BASE_PATH}/api/parties`) {
      const plays = playsSoFar();
      const waiting = queue.length + (current && !current.heard ? 1 : 0);
      return reply(res, 200, {
        now: plays.length || waiting ? { waiting, ...(plays.length && summary(plays)) } : null,
        parties: listParties(PARTIES_FOLDER),
      });
    }

    if (req.method === 'GET' && url.pathname.startsWith(`${BASE_PATH}/api/parties/`)) {
      const party = showParty(PARTIES_FOLDER, url.pathname.slice(`${BASE_PATH}/api/parties/`.length));
      return party ? reply(res, 200, party) : reply(res, 404, { error: "That party isn’t here any more." });
    }

    if (req.method === 'GET' && url.pathname === `${BASE_PATH}/api/events`) {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive',
      });
      const listener = {
        res,
        host,
        address: req.socket.remoteAddress.replace(/^::ffff:/, ''),
        clientId: clean(url.searchParams.get('client'), 64),
        tvId: clean(url.searchParams.get('tv'), 64),
      };
      listeners.add(listener);
      if (listener.clientId && !host) addresses.set(listener.clientId, listener.address);
      res.on('close', () => {
        listeners.delete(listener);
        if (listener.clientId && !host) lastSeen.set(listener.clientId, Date.now());
      });
      send(listener, 'state', viewFor(listener));
      return countVotes();
    }

    const apiPrefix = `${BASE_PATH}/api/`;
    const action = url.pathname.startsWith(apiPrefix) && url.pathname.slice(apiPrefix.length);
    if (req.method === 'POST' && action && Object.hasOwn(actions, action)) {
      // Requiring JSON stops other websites from posting here through a guest's browser.
      if (!req.headers['content-type']?.startsWith('application/json')) {
        return reply(res, 415, { error: 'Bad request.' });
      }
      const body = await readJson(req);
      return reply(res, 200, await actions[action](body, { host, here, clientId: clean(body.clientId, 64) }));
    }

    return reply(res, 404, 'Not found', 'text/plain');
  } catch (err) {
    if (err instanceof UserError) return reply(res, 400, { error: err.message });
    console.error(err);
    if (!res.headersSent) reply(res, 500, { error: 'Something broke on the TV computer. Try again.' });
  }
}

const server = http.createServer(handle);

server.on('error', (err) => {
  if (err.code !== 'EADDRINUSE') throw err;
  console.error(`Port ${PORT} is already in use. Start with another one, e.g. PORT=8090 npm start`);
  process.exit(1);
});

// A sleeping Mac stops the party, so keep it awake for as long as this process lives. The screen may
// still turn off, and closing the lid still puts the Mac to sleep.
function stayAwake() {
  if (process.platform !== 'darwin') return;
  spawn('caffeinate', ['-i', '-w', String(process.pid)], { stdio: 'ignore' })
    .on('error', () => console.warn('  Couldn’t keep this Mac awake. Turn off automatic sleep in System Settings.'))
    .unref();
}

function ready() {
  console.log(`
  Guests:  ${joinUrl() ?? 'no wifi address found, connect this computer to the network'}
  TV:      the same address with /tv, on the computer connected to the TV
           (http://localhost:${PORT}${BASE_PATH}/tv if that is this one)
`);
  announce(lanAddress());
  stayAwake();
}

server.listen(PORT, () => {
  if (PORT === 80) {
    onPort80 = true;
    return ready();
  }
  const short = http.createServer(handle);
  short.on('error', ready); // taken or not permitted: carry on with the port number
  short.listen(80, () => {
    onPort80 = true;
    ready();
  });
});
