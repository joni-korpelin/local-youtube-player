// Everything visible on the TV. Its animations always play, also on a computer that is set to reduce
// motion: they are the point of the show, and nobody is working on that screen.
//
// The server pushes a new copy of this file to the open TV page
// whenever it changes, and the page swaps it in without touching the video that is playing.
//
// "core" comes from tv.html and outlives a swap: { tvId, player, started, loadedId, doneId, knownIds, ballot, likes }.

const css = `
  :root {
    color-scheme: dark;
    --bg: #1b1024; --text: #f6effa; --dim: #b9a6c7; --line: #452e57; --accent: #c8f542; --on-accent: #1b2400;
  }
  * { box-sizing: border-box; margin: 0; }
  [hidden] { display: none !important; }
  html, body { height: 100%; overflow: hidden; }
  body { background: var(--bg); color: var(--text); font: 2vh/1.35 ui-rounded, system-ui, sans-serif; }
  button { font: inherit; font-weight: 600; cursor: pointer; border-radius: 1.2vh; border: 1px solid var(--line); background: none; color: var(--text); padding: .8vh 1.8vh; }
  :focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }

  #playerBox { position: fixed; inset: 0 0 13vh 0; background: #000; }
  #playerBox iframe { width: 100%; height: 100%; border: 0; display: block; }
  /* Keep the player loaded but out of sight while there is nothing to play. */
  #playerBox.off { visibility: hidden; }

  #idle { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; gap: 9vw; padding: 4vh 5vw; }
  #idle section { width: min(50vh, 36vw); }
  #idle img { width: 100%; aspect-ratio: 1; border-radius: 2.5vh; background: #fff; display: block; }
  #idle h1 { font-size: min(5.2vh, 3.7vw); line-height: 1.1; letter-spacing: -.02em; margin-top: 3vh; white-space: nowrap; }
  #idle p { font-size: min(3.4vh, 2.4vw); color: var(--dim); margin-top: 1vh; white-space: nowrap; }
  #idle p b { color: var(--accent); }
  #idle .ask { width: 100%; aspect-ratio: 1; border-radius: 2.5vh; border: .4vh dashed var(--line); display: grid; place-content: center; justify-items: center; gap: 3vh; font-size: 14vh; line-height: 1; }
  #idle .ask button { font-size: 2.6vh; }

  #wifiCard { position: fixed; left: 2vw; bottom: 15.5vh; z-index: 1; display: flex; align-items: center; gap: 3vh; padding: 2.4vh; padding-right: 4vh; background: var(--bg); border: .3vh solid var(--accent); border-radius: 2.4vh; overflow: hidden; animation: pop .4s cubic-bezier(.2, 1.4, .5, 1) backwards; }
  /* With nothing playing, everything else goes dark: two QR codes next to each other confuse cameras. */
  #wifiCard.middle { left: 50%; bottom: 50%; translate: -50% 50%; box-shadow: 0 0 0 100vmax var(--bg); }
  #wifiCard img { height: 30vh; aspect-ratio: 1; border-radius: 1.4vh; background: #fff; }
  #wifiCard h1 { font-size: 4.4vh; letter-spacing: -.02em; }
  #wifiCard p { font-size: 2.4vh; color: var(--dim); margin-top: 1.6vh; }
  #wifiCard p b { display: block; font-size: 4.4vh; line-height: 1.2; color: var(--accent); }
  #wifiLeft { position: absolute; inset: auto 0 0 0; height: .9vh; background: var(--accent); transform-origin: 0 0; }

  #bar { position: fixed; inset: auto 0 0 0; height: 13vh; display: flex; align-items: center; gap: 1.9vw; padding: 0 1.6vw; }
  #bar .join { display: flex; align-items: center; gap: 1.5vh; }
  #bar .join img { height: 10.5vh; aspect-ratio: 1; border-radius: 1vh; background: #fff; }
  #bar .url { color: var(--accent); font-weight: 700; font-size: 2.4vh; white-space: nowrap; }
  #bar small { font-size: 1.8vh; color: var(--dim); display: block; }
  #bar .wifi { white-space: nowrap; }
  #bar .wifi b { font-size: 2.4vh; display: block; }
  #bar .song { flex: 1; min-width: 0; }
  #bar .song b { font-size: 2.6vh; display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  #bar .count { white-space: nowrap; }
  #bar .count b { font-size: 2.9vh; line-height: 1.25; display: block; color: var(--accent); }
  #bar .votes, #bar .likes { font-weight: 700; margin-left: .8em; }
  #bar .votes { color: #ff9d8f; }
  #bar .likes { color: #ffdc3a; }
  #bar .song small { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  #track { position: absolute; inset: 0 0 auto 0; height: .7vh; background: var(--line); }
  #played { height: 100%; width: 0; background: var(--accent); }
  #time { font-size: 2.2vh; font-weight: 700; color: var(--text); font-variant-numeric: tabular-nums; margin-right: .7em; }
  #time:empty { margin: 0; }
  #time.long { color: #ff9d8f; }
  #bar .controls { display: flex; gap: 1vh; }

  #start { position: fixed; inset: 0; background: var(--bg); display: grid; place-content: center; justify-items: center; gap: 3vh; text-align: center; z-index: 2; }
  #start button { background: var(--accent); color: var(--on-accent); border: 0; font-size: 5vh; font-weight: 800; padding: 2.5vh 6vh; border-radius: 2.5vh; }
  #start p { color: var(--dim); font-size: 2.6vh; }
  #notice { position: fixed; top: 3vh; left: 50%; transform: translateX(-50%); background: var(--text); color: var(--bg); padding: 1.4vh 2.6vh; border-radius: 1.4vh; font-size: 2.4vh; font-weight: 600; z-index: 3; }

  #popups { position: fixed; top: 3vh; right: 2vw; width: max(30vw, 300px); display: grid; gap: 1.4vh; z-index: 1; pointer-events: none; }
  .popup {
    display: grid; grid-template-columns: 15vh 1fr; gap: 1.8vh; align-items: center; padding: 1.2vh;
    background: var(--bg); border: 2px solid var(--accent); border-radius: 1.6vh; animation: arrive .35s ease-out;
  }
  .popup img { width: 100%; aspect-ratio: 16/9; object-fit: cover; border-radius: .9vh; background: #000; display: block; }
  .popup div { min-width: 0; }
  .popup small { font-size: 1.9vh; color: var(--accent); font-weight: 600; display: block; overflow-wrap: anywhere; }
  .popup b {
    font-size: 2.4vh; line-height: 1.2; overflow-wrap: anywhere;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  }
  .popup.jump { border-color: #ffdc3a; }
  .popup.jump small, #bar .jump { color: #ffdc3a; font-weight: 700; }
  .popup.tally { display: block; padding: 1.6vh 2.2vh; border-color: var(--tone); }
  .popup.tally b { font-size: 3vh; }
  .popup.tally small { color: var(--tone); font-size: 2.3vh; margin-top: .4vh; }
  .popup.vote { --tone: #ff9d8f; }
  .popup.like { --tone: #ffdc3a; }
  #bananas { position: fixed; inset: 0 0 13vh 0; overflow: hidden; pointer-events: none; }
  #bananas p {
    position: absolute; left: 0; right: 0; bottom: 38vh; text-align: center; font-size: min(10vh, 6.4vw); font-weight: 900; letter-spacing: -.02em;
    color: #ffdc3a; -webkit-text-stroke: 1.6vh #3b2413; paint-order: stroke fill; animation: shout .42s ease-in-out infinite alternate;
  }
  #bananas .line { position: absolute; inset: auto 2vw 0 2vw; display: flex; justify-content: center; gap: 2.5vw; }
  .banana { flex: 0 1 27vh; min-width: 0; }
  @keyframes shout { from { transform: rotate(-3deg) scale(.96); } to { transform: rotate(3deg) scale(1.05); } }
  #emojis { position: fixed; inset: 0 0 13vh 0; width: 100vw; height: 87vh; pointer-events: none; }
  #chat { position: fixed; inset: 0 0 13vh 0; overflow: hidden; pointer-events: none; }
  #chat p {
    position: absolute; left: 0; white-space: pre; font-size: 5.4vh; line-height: 1.2; font-weight: 800;
    -webkit-text-stroke: .9vh #1b1024; paint-order: stroke fill; will-change: transform;
  }
  #chat b { color: var(--accent); }
  #chat .gif { display: flex; align-items: center; gap: 1.2vw; }
  #chat img { height: 23vh; width: auto; border-radius: 1.4vh; }
  #tomatoes { position: fixed; inset: 0 0 13vh 0; overflow: hidden; pointer-events: none; }
  #tomatoes > * { position: absolute; }
  .tomato { font-size: 16vh; line-height: 1; margin: -8vh 0 0 -8vh; }
  .splat { width: 34vh; margin: -17vh 0 0 -17vh; }
  #hook { position: fixed; right: -4vw; top: 22vh; width: 72vw; pointer-events: none; }
  #gone { position: fixed; inset: 0 0 13vh 0; display: grid; place-content: center; text-align: center; pointer-events: none; }
  #gone p { font-size: 4vh; color: var(--dim); margin: 1.5vh 0 2vh; }
  #goneNames { display: flex; flex-wrap: wrap; justify-content: center; gap: 1.6vh 2vh; max-width: 86vw; }
  #goneNames span {
    font-size: 5.4vh; font-weight: 800; line-height: 1.15; padding: .8vh 2.4vh; border-radius: 1.6vh; background: #ff9d8f; color: #330a04;
    animation: pop .4s cubic-bezier(.2, 1.8, .5, 1) backwards;
  }
  #goneNames.many span { font-size: 3.4vh; }
  @keyframes pop { from { transform: scale(0) rotate(-12deg); } }
  #gone b { font-size: min(20vh, 13vw); line-height: 1; letter-spacing: -.04em; color: var(--accent); }
  @keyframes arrive { from { transform: translateX(110%); } }
`;

