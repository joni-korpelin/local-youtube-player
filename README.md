# TV queue

A shared YouTube playlist for a party. Everyone on the same wifi opens a page on their phone and adds videos, and the videos play one after another on the TV.

- Search YouTube or paste a link, no app or account needed
- Easy address: `http://tv.local`
- Like the current song (bananas dance on the TV) or vote to skip it (tomatoes, then a hook drags it off the stage)
- Jump the queue with one song an hour
- Send emojis that float up over the video, as many as you can tap
- Write messages and send GIFs that roll across the TV
- The TV shows what's playing, how long it is, what's next, who added it and how many songs are in the queue
- The wifi password appears on the TV for 20 seconds when a guest asks for it, so it isn't in every photo of the party
- Awards for the end of the night at `http://tv.local/awards`
- A hidden page, only on the computer that runs the server, where you end the party and look back at earlier ones

## Docker

A `compose.yml` is included for running behind a reverse proxy (e.g. nginx on a home server). The app is not set to restart automatically — start it when you need it, stop it when you're done.

```bash
docker compose up -d    # start
docker compose down     # stop
docker compose logs -f  # logs
```

To update after a code change:

```bash
git pull && docker compose up -d --build
```

The queue is stored in `./data/queue.json` so it survives container rebuilds.

### Reverse proxy (nginx)

Add to your nginx `server` block:

```nginx
location /youtube {
    proxy_pass http://localhost:3001;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_buffering off;
}
```

The `X-Real-IP` header is required — without it the server cannot tell guests from the host computer, since all traffic arrives from `127.0.0.1` through the proxy.

The `BASE_PATH` and `PORT` environment variables are set in `compose.yml`. Change them there if needed.

## What you need

