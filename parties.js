// Past parties, for /parties. Each is a file in the parties folder, written when the host ends the party.
import fs from 'node:fs';
import path from 'node:path';
import { NEW_PARTY_AFTER_MS, emojiCount, latestNames, pickAwards, splitParties } from './awards.js';

const ID = /^\d{4}-\d{2}-\d{2}-\d{4}(-\d+)?$/; // when it began: 2026-12-31-2015

const startOf = (plays) => plays[0].at - (plays[0].playedS ?? 0) * 1000;
// What was left in the queue may have played the next day; the party was over before that.
const endOf = (plays) => plays.find((play, i) => !(plays[i + 1]?.at - play.at < NEW_PARTY_AFTER_MS)).at;

export const summary = (plays) => ({ startedAt: startOf(plays), endedAt: endOf(plays), totals: pickAwards(plays).totals });

// plays: see awards.js. unplayed: the songs still waiting when the party ended.
export function keepParties(folder, plays, unplayed) {
  const parties = splitParties(plays);
  if (!parties.length) return;
  fs.mkdirSync(folder, { recursive: true });
  parties.forEach((party, i) => {
    const content = JSON.stringify({ plays: party, unplayed: i === parties.length - 1 ? unplayed : [] }, null, 2);
    const began = new Date(startOf(party)).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' });
    const name = began.replace(' ', '-').replace(':', '');
    for (let n = 1; ; n++) {
      try {
        fs.writeFileSync(path.join(folder, `${name}${n > 1 ? `-${n}` : ''}.json`), content, { flag: 'wx' }); // never over another one
        return;
      } catch (err) {
        if (err.code !== 'EEXIST') throw err;
      }
    }
  });
}

function read(folder, id) {
  if (!ID.test(id)) return null;
  try {
    const party = JSON.parse(fs.readFileSync(path.join(folder, `${id}.json`), 'utf8'));
    return party.plays?.length ? party : null;
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn(`Ignoring unreadable party ${id}: ${err.message}`);
    return null;
  }
}

// The latest first.
export function listParties(folder) {
  let files = [];
  try {
    files = fs.readdirSync(folder);
  } catch { /* none yet */ }
  return files
    .filter((file) => file.endsWith('.json'))
    .map((file) => file.slice(0, -5))
    .flatMap((id) => {
      const party = read(folder, id);
      return party ? [{ id, ...summary(party.plays) }] : [];
    })
    .sort((a, b) => b.startedAt - a.startedAt);
}

export const playsOf = (folder, id) => read(folder, id)?.plays ?? null;

export function showParty(folder, id) {
  const party = read(folder, id);
  if (!party) return null;
  const { plays, unplayed = [] } = party;
  return {
    id,
    ...summary(plays),
    awards: pickAwards(plays).awards,
    guests: guestStats(plays),
    songs: plays.map((play) => ({
      videoId: play.videoId,
      title: play.title,
      addedBy: play.addedBy,
      at: play.at - (play.playedS ?? 0) * 1000,
      votedOff: play.votedOff,
      likes: play.likers.length,
      votes: play.voters.length,
      emojis: emojiCount(play),
    })),
    unplayed: unplayed.map(({ videoId, title, addedBy }) => ({ videoId, title, addedBy })),
  };
}

// Everyone who added, liked or voted. Likes for one's own songs don't count as received, as in the awards.
function guestStats(plays) {
  const guests = new Map();
  for (const [id, name] of latestNames(plays)) guests.set(id, { name, songs: 0, likes: 0, gaveLikes: 0, votes: 0, votedOff: 0 });
  for (const { clientId, likers, voters, votedOff } of plays) {
    const adder = guests.get(clientId);
    adder.songs++;
    adder.likes += likers.filter(([id]) => id !== clientId).length;
    if (votedOff) adder.votedOff++;
    for (const [id] of likers) guests.get(id).gaveLikes++;
    for (const [id] of voters) guests.get(id).votes++;
  }
  return [...guests.values()].sort((a, b) => b.songs - a.songs || b.likes - a.likes || b.gaveLikes - a.gaveLikes);
}