const html = `
<div id="idle">
  <section class="wifi" hidden>
    <div class="ask">📶<button class="wifiToggle">Show wifi</button></div>
    <h1>1. Join the wifi</h1>
    <p>Name <b class="wifiName"></b></p>
    <p>Ask anyone for the password</p>
  </section>
  <section>
    <img class="qr" src="/qr.svg" alt="QR code that opens the queue page">
    <h1 id="idleTitle">Put a video on</h1>
    <p>Scan, or open</p>
    <p><b class="url"></b></p>
  </section>
</div>
<div id="bar" hidden>
  <div class="join">
    <img class="qr" src="/qr.svg" alt="">
    <div><small>Add yours</small><span class="url"></span></div>
  </div>
  <div class="wifi" hidden>
    <small>Wifi</small>
    <b class="wifiName"></b>
    <small>Password: ask anyone</small>
  </div>
  <div id="track"><div id="played"></div></div>
  <div class="song"><small>Playing now<span id="likes" class="likes"></span><span id="votes" class="votes"></span></small><b id="nowTitle"></b><small><span id="time"></span><span id="nowBy"></span></small></div>
  <div class="song"><small>Up next</small><b id="nextTitle"></b><small id="nextBy"></small></div>
  <div class="count"><small>In the queue</small><b id="queueCount"></b></div>
  <div class="controls">
    <button class="wifiToggle">Show wifi</button>
    <button id="skip">Skip</button>
    <button id="full">Full screen</button>
  </div>
</div>

<div id="wifiCard" hidden>
  <img alt="QR code that joins the wifi">
  <div>
    <h1>Join the wifi</h1>
    <p>Name <b class="wifiName"></b></p>
    <p id="wifiPasswordRow">Password <b id="wifiPassword"></b></p>
  </div>
  <div id="wifiLeft"></div>
</div>

<!-- Browsers only allow sound after a click, so the evening starts with one. -->
<div id="start">
  <button id="go">Start the TV</button>
  <p id="startNote">Drag this window to the TV first. This also goes full screen.</p>
</div>
<div id="notice" role="status" hidden></div>
<canvas id="emojis" aria-hidden="true"></canvas>
<div id="chat"></div>
<div id="gone" hidden><b id="goneTitle"></b><p id="goneBy">by</p><div id="goneNames"></div></div>
<div id="bananas" aria-hidden="true"></div>
<div id="tomatoes" aria-hidden="true"></div>
<svg id="hook" viewBox="0 0 1000 330" aria-hidden="true" style="visibility: hidden">
  <g fill="none" stroke-linecap="round">
    <path d="M1000 60H170a105 105 0 0 0 0 210h70" stroke="#5a3312" stroke-width="58"/>
    <path d="M1000 60H170a105 105 0 0 0 0 210h70" stroke="#b9732f" stroke-width="42"/>
    <path d="M1000 50H170a115 115 0 0 0-108 78" stroke="#e8ab66" stroke-width="8"/>
  </g>
</svg>
<div id="popups" role="status"></div>
`;