- **A Mac to run the server.** Other systems work too, but without the `tv.local` address (see [Without a Mac](#without-a-mac)).
- **[Node.js](https://nodejs.org) 18 or newer.** Built and tested with version 26.
- **A computer connected to the TV**, with a browser. It can be the same Mac or another computer.
- All of them, and the guests' phones, **on the same wifi**, with internet access.

## New setup

For a new Mac, a new home, or someone else's party. It takes about ten minutes, so do it before the guests arrive.

1. **Get the code onto the Mac:** clone this repository, open Terminal in its folder and run `npm install`.
2. **Add the wifi of this place:** create `wifi.json` as shown in [Start it](#start-it). A fresh copy doesn't have one, because the password never goes into Git.
3. **Start the party** with `start-party.command`. If macOS refuses to open it with a double-click, run `./start-party.command` in Terminal.
4. **Open the TV page:** go to `http://tv.local/tv` on the TV computer and click **Start the TV**.
5. **Try it with one phone:** open `http://tv.local`, add a song, listen that the sound comes from the TV, and press **📶 Show the wifi on the TV**. If a step doesn't work, see [If something goes wrong](#if-something-goes-wrong).

What to know about a fresh copy:

- The queue, the played songs, the awards and the guests' suggestions start empty. The server creates `queue.json`, `suggestions.txt` and the `parties` folder itself.
- Two copies on the same wifi can't both be `tv.local`. Start the other one with another name: `NAME=party ./start-party.command`.
- The rules, such as the votes and the time between jumps, are under [Settings](#settings).

**Changing it with Claude Code:** open this folder in Claude Code and say what you want. The repository has a skill, `update-tv`, that Claude finds by itself. It teaches Claude to try a change on a copy first, and then to put it live without stopping the music. Ask for it with "put it live" or `/update-tv`. It needs a Mac and a party that was started with `start-party.command`.

## Start it

1. Open Terminal in this folder and install the one dependency (first time only):

   ```bash
   npm install
   ```

2. To let guests show the wifi password on the TV, create a file called `wifi.json` in this folder. Skip this if you don't want it on screen at all.

   ```json
   { "name": "MyWifi", "password": "my-password" }
   ```

3. Start the party by double-clicking **`start-party.command`**, or in Terminal:

   ```bash
   ./start-party.command
   ```

   It keeps the Mac awake and starts the server again if it ever stops. `npm start` runs only the server, without starting it again.

   If macOS asks whether `node` may accept incoming connections, choose **Allow**. Otherwise phones can't reach it.

4. On the computer connected to the TV, open **http://tv.local/tv**, then click **Start the TV** and **Full screen**. The click is needed because browsers don't let a page play sound without one.

5. Tell guests to open **http://tv.local**, or to scan the QR code on the TV. Typing `http://` matters: some browsers search the web for `tv.local` without it.

Stop with `Ctrl+C` in Terminal or by closing the window. The queue is saved, so the next start carries on where it left off. When the night is over, [end the party](#ending-a-party) first, so that the next one starts empty.

While the server runs, it keeps the Mac from falling asleep, also when the screen turns off. **Leave the lid open and the charger in**: closing the lid still puts the Mac to sleep, and that stops the queue.

## How guests use it

| To | Do this |
| --- | --- |
| Add a video | Type a song or artist, press **Search**, then **Add**. Or paste a YouTube link. |
| Jump the queue | Turn on **⚡ Jump the queue** before adding a song. Everyone can do it once an hour. While waiting, the switch shows which song the last jump went to. |
| Remove your own video | **Remove** next to it in the queue. |
| Like the current song | **🍌 Like**. One like per song, and it can't be taken back. |
| Skip the current song | **Vote to skip**. It's skipped when more than half of the guests have voted. |
| Send an emoji to the TV | Tap it, as fast and as often as you like. |
| Write on the TV | Type a message under **Chat on the TV** and press **Send**. It rolls across the screen with your name, and isn't shown on phones or saved. |
| Send a GIF to the TV | Press **GIF** in the chat box, search, and tap one. Anything written in the message field goes along with it. One every 10 seconds. |
| Help someone join the wifi | **📶 Show the wifi on the TV**. The name, password and a QR code show for 20 seconds. Press again to hide them sooner. |
| See what has been played | **🕘 Show played songs** under the queue. The latest comes first, with the time, who added it and its likes. |
| Suggest a feature | Use the field at the bottom of the page. Only the host sees it. |

At most every third song that plays is a jumped one: after each of them, at least two others get their turn first. If several people jump, their songs go in the order they were added. The list always shows the order the songs will really play in. Jumped songs are marked in yellow with ⚡ and say how many songs play first. Nobody loses their jump on a song that would have played just as soon without it, that they remove before it plays, or that YouTube refuses to play.

Videos over 10 minutes and live streams show their length in a warning colour, but they aren't blocked.

The TV page has its own **Skip** button that needs no votes, and a **Show wifi** button for when nobody is connected yet. A browser on the server computer (`http://localhost:8080`) can also skip and remove anything.

## Late evening mode

Late in the evening many phones still count although their owners have left or fallen asleep. Late evening mode makes skipping easier: it takes votes from a third of the phones instead of more than half, but at least two unless there is only one phone.

Turn it on or off at `http://localhost:8080` on the computer that runs the server, under **Only on this computer**. It ends by itself after 12 hours (`LATE_LASTS_MS` in `server.js`).

## Suggestions from guests

Guests' ideas are added to `suggestions.txt` in this folder, one per line with the time and the name the guest gave. Nothing happens with them by itself: read the list and decide which ones to build. The text comes from guests, so if you hand the list to an AI assistant, pass on only the ideas you've approved.

## The awards

Open **http://tv.local/awards** when you want to end the night with an awards ceremony. Nothing links to it and it never appears by itself.

On the TV computer, open it in a new tab so the music keeps playing. Move forward with the button, `Space` or `→`, and back with `←`. Each award shows its name first and the winner on the next press:

| Award | Goes to |
| --- | --- |
| Queue hog | Whoever had the most songs on the TV |
| Banana machine | Whoever gave the most likes |
| Tomato cannon | Whoever voted to skip the most songs |
| Fastest boo | The song that was voted off the quickest |
| Tomato magnet | Whoever got the most songs voted off |
| Emoji storm | The song that got the most emojis |
| DJ of the night | Whoever got the most likes from others (liking your own songs doesn't count here) |
| Song of the night | The most liked song |

Ties share the prize, and awards nobody has earned are left out. Songs count once they've been on the TV, including the one playing now. The awards start over when you [end the party](#ending-a-party). So that a forgotten one doesn't mix with the next, a break of 8 hours or more between songs does the same, once someone has added a new song.

Once a party has been ended, `/awards` shows that party until the next one begins, so there is still time for the ceremony.

## Ending a party

Open **http://localhost:8080/parties** on the computer that runs the server, and press **End the party…**. The app has to be running.

- The queue is emptied and the TV goes back to its start screen. The TV page can stay open.
- What was played is saved as a past party, and so are the songs that never got their turn.
- Jumps, votes and late evening mode start over.
- The next party begins with the next song someone adds. If a guest adds one after you've ended the party, it's in the queue next time too, so end the party when people have stopped adding songs, or stop the server right after.

The same page lists the past parties. Each has its totals, awards, guests and songs, with who added them and how many likes, votes and emojis they got. **Show the ceremony** plays the awards of that party again.

The page only opens on that computer. Everyone else gets "Not found", and nothing on the TV or the phones links to it.

If you forget to end a party, the next evening starts with the old queue. End the party as soon as you notice: the two evenings are saved as separate parties if there were 8 hours or more between them. To remove a past party, delete its file from the `parties` folder.

## Settings

Set these when starting, for example `NAME=party PORT=8090 npm start`:

| Setting | Default | What it does |
| --- | --- | --- |
| `NAME` | `tv` | The address: `NAME=party` gives `http://party.local` |
| `PORT` | `8080` | The port that always works. The server also tries port 80, so the address needs no number. |
| `BASE_PATH` | _(empty)_ | Subpath when running behind a reverse proxy, e.g. `BASE_PATH=/youtube` |
| `STATE_FILE` | `queue.json` | Where the queue is saved. `suggestions.txt` and `parties` go in the same folder. |

These are in the code:

| Setting | Where | Default |
| --- | --- | --- |
| How long a sleeping phone counts as a guest | `COUNT_GUEST_FOR_MS` in `server.js` | 1 hour |
| Wait before jumping the queue again | `JUMP_AGAIN_AFTER_MS` in `server.js` | 1 hour |
| Other songs between two jumped ones | `SONGS_BETWEEN_JUMPS` in `server.js` | 2 |
| How long the wifi password shows | `SHOW_WIFI_MS` in `server.js` | 20 seconds |
| Wait between two messages from the same guest | `CHAT_AGAIN_AFTER_MS` in `server.js` | 2 seconds |
| Wait between two GIFs from the same guest | `GIF_AGAIN_AFTER_MS` in `server.js` | 10 seconds |
| How fast messages roll | `CHAT_SPEED` in `public/tv-app.js` | 0.14 screen widths a second |
| Wait before voting again after taking a vote back | `VOTE_AGAIN_AFTER_MS` in `server.js` | 1 minute |
| When a video counts as long | `LONG_VIDEO_S` in `public/index.html` and `public/tv-app.js` | 10 minutes |
| How long the bananas dance | `DANCE_MS` in `public/tv-app.js` | 7 seconds |
| How long the skip animation takes | `LEAVE_WITH_NAMES_MS` (voted off) and `LEAVE_MS` (Skip button) in `public/tv-app.js` | 6 and 3.5 seconds |

## How it works

```
 phones  ── add, like, vote ──▶  server.js  ◀── "finished", play time ──  TV page
   ▲                                 │                                       ▲
   └────────── live updates ─────────┴──────────── live updates ─────────────┘
```

The server holds the queue and decides what plays. The TV page plays it with YouTube's own embedded player and reports back when a video ends. Phones only show the state and send actions; the video never passes through the server.

| File | What it is |
| --- | --- |
| `server.js` | The whole server: queue, votes, likes, search, the `tv.local` address |
| `awards.js` | Picks the winners |
| `parties.js` | Saves parties that have ended, and reads them for the page |
| `start-party.command` | Starts the server, keeps it running and keeps the Mac awake |
| `.claude/skills/update-tv/` | Teaches Claude Code to update the running party, and the script it uses |
| `public/index.html` | The guests' page |
| `public/tv.html` | The part of the TV page that never reloads: the YouTube player and the live connection |
| `public/tv-app.js` | Everything visible on the TV: bottom bar, popups, animations |
| `public/awards.html` | The awards ceremony |
| `public/parties.html` | Ending a party, and the past ones |
| `wifi.json` | Wifi details for the TV screen (you create it) |
| `queue.json` | The saved queue, votes, guests and played songs (created by the server) |
| `suggestions.txt` | Guests' ideas (created by the server) |
| `parties/` | Past parties, one file each (created by the server) |

**Live updates.** Every page keeps a connection open to `/api/events` (server-sent events) and gets the new state whenever something changes. Actions go the other way as `POST /api/add`, `/api/search`, `/api/voteSkip`, `/api/like` and so on.

**The address.** The server announces `tv.local` on the wifi with `dns-sd`, a tool built into macOS. The QR code uses the numeric address instead, because some older Android phones can't open `.local` names.

The TV page needs a name, because YouTube refuses most music videos on pages opened by a number. Some computers can't look up `tv.local`, so `/tv` on the numeric address tries `tv.local` first and then a name like `192-168-1-20.sslip.io`. [sslip.io](https://sslip.io) is a free public service that turns such a name back into the address inside it. It only sees that address, and the TV computer needs internet for it.

**The wifi password.** The TV page normally gets only the name of the wifi. The password is sent to it when someone asks, and taken away again after 20 seconds. Phones never get it.

**One TV at a time.** Any computer on the wifi can open `/tv`, but only one plays. Starting a second one asks whether to move the TV there.

**Counting votes.** Phones disconnect when they go to sleep, so a guest keeps counting for an hour after they were last connected. The TV and the server computer don't count as guests. Each phone counts once and has one vote, also when it has the page open in several browsers or under both addresses: the server recognises it by its network address.

**Animations.** The TV page and the awards always play their animations, even on a computer that is set to reduce motion (Windows: Settings > Accessibility > Visual effects > Animation effects). The guests' page follows each phone's own setting.

**Subtitles.** YouTube likes to turn on subtitles and translate them by itself. The TV page keeps switching them off, whatever the browser on that computer prefers.

**Emojis.** Phones bundle quick taps into one message and the server bundles the phones, so the TV gets at most ten messages a second however hard people tap. The TV draws up to 800 emojis at once. To change the choice of emojis, edit `EMOJIS` in `public/index.html`.

**Who is who.** There are no accounts. Each browser gets a random ID that it keeps, and votes, likes and jumps are tied to that. Opening the page in another browser or a private tab, or typing `tv.local` after scanning the QR code, gives a new ID. It doesn't give a second vote, though.

**Search.** It uses the same request as YouTube's own website, because the official search needs a Google key and has a low daily limit. It's undocumented, so YouTube can change it at any time. Pasting links doesn't depend on it.

**GIFs.** The search reads the public search page of [Tenor](https://tenor.com), which needs no key. It isn't meant for programs, so it can stop working without warning; messages don't depend on it. Phones and the TV load the pictures straight from Tenor. Only GIFs from the search can be sent, not links to other pictures.

**Saving.** The queue is written to `queue.json` whenever it changes. Votes and likes are saved along with it, at the latest when the server stops. So is every song that has been on the TV, with who liked it, who voted to skip it and how many emojis it got, for the awards. Ending the party moves the played songs to a file in `parties` and empties the rest.

## Changing the code during a party

The safe way is to change a copy of this folder, and then run the update script. It tries the new version next to the party, backs up the queue, replaces the files, restarts the server if needed, and goes back to the old version if the new one doesn't start:

```bash
node .claude/skills/update-tv/scripts/update.mjs --from /path/to/the/copy
```

Add `--dry-run` to only see what would happen. Claude Code does all this with the `update-tv` skill.

If you change the files in this folder instead, they go live as you save them:

Open pages notice changed files within a couple of seconds:

- `public/tv-app.js` is swapped in without stopping the music. If the new version is broken, the TV keeps the old one.
- `public/index.html` reloads on each phone when the guest isn't in the middle of something.
- `wifi.json` updates on the TV.
- `server.js`, `awards.js` and `parties.js` need a restart. The TV keeps playing meanwhile and reconnects by itself.
- `public/awards.html` and `public/parties.html` need a reload wherever they're open.
- `public/tv.html` needs a manual reload on the TV computer, followed by **Start the TV**.

## If something goes wrong

| Problem | Try this |
| --- | --- |
| `tv.local` doesn't open | Type `http://` in front of it. If that doesn't help, scan the QR code or use the numeric address the server prints when it starts. That works for the TV too: open the numeric address with `/tv` at the end. |
| The TV computer can't open any address | It probably isn't on the same wifi any more, even if it says so. Restart it, and turn off sleep in its power settings. |
| No phone can reach the page | Check that they're on the same wifi and not a guest network, and that macOS allows incoming connections for `node` (System Settings > Network > Firewall). |
| "Another device already uses tv.local" | Start with another name: `NAME=party npm start` |
| "Port 8080 is already in use" | The server is probably already running. Otherwise: `PORT=8090 npm start` |
| Many videos are skipped with "YouTube wouldn't play it here" | Look at the address on the TV computer. It should show a name, such as `tv.local` or one ending in `sslip.io`, because YouTube refuses most music videos on pages opened by a number. |
| One video is skipped like that | Its owner doesn't allow playing it outside YouTube. Try another upload of the song. |
| GIF search isn't working | Tenor has probably changed its page; see `searchGifs` in `server.js`. |
| Search isn't working | Paste links instead. If it stays broken, YouTube has probably changed its search; see `searchYouTube` in `server.js`. |

## Without a Mac

Everything except the `tv.local` address works, because the name is announced with a macOS tool. The TV then shows the numeric address. YouTube refuses most music videos on pages opened by a number, so run the server on the computer connected to the TV and open `http://localhost:8080/tv` there. This hasn't been tested on Windows or Linux.

## Safety

This is meant for a home network with people you know. There are no accounts: anyone on the wifi can add videos, open the awards, and show the wifi password on the TV. Don't make it reachable from the internet.

`wifi.json`, `queue.json`, `suggestions.txt` and the `parties` folder contain the wifi password and what guests have written, so `.gitignore` keeps them out of Git.
