// Picks the winners for /awards from the songs that have been on the TV.
//
// plays: oldest first, [{ videoId, title, addedBy, clientId, votedOff, at, playedS, likers, voters, emojis }],
// where likers and voters are [clientId, name] pairs and emojis are [emoji, count] pairs (missing for
// songs from before they were counted). People are told apart by clientId, since
// they change their names during the night; the latest name is shown.

const NEW_PARTY_AFTER_MS = 8 * 60 * 60_000; // a break this long starts the awards over

const some = (count, one, many = `${one}s`) => `${count.toLocaleString('en-GB')} ${count === 1 ? one : many}`;
const emojiCount = ({ emojis = [] }) => emojis.reduce((sum, [, count]) => sum + count, 0);
const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

function sinceLastBreak(plays) {
  let first = plays.length - 1;
  while (first > 0 && plays[first].at - plays[first - 1].at < NEW_PARTY_AFTER_MS) first--;
  return plays.slice(Math.max(first, 0));
}

export function pickAwards(allPlays) {
  const plays = sinceLastBreak(allPlays);

  const names = new Map();
  for (const { clientId, addedBy, likers, voters } of plays) {
    for (const [id, name] of [[clientId, addedBy], ...likers, ...voters]) names.set(id, name);
  }

  // Everyone who shares the top spot wins. ids(play) gives a person once per point.
  function topPeople(ids) {
    const points = new Map();
    for (const id of plays.flatMap(ids)) points.set(id, (points.get(id) ?? 0) + 1);
    const best = Math.max(0, ...points.values());
    const winners = [...points].filter(([, count]) => count === best).map(([id]) => ({ name: names.get(id) }));
    return { best, winners };
  }

  function topSongs(songs, score) {
    const best = Math.max(...songs.map(score));
    const winners = songs.filter((play) => score(play) === best);
    return { best, winners: winners.map(({ videoId, title, addedBy }) => ({ videoId, title, addedBy })), plays: winners };
  }

  const ids = (pairs) => pairs.map(([id]) => id);
  const awards = [];
  const give = (name, about, mood, { best, winners }, result, extra = {}) => {
    if (winners.length) awards.push({ name, about, mood, winners, result: result(best), ...extra });
  };

  // In the order they are revealed, the big ones last.
  give('Queue hog', 'Most songs on the TV', 'confetti',
    topPeople((play) => [play.clientId]), (n) => some(n, 'song'));
  give('Banana machine', 'Gave the most likes', 'bananas',
    topPeople((play) => ids(play.likers)), (n) => `${some(n, 'like')} given`);
  give('Tomato cannon', 'Voted to skip the most', 'tomatoes',
    topPeople((play) => ids(play.voters)), (n) => some(n, 'vote to skip', 'votes to skip'));
  give('Fastest boo', 'Voted off the quickest', 'tomatoes',
    topSongs(plays.filter((play) => play.votedOff && play.playedS !== null), (play) => -Math.floor(play.playedS)),
    (n) => `Gone after ${clock(-n)}`);
  give('Tomato magnet', 'Got the most songs voted off', 'tomatoes',
    topPeople((play) => (play.votedOff ? [play.clientId] : [])), (n) => `${some(n, 'song')} voted off`);
  const loudest = topSongs(plays.filter(emojiCount), emojiCount);
  give('Emoji storm', 'The song that got the most emojis', 'emojis', loudest, (n) => some(n, 'emoji'), {
    emojis: [...(loudest.plays[0]?.emojis ?? [])].sort((a, b) => b[1] - a[1]).slice(0, 6),
  });
  give('DJ of the night', 'Got the most likes from others', 'bananas',
    topPeople((play) => ids(play.likers).filter((id) => id !== play.clientId).map(() => play.clientId)),
    (n) => some(n, 'like'));
  give('Song of the night', 'The most liked song', 'everything',
    topSongs(plays.filter((play) => play.likers.length), (play) => play.likers.length), (n) => some(n, 'like'));

  const sum = (of) => plays.reduce((total, play) => total + of(play), 0);
  return {
    totals: {
      songs: plays.length,
      likes: sum((play) => play.likers.length),
      votes: sum((play) => play.voters.length),
      emojis: sum(emojiCount),
      votedOff: sum((play) => (play.votedOff ? 1 : 0)),
      minutes: Math.round(sum((play) => play.playedS ?? 0) / 60),
    },
    awards,
  };
}