// awards.html uses these too.
//
// The dance: eight steps to a round (--beat each). Side to side, a big lean, then a jump with a spin,
// while the arms and legs keep going. Every other banana mirrors its neighbour.
export const DANCE = `
  .banana { --beat: .42s; transform-origin: 50% 100%; animation: steps calc(8 * var(--beat)) infinite; }
  .banana svg { display: block; width: 100%; overflow: visible; transform-origin: 50% 100%; animation: bounce var(--beat) infinite, spin calc(8 * var(--beat)) infinite; }
  .banana .arm, .banana .leg { transform-box: view-box; animation: swing calc(var(--beat) / 2) ease-in-out infinite alternate; }
  .banana .arm.a { transform-origin: 52px 138px; --from: -34deg; --to: 48deg; }
  .banana .arm.b { transform-origin: 108px 134px; --from: 40deg; --to: -46deg; }
  .banana .leg { animation-duration: var(--beat); }
  .banana .leg.a { transform-origin: 86px 188px; --from: -6deg; --to: 52deg; }
  .banana .leg.b { transform-origin: 116px 202px; --from: -52deg; --to: 6deg; }
  .banana:nth-child(even) { animation-name: steps-mirrored; }
  @keyframes steps {
    0%, 25%, 100% { transform: translateX(-10%) rotate(-13deg); animation-timing-function: ease-in-out; }
    12.5%, 37.5% { transform: translateX(10%) rotate(13deg); animation-timing-function: ease-in-out; }
    50% { transform: translateX(-10%) rotate(-20deg); animation-timing-function: ease-in-out; }
    62.5% { transform: none; animation-timing-function: cubic-bezier(.2, .7, .4, 1); }
    75% { transform: translateY(-20%); animation-timing-function: cubic-bezier(.6, 0, .8, .3); }
    87.5% { transform: none; animation-timing-function: ease-in-out; }
  }
  @keyframes steps-mirrored {
    0%, 25%, 100% { transform: translateX(10%) rotate(13deg); animation-timing-function: ease-in-out; }
    12.5%, 37.5% { transform: translateX(-10%) rotate(-13deg); animation-timing-function: ease-in-out; }
    50% { transform: translateX(10%) rotate(20deg); animation-timing-function: ease-in-out; }
    62.5% { transform: none; animation-timing-function: cubic-bezier(.2, .7, .4, 1); }
    75% { transform: translateY(-20%); animation-timing-function: cubic-bezier(.6, 0, .8, .3); }
    87.5% { transform: none; animation-timing-function: ease-in-out; }
  }
  @keyframes bounce {
    0%, 100% { transform: scale(1.09, .9); animation-timing-function: ease-out; }
    50% { transform: translateY(-9%) scale(.95, 1.07); animation-timing-function: ease-in; }
  }
  @keyframes spin { 0%, 62.5% { rotate: y 0deg; } 87.5%, 100% { rotate: y 720deg; } }
  @keyframes swing { from { transform: rotate(var(--from)); } to { transform: rotate(var(--to)); } }
`;
export const BANANA = `
  <svg viewBox="0 0 200 262" aria-hidden="true">
    <g fill="none" stroke="#3b2413" stroke-width="7" stroke-linecap="round">
      <g class="leg a"><path d="M86 188 76 238"/><path d="M78 244H58" stroke="#d6362b" stroke-width="15"/></g>
      <g class="leg b"><path d="M116 202 126 240"/><path d="M124 246H146" stroke="#d6362b" stroke-width="15"/></g>
    </g>
    <path d="M112 26 118 6 134 8 131 28Z" fill="#7a5320" stroke="#3b2413" stroke-width="4" stroke-linejoin="round"/>
    <path d="M110 24C54 50 34 132 80 192 98 215 132 217 144 204 151 196 146 187 137 183 106 166 102 90 135 42 140 33 135 24 127 22 121 20 115 21 110 24Z" fill="#ffdc3a" stroke="#3b2413" stroke-width="5" stroke-linejoin="round"/>
    <path d="M112 40C74 74 66 140 104 186" fill="none" stroke="#e3a90c" stroke-width="5" stroke-linecap="round"/>
    <ellipse cx="143" cy="197" rx="7" ry="8" fill="#7a5320"/>
    <g fill="#fff" stroke="#3b2413" stroke-width="3"><ellipse cx="68" cy="92" rx="11" ry="14"/><ellipse cx="94" cy="88" rx="11" ry="14"/></g>
    <g fill="#3b2413"><circle cx="71" cy="94" r="5"/><circle cx="97" cy="90" r="5"/></g>
    <path d="M62 116C70 140 96 138 101 111Z" fill="#a3202a" stroke="#3b2413" stroke-width="4" stroke-linejoin="round"/>
    <g fill="none" stroke="#3b2413" stroke-width="7" stroke-linecap="round">
      <g class="arm a"><path d="M52 138 24 112 18 88"/><ellipse cx="15" cy="70" rx="12" ry="16" fill="#23a6a0" stroke-width="4"/><path d="M5 70H25" stroke="#ffdc3a" stroke-width="5"/></g>
      <g class="arm b"><path d="M108 134 144 122 158 98"/><ellipse cx="164" cy="80" rx="12" ry="16" fill="#23a6a0" stroke-width="4"/><path d="M154 80H174" stroke="#ffdc3a" stroke-width="5"/></g>
    </g>
  </svg>`;

export const SPLAT = `
  <svg viewBox="0 0 200 200">
    <path fill="#c81d11" d="M100 34c10-22 22-26 24-8 2 14-6 22 6 28 14 6 34-16 44-4 9 12-18 22-20 34-2 14 34 8 34 24 0 14-32 6-38 18-6 13 22 30 10 42-11 10-26-16-40-12-13 4-4 36-20 38-15 1-8-30-20-36-13-7-30 24-42 13-12-12 18-26 14-40-4-13-42-2-43-18 0-15 34-10 38-23 4-14-26-26-16-38 11-12 30 14 44 8 12-6 17-10 25-26z"/>
    <path fill="#ee4130" d="M100 58c26-3 44 16 42 42-1 25-19 41-43 40-25-1-41-18-40-42 1-23 17-38 41-40z"/>
    <g fill="#ffd98a"><ellipse cx="84" cy="86" rx="4" ry="7" transform="rotate(-25 84 86)"/><ellipse cx="112" cy="80" rx="4" ry="7" transform="rotate(20 112 80)"/><ellipse cx="121" cy="107" rx="4" ry="7" transform="rotate(75 121 107)"/><ellipse cx="97" cy="121" rx="4" ry="7" transform="rotate(10 97 121)"/><ellipse cx="76" cy="109" rx="4" ry="7" transform="rotate(-65 76 109)"/></g>
    <g fill="#c81d11"><circle cx="34" cy="52" r="6"/><circle cx="172" cy="150" r="7"/><circle cx="160" cy="24" r="4"/><circle cx="26" cy="140" r="4"/></g>
  </svg>`;

const POPUP_MS = 8000;
const MAX_POPUPS = 4;

export function mount(root, core) {
  root.innerHTML = `<style>${css}${DANCE}</style>${html}`;
  const $ = (id) => root.querySelector(`#${id}`);
  const all = (selector) => root.querySelectorAll(selector);
  const playerBox = document.getElementById('playerBox');
  const listening = new AbortController();
  let state = { current: null, queue: [] };
  let busy = false; // another screen is the TV; the next click takes over

  // ---------- talking to the server ----------

  async function call(action, body) {
    const res = await fetch(`${BASE_PATH}/api/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, tvId: core.tvId }),
    });
    if (res.status >= 500) throw new Error(`Server error ${res.status}`);
    return res.json();
  }

  async function post(action, body) {
    // Retry: losing an "it ended" message would leave the TV stuck on a finished video.
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        return await call(action, body);
      } catch {}
      await new Promise((r) => setTimeout(r, 1500));
    }
    notice('The server isn’t answering. Is it still running?');
  }

  // ---------- the wifi password, for a moment ----------

  let wifiTimer = null; // set while it shows

  function showWifi({ leftMs, password }) {
    if (wifiTimer) return;
    wifiTimer = setTimeout(hideWifi, leftMs); // also when the server has gone quiet
    $('wifiPassword').textContent = password;
    $('wifiPasswordRow').hidden = !password;
    $('wifiCard').querySelector('img').src = `${BASE_PATH}/wifi.svg?at=${Date.now()}`;
    $('wifiCard').hidden = false;
    $('wifiLeft').animate([{ transform: 'none' }, { transform: 'scaleX(0)' }], { duration: leftMs, fill: 'forwards' });
  }

  function hideWifi() {
    if (!wifiTimer) return;
    clearTimeout(wifiTimer);
    wifiTimer = null;
    $('wifiCard').hidden = true;
    $('wifiPassword').textContent = '';
    $('wifiCard').querySelector('img').removeAttribute('src');
  }

  for (const button of all('.wifiToggle')) {
    button.onclick = async () => {
      const { error } = await call('showWifi', { show: !state.wifi?.leftMs }).catch(() => ({ error: 'The server isn’t answering.' }));
      if (error) notice(error);
    };
  }

  // ---------- what is on screen ----------

  let noticeTimer;
  function notice(text) {
    $('notice').textContent = text;
    $('notice').hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { $('notice').hidden = true; }, 7000);
  }

  function setText(selector, text) {
    for (const el of all(selector)) el.textContent = text;
  }

  function setImage(selector, src) {
    for (const img of all(selector)) if (img.getAttribute('src') !== src) img.src = src;
  }

  const addedBy = (item) => (item.jumped ? `⚡ Jumped by ${item.addedBy}` : `Added by ${item.addedBy}`);

  function render() {
    const { current, queue, joinUrl, joinName, wifi } = state;
    $('start').hidden = core.started;
    $('idle').hidden = Boolean(current);
    $('bar').hidden = !current;
    playerBox.classList.toggle('off', !current);

    setText('.url', joinName ?? joinUrl?.replace('http://', '') ?? 'Not connected to wifi');
    if (joinUrl) setImage('.qr', `${BASE_PATH}/qr.svg?for=${encodeURIComponent(joinUrl)}`);

    for (const el of all('.wifi')) el.hidden = !wifi;
    $('idleTitle').textContent = wifi ? '2. Put a video on' : 'Put a video on';
    if (wifi) setText('.wifiName', wifi.name);
    for (const button of all('.wifiToggle')) {
      button.hidden = !wifi;
      button.textContent = wifi?.leftMs ? 'Hide wifi' : 'Show wifi';
    }
    $('wifiCard').classList.toggle('middle', !current);
    if (wifi?.leftMs) showWifi(wifi);
    else hideWifi();

    if (current) {
      const { skip } = state;
      $('likes').textContent = state.likes?.count ? likesText(state.likes.count) : '';
      $('votes').textContent = skip?.votes ? `${skip.votes} of ${skip.needed} votes to skip` : '';
      $('nowTitle').textContent = current.title;
      $('nowBy').textContent = addedBy(current);
      $('nowBy').className = current.jumped ? 'jump' : '';
      const next = queue[0];
      $('queueCount').textContent = `${queue.length} ${queue.length === 1 ? 'song' : 'songs'}`;
      $('nextTitle').textContent = next ? next.title : 'Nothing yet';
      $('nextBy').textContent = !next ? 'Scan the code to add one' : addedBy(next);
      $('nextBy').className = next?.jumped ? 'jump' : '';
    }
  }

  // ---------- a popup for every new song; a burst of songs waits its turn ----------

  const waiting = [];

  function announceNewSongs() {
    const items = [state.current, ...state.queue].filter(Boolean);
    // knownIds is null until the first update, so opening the page doesn't announce the whole queue.
    if (core.knownIds && core.started) waiting.push(...items.filter((item) => !core.knownIds.has(item.id)));
    core.knownIds = new Set(items.map((item) => item.id));
    showPopups();
  }

  function showPopups() {
    while (waiting.length && $('popups').childElementCount < MAX_POPUPS) {
      const item = waiting.shift();
      const popup = document.createElement('div');
      popup.className = item.jumped ? 'popup jump' : 'popup';
      const img = document.createElement('img');
      img.src = `https://i.ytimg.com/vi/${item.videoId}/mqdefault.jpg`;
      img.alt = '';
      const text = document.createElement('div');
      const by = document.createElement('small');
      by.textContent = item.jumped ? `⚡ ${item.addedBy} jumped the queue` : `${item.addedBy} added`;
      const title = document.createElement('b');
      title.textContent = item.title;
      text.append(by, title);
      popup.append(img, text);
      $('popups').append(popup);
      setTimeout(() => { popup.remove(); showPopups(); }, POPUP_MS);
    }
  }

  // ---------- a popup for every vote to skip ----------

  // One popup each for votes and likes, replaced by the next one, so a run of them doesn't fill the screen.
  const tallies = { vote: null, like: null };

  function closeTally(kind) {
    tallies[kind]?.remove();
    tallies[kind] = null;
    showPopups(); // a song may be waiting for the space
  }

  function showTally(kind, headline, detail) {
    closeTally(kind);
    const popup = document.createElement('div');
    popup.className = `popup tally ${kind}`;
    const who = document.createElement('b');
    who.textContent = headline;
    const count = document.createElement('small');
    count.textContent = detail;
    popup.append(who, count);
    $('popups').prepend(popup);
    tallies[kind] = popup;
    setTimeout(() => { if (tallies[kind] === popup) closeTally(kind); }, POPUP_MS);
  }

  function announceVotes() {
    const songId = state.current?.id ?? null;
    const votes = state.skip?.votes ?? 0;
    const last = core.ballot; // unset until the first update, so votes from before aren't announced
    core.ballot = { songId, votes };
    if (!last || !core.started) return;
    const before = last.songId === songId ? last.votes : 0;
    if (votes < before) closeTally('vote'); // someone took their vote back
    if (votes <= before) return;
    showTally('vote', `${state.skip.voters?.at(-1) ?? 'Someone'} voted to skip`, `${votes} of ${state.skip.needed} votes`);
    throwTomatoes(votes);
  }

  // ---------- a dancing banana for every like ----------

  const MAX_BANANAS = 8;
  const DANCE_MS = 7000;

  const likesText = (count) => `${count} ${count === 1 ? 'like' : 'likes'}`;

  function announceLikes() {
    const songId = state.current?.id ?? null;
    const count = state.likes?.count ?? 0;
    const last = core.likes; // unset until the first update, so likes from before aren't announced
    core.likes = { songId, count };
    if (!last || !core.started) return;
    if (count <= (last.songId === songId ? last.count : 0)) return;
    showTally('like', `${state.likes.names?.at(-1) ?? 'Someone'} likes this`, likesText(count));
    danceBananas(count);
  }

  function danceBananas(count) {
    const line = document.createElement('div');
    line.className = 'line';
    for (let i = 0; i < Math.min(count, MAX_BANANAS); i++) {
      const banana = document.createElement('div');
      banana.className = 'banana';
      banana.innerHTML = BANANA;
      line.append(banana);
    }
    const shout = document.createElement('p');
    shout.textContent = 'Peanut butter jelly time!';
    $('bananas').replaceChildren(shout, line); // a new like starts the dance over with one more
    const inAndOut = [
      { transform: 'translateY(115%)', easing: 'cubic-bezier(.2, 1.4, .5, 1)' },
      { transform: 'none', offset: 0.08 },
      { transform: 'none', offset: 0.93, easing: 'ease-in' },
      { transform: 'translateY(115%)' },
    ];
    line.animate(inAndOut, DANCE_MS).onfinish = () => { if (line.isConnected) $('bananas').replaceChildren(); };
  }

  // ---------- emojis float up, as many as people can tap ----------

  // Drawn on one canvas: hundreds of moving page elements would make the video stutter.
  const MAX_EMOJIS = 800; // in the air at once; beyond this nobody could tell the difference
  const canvas = $('emojis');
  const pen = canvas.getContext('2d');
  const stamps = new Map(); // emoji -> picture of it, since drawing text every time is slow
  let floating = [];
  let drawing = 0;

  function stampOf(emoji) {
    if (!stamps.has(emoji)) {
      const size = Math.ceil(canvas.height * 0.15);
      const stamp = Object.assign(document.createElement('canvas'), { width: size, height: size });
      const ink = stamp.getContext('2d');
      ink.font = `${size * 0.76}px system-ui, sans-serif`;
      ink.textAlign = 'center';
      ink.textBaseline = 'middle';
      ink.fillText(emoji, size / 2, size * 0.54);
      stamps.set(emoji, stamp);
    }
    return stamps.get(emoji);
  }

  function floatEmojis(taps) {
    if (!core.started) return;
    const now = performance.now();
    floating = floating.filter((f) => now < f.from + f.lasts); // the drawing pauses while the page is hidden
    if (!floating.length) {
      // Only while nothing is in the air: changing the size wipes the canvas.
      const scale = Math.min(devicePixelRatio || 1, 1080 / innerHeight || 1); // sharp enough, even on a 4K TV
      const [width, height] = [Math.round(canvas.clientWidth * scale), Math.round(canvas.clientHeight * scale)];
      if (canvas.width !== width || canvas.height !== height) {
        Object.assign(canvas, { width, height });
        stamps.clear();
      }
    }
    for (const [emoji, count] of taps) {
      for (let i = 0; i < count && floating.length < MAX_EMOJIS; i++) {
        floating.push({
          emoji,
          from: now + Math.random() * 250, // a bundle of taps shouldn't rise as one row
          lasts: 3200 + Math.random() * 2200,
          x: 0.03 + Math.random() * 0.94,
          size: 0.55 + Math.random() * 0.45,
          sway: (0.01 + Math.random() * 0.025) * (Math.random() < 0.5 ? -1 : 1),
          turns: 1 + Math.random() * 1.5,
          climb: 0.75 + Math.random() * 0.4,
        });
      }
    }
    if (!drawing && floating.length) drawing = requestAnimationFrame(drawEmojis);
  }

  function drawEmojis() {
    const now = performance.now();
    const { width, height } = canvas;
    pen.clearRect(0, 0, width, height);
    floating = floating.filter((f) => now < f.from + f.lasts);
    for (const f of floating) {
      const t = (now - f.from) / f.lasts; // 0 to 1
      if (t < 0) continue;
      const stamp = stampOf(f.emoji);
      const size = stamp.width * f.size;
      const wave = Math.sin(t * f.turns * Math.PI * 2);
      const y = height + size / 2 - t * f.climb * (height + size);
      pen.globalAlpha = Math.min(1, (1 - t) / 0.3);
      pen.setTransform(1, 0, 0, 1, (f.x + wave * f.sway) * width, y);
      pen.rotate(wave * 0.22);
      pen.drawImage(stamp, -size / 2, -size / 2, size, size);
    }
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.globalAlpha = 1;
    drawing = floating.length ? requestAnimationFrame(drawEmojis) : 0;
  }

  // "events" is tv.html's connection to the server. Listening here, not there, lets a TV that has
  // been open since before the emojis existed show them without a reload.
  events.addEventListener('react', (e) => floatEmojis(JSON.parse(e.data)), { signal: listening.signal });

  // ---------- chat messages roll across, right to left ----------

  const CHAT_LANES = 6;
  const CHAT_SPEED = 0.14; // screen widths a second
  const laneFreeAt = Array(CHAT_LANES).fill(0);
  let unsaid = []; // waiting for a lane with room
  let chatTimer = null;

  function rollMessages() {
    clearTimeout(chatTimer);
    while (unsaid.length) {
      const now = performance.now();
      const { name, text, img } = unsaid[0];
      const height = img ? 2 : 1; // in lanes
      // When each place it fits in is free, from the top down
      const freeAt = laneFreeAt.slice(height - 1).map((_, lane) => Math.max(...laneFreeAt.slice(lane, lane + height)));
      const free = freeAt.flatMap((at, lane) => (at <= now ? [lane] : []));
      if (!free.length) {
        chatTimer = setTimeout(rollMessages, Math.min(...freeAt) - now + 20);
        return;
      }
      const lane = free[Math.floor(Math.random() * free.length)];
      unsaid.shift();
      const line = document.createElement('p');
      const who = document.createElement('b');
      who.textContent = `${name}: `;
      line.append(who, text);
      if (img) {
        line.className = 'gif';
        line.append(img);
      }
      line.style.top = `${5 + lane * 12.5}vh`;
      $('chat').append(line);
      const width = line.offsetWidth;
      const speed = (innerWidth * CHAT_SPEED) / 1000; // pixels a millisecond
      laneFreeAt.fill(now + (width + innerWidth * 0.05) / speed, lane, lane + height); // once its end is on screen
      line.animate(
        [{ transform: `translateX(${innerWidth}px)` }, { transform: `translateX(${-width}px)` }],
        (innerWidth + width) / speed,
      ).onfinish = () => line.remove();
    }
  }

  // Gives the picture once it can be shown, or null if it doesn't arrive in time.
  function loadGif({ url, w, h }) {
    const img = new Image(w, h);
    img.alt = '';
    img.src = url;
    const tooLate = new Promise((resolve) => setTimeout(resolve, 10_000, null));
    return Promise.race([img.decode().then(() => img, () => null), tooLate]);
  }

  events.addEventListener('chat', async (e) => {
    if (!core.started) return;
    const { name, text, gif } = JSON.parse(e.data);
    const img = gif ? await loadGif(gif) : null;
    if (listening.signal.aborted || !(text || img)) return;
    unsaid = [...unsaid, { name, text, img }].slice(-100);
    rollMessages();
  }, { signal: listening.signal });

  // ---------- tomatoes: one for the first vote, two for the second, and so on ----------

  const MAX_TOMATOES = 8;

  let throws = [];

  function throwTomatoes(count) {
    for (let i = 0; i < Math.min(count, MAX_TOMATOES); i++) throws.push(setTimeout(throwTomato, i * 220));
  }

  // They were meant for the song that just left, not for the next one.
  function clearStage() {
    throws.forEach(clearTimeout);
    throws = [];
    $('tomatoes').replaceChildren();
    $('bananas').replaceChildren();
  }

  function throwTomato() {
    const between = (low, high) => low + Math.random() * (high - low);
    const x = between(18, 82);
    const y = between(20, 65);
    const tomato = document.createElement('div');
    tomato.className = 'tomato';
    tomato.textContent = '🍅';
    $('tomatoes').append(tomato);
    const start = Math.random() < 0.5 ? -10 : 110;
    tomato.animate([
      { left: `${start}%`, top: '105%', transform: 'scale(2.4) rotate(0deg)' },
      { left: `${(start + x) / 2}%`, top: `${y - 18}%`, transform: 'scale(1.6) rotate(400deg)', offset: 0.6 },
      { left: `${x}%`, top: `${y}%`, transform: 'scale(.9) rotate(720deg)' },
    ], { duration: 750, easing: 'linear' }).onfinish = () => {
      if (!tomato.isConnected) return;
      tomato.remove();
      splat(x, y);
    };
  }

  function splat(x, y) {
    const mess = document.createElement('div');
    mess.className = 'splat';
    mess.innerHTML = SPLAT;
    mess.style.left = `${x}%`;
    mess.style.top = `${y}%`;
    $('tomatoes').append(mess);
    const turn = `rotate(${Math.round(Math.random() * 360)}deg)`;
    mess.firstElementChild.style.transform = turn;
    // Hits, holds on for a moment, then slides down the screen.
    mess.animate([
      { transform: 'scale(.2)', opacity: 1, offset: 0 },
      { transform: 'scale(1.2, .95)', opacity: 1, offset: 0.03 },
      { transform: 'scale(1)', opacity: 1, offset: 0.06 },
      { transform: 'scale(1)', opacity: 1, offset: 0.4 },
      { transform: 'translateY(26vh) scale(.92, 1.25)', opacity: 0, offset: 1 },
    ], { duration: 4200, easing: 'ease-in' }).onfinish = () => mess.remove();
    tallies.vote?.animate(
      [0, -1.4, 1.2, -0.8, 0.5, 0].map((vh) => ({ transform: `translateX(${vh}vh) rotate(${vh}deg)` })),
      { duration: 420 },
    );
  }

  // ---------- the player ----------

  function syncPlayer() {
    if (!core.started || !core.player) return;
    const { current } = state;
    if (!current) {
      if (core.loadedId) core.player.stopVideo();
      core.loadedId = null;
    } else if (current.id !== core.loadedId) {
      core.loadedId = current.id;
      core.player.loadVideoById(current.videoId);
    } else if (current.id === core.doneId) {
      post('finished', { id: core.doneId }); // the first message was lost while the server was away
    }
  }

  function done(failed) {
    if (!core.loadedId || core.doneId === core.loadedId) return;
    core.doneId = core.loadedId;
    post('finished', { id: core.doneId, failed });
  }

  // ---------- play time ----------

  const LONG_VIDEO_S = 10 * 60;

  // 3:07, or 1:02:09 from an hour up
  function clock(seconds) {
    const s = Math.floor(seconds);
    const two = (n) => String(n).padStart(2, '0');
    const [h, m] = [Math.floor(s / 3600), Math.floor((s % 3600) / 60)];
    return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
  }

  // Draws { position, duration, live }, or nothing while the length isn't known yet.
  function drawTime(progress) {
    const known = Boolean(progress) && (progress.live || progress.duration > 0);
    const position = known ? Math.min(progress.position, progress.duration || Infinity) : 0;
    $('time').textContent = !known ? '' : progress.live ? 'Live, never ends' : `${clock(position)} / ${clock(progress.duration)}`;
    $('time').classList.toggle('long', known && (progress.live || progress.duration > LONG_VIDEO_S));
    $('played').style.width = known && !progress.live ? `${(position / progress.duration) * 100}%` : '0';
  }

  // Phones count along by themselves, so tell the server only when they would be wrong.
  let reported = null; // { songId, position, duration, playing, at }

  function report(now) {
    const since = reported ? (Date.now() - reported.at) / 1000 : 0;
    const expected = reported ? reported.position + (reported.playing ? since : 0) : 0;
    const right =
      reported?.songId === now.songId &&
      reported.duration === now.duration &&
      reported.playing === now.playing &&
      Math.abs(expected - now.position) < 1.5 &&
      state.progress; // missing after the server restarts
    if (right || (reported?.songId === now.songId && since < 2)) return;
    reported = { ...now, at: Date.now() };
    const { songId: id, ...rest } = now;
    call('progress', { id, ...rest }).catch(() => {});
  }

  // YouTube turns subtitles on by itself, often translated ones, depending on how the browser on the
  // TV computer is set. There is no setting against it, so keep choosing "no subtitles". Asking first
  // whether they are on doesn't work: the player leaves out translated ones.
  // YouTube doesn't document this option. If it goes away, the subtitles come back and nothing else breaks.
  function hideSubtitles() {
    try {
      core.player?.setOption('captions', 'track', {});
    } catch { /* the player isn't ready yet */ }
  }

  function tick() {
    hideSubtitles();
    if (leaving) return; // the old song's time stays up while it is dragged off
    const { current } = state;
    const video = core.player?.getVideoData?.();
    // Right after a switch the player still describes the previous video.
    if (!core.started || !current || core.loadedId !== current.id || video?.video_id !== current.videoId) {
      return drawTime(null);
    }
    const live = Boolean(video.isLive);
    const now = {
      songId: current.id,
      position: core.player.getCurrentTime() || 0,
      duration: live ? 0 : core.player.getDuration() || 0,
      live,
      playing: core.player.getPlayerState() === 1,
    };
    drawTime(now);
    if (live || now.duration) report(now);
  }
  const ticking = setInterval(tick, 500);

  // ---------- a skipped song gets dragged off the stage ----------

  // How long until the next song starts. The old one plays on meanwhile. Names need time to be read.
  const LEAVE_MS = 3500;
  const LEAVE_WITH_NAMES_MS = 6000;
  let leaving = null;   // timer, while a skipped song is on its way out
  let moving = [];      // animations on the player, which outlives this file

  function stopMoving() {
    for (const animation of moving) animation.cancel();
    moving = [];
  }

  // Ended and failed songs are marked as done first, so anything else that disappears was skipped.
  function wasSkipped(before, after) {
    const id = before.current?.id;
    return Boolean(id) && core.started && core.loadedId === id && core.doneId !== id && after.current?.id !== id;
  }

  function dragOff(votedOff, names) {
    const leaveMs = names.length ? LEAVE_WITH_NAMES_MS : LEAVE_MS;
    const timing = { duration: leaveMs, fill: 'forwards' };
    const exit = [
      { transform: 'none' },
      { transform: 'none', offset: 0.2, easing: 'ease-out' },
      { transform: 'translateX(-3vw) rotate(-3deg)', offset: 0.27, easing: 'ease-in' },
      { transform: 'translateX(125vw) rotate(14deg)', offset: 0.48 },
      { transform: 'translateX(125vw) rotate(14deg)' },
    ];
    stopMoving();
    moving = [playerBox, $('tomatoes'), $('bananas')].map((el) => el.animate(exit, timing));
    moving.push($('hook').animate([
      { visibility: 'visible', transform: 'translateX(110%)', easing: 'ease-out' },
      { visibility: 'visible', transform: 'none', offset: 0.16 },
      { visibility: 'visible', transform: 'none', offset: 0.2, easing: 'ease-out' },
      { visibility: 'visible', transform: 'translateX(-3vw)', offset: 0.27, easing: 'ease-in' },
      { visibility: 'visible', transform: 'translateX(125vw)', offset: 0.48 },
      { visibility: 'visible', transform: 'translateX(125vw)' },
    ], timing));
    $('goneTitle').textContent = votedOff ? 'Booed off!' : 'Skipped!';
    $('goneBy').hidden = !names.length;
    $('goneNames').classList.toggle('many', names.length > 8);
    $('goneNames').replaceChildren(...names.map((name, i) => {
      const el = document.createElement('span');
      el.textContent = name;
      // One after another, once the stage is empty.
      el.style.animationDelay = `${leaveMs * 0.48 + Math.min(i * 180, 1500)}ms`;
      return el;
    }));
    $('gone').hidden = false;
    moving.push($('gone').animate(
      [{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 1, offset: 0.47 }, { opacity: 1 }], timing));

    // A timer rather than the animation's end, so the next song starts even if nothing is being drawn.
    leaving = setTimeout(() => {
      leaving = null;
      stopMoving();
      clearStage();
      $('gone').hidden = true;
      show();
      if (state.current) {
        moving = [playerBox.animate([
          { transform: 'translateY(-110vh)', easing: 'ease-in' },
          { transform: 'none', offset: 0.55, easing: 'ease-out' },
          { transform: 'translateY(-7vh)', offset: 0.75, easing: 'ease-in' },
          { transform: 'none' },
        ], { duration: 800 })];
      }
    }, leaveMs);
  }

  // ---------- being the TV ----------

  // Stop the computer from dimming the TV while the queue is empty (only possible on localhost).
  async function keepAwake() {
    try { await navigator.wakeLock?.request('screen'); } catch {}
  }
  document.addEventListener('visibilitychange', () => {
    if (core.started && !document.hidden) keepAwake();
  }, { signal: listening.signal });

  function toggleFullScreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  }

  function stopBeingTv() {
    core.started = false;
    core.loadedId = null;
    core.player?.stopVideo();
    if (document.fullscreenElement) document.exitFullscreen();
    $('startNote').textContent = 'The TV moved to another screen.';
  }

  $('go').onclick = async () => {
    // Full screen must be asked for during the click itself, before waiting on the server.
    if (!document.fullscreenElement) toggleFullScreen();
    let answer;
    try {
      answer = await call('startTv', { takeOver: busy });
    } catch {
      $('startNote').textContent = 'The server isn’t answering. Is it still running?';
    }
    if (!answer || answer.busy) {
      if (answer) {
        busy = true;
        $('go').textContent = 'Move the TV here';
        $('startNote').textContent = 'Another screen is playing the queue right now. This stops it there.';
      }
      if (document.fullscreenElement) document.exitFullscreen();
      return;
    }
    busy = false;
    core.started = true;
    $('go').textContent = 'Start the TV';
    keepAwake();
    render();
    syncPlayer();
  };
  $('full').onclick = toggleFullScreen;
  // Not while a song is being dragged off: a second press would hit the one that hasn't started yet.
  $('skip').onclick = () => { if (state.current && !leaving) post('finished', { id: state.current.id }); };

  function show() {
    render();
    announceNewSongs();
    announceVotes();
    announceLikes();
    syncPlayer();
  }

  // ---------- what tv.html calls ----------

  return {
    update(next) {
      const before = state;
      state = next;
      if (core.started && before.isTv && !state.isTv) stopBeingTv();
      if (leaving) return; // shown once the stage is clear
      if (wasSkipped(before, state) && !state.partyOver) {
        const votedOff = before.skip?.votes >= before.skip?.needed;
        dragOff(votedOff, (votedOff && before.skip.voters) || []);
      }
      else show();
    },
    notice,
    playerEnded: () => done(false),
    playerFailed: () => done(true),
    unmount() {
      listening.abort();
      clearTimeout(leaving);
      clearInterval(ticking);
      cancelAnimationFrame(drawing);
      clearTimeout(chatTimer);
      clearTimeout(wifiTimer);
      stopMoving();
      root.remove();
    },
  };
}
