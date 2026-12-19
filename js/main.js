// App glue: lobby UI, the host's game loop and the client's snapshot playback.
//
// The page that opens without ?room=CODE is the host. It runs the simulation,
// plays bots for empty seats and streams snapshots. Pages opened from the
// invite link are clients: they send inputs and draw what the host sends.

import { W, H, SEAT_COUNT, TICK_RATE, TEAM_NAMES, seatIsKeeper } from './level.js';
import { createState, step, packState, unpackState } from './sim.js';
import { botInput, createBotMemory } from './bots.js';
import { ArenaView, interpolate } from './view.js';
import { initInput, takeInput } from './input.js';
import { hostRoom, joinRoom, cleanCode } from './net.js';
import { playEvents, unlockAudio, isMuted, setMuted } from './sfx.js';

const { stage, Timer, getTimer, Keyboard } = window.flanvas;
const StageEvent = window.flanvas.Event;
const { TimerEvent, KeyboardEvent: StageKey } = window.flanvas;

const $ = (id) => document.getElementById(id);
const STEP_MS = 1000 / TICK_RATE;
const SNAPSHOT_EVERY = 2; // ticks between network snapshots (30 Hz)
const SEAT_ORDER = [0, 5, 1, 6, 2, 7, 3, 8, 4, 9];
const HOST_ID = 'host';

const roomCode = cleanCode(new URLSearchParams(location.search).get('room'));
const isHost = !roomCode;

const app = {
  myId: isHost ? HOST_ID : null,
  lobby: { phase: 'lobby', seats: new Array(SEAT_COUNT).fill(null), names: {} },
  menuOpen: false,
  net: null,
  // Host only
  state: null,
  botMemory: [],
  remoteInput: new Map(),
  lastSeen: new Map(),
  pendingEvents: [],
  // Client only
  prevSnap: null,
  snap: null,
  snapAt: 0,
  lastMessageAt: 0,
  lastSentHeld: 0,
  // Background demo shown behind the lobby
  demo: null,
  demoMemory: [],
};

const cleanName = (name) => String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Player';
const mySeat = () => (app.myId ? app.lobby.seats.indexOf(app.myId) : -1);
const inGame = () => app.lobby.phase === 'game';

// --- Lobby UI ---------------------------------------------------------------------

const seatButtons = [];

function buildSeats() {
  document.querySelectorAll('.team').forEach((section) => {
    const team = Number(section.dataset.team);
    const list = section.querySelector('.seats');
    for (let i = 0; i < SEAT_COUNT / 2; i++) {
      const seat = team * (SEAT_COUNT / 2) + i;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'seat';
      const who = document.createElement('span');
      who.className = 'who';
      const role = document.createElement('span');
      role.className = 'role';
      role.textContent = seatIsKeeper(seat) ? 'Keeper' : 'Sprite';
      button.append(who, role);
      button.addEventListener('click', () => requestSeat(seat));
      list.append(button);
      seatButtons[seat] = button;
    }
  });
}

function renderLobby() {
  const { seats, names } = app.lobby;
  seats.forEach((owner, seat) => {
    const button = seatButtons[seat];
    const mine = owner !== null && owner === app.myId;
    button.classList.toggle('bot', owner === null);
    button.classList.toggle('mine', mine);
    button.classList.toggle('taken', owner !== null && !mine);
    button.disabled = owner !== null && !mine;
    button.querySelector('.who').textContent =
      owner === null ? 'Bot' : names[owner] + (mine ? ' (you)' : '');
    button.setAttribute('aria-label',
      `${TEAM_NAMES[seat < 5 ? 0 : 1]} ${seatIsKeeper(seat) ? 'Keeper' : 'Sprite'}: ` +
      (owner === null ? 'bot, click to take this seat' : names[owner]));
  });

  const playing = inGame();
  const showLobby = !playing || app.menuOpen;
  $('lobby').hidden = !showLobby;
  $('menu-button').hidden = showLobby;
  $('resume').hidden = !playing;
  document.body.classList.toggle('in-lobby', showLobby);
  // Flanvas only delivers keys while nothing else on the page has focus.
  if (!showLobby && document.activeElement !== document.body) document.activeElement?.blur();
  $('touch').hidden = showLobby || !matchMedia('(pointer: coarse)').matches;

  const start = $('start');
  if (isHost) {
    start.textContent = playing ? 'End match' : 'Start match';
    start.disabled = false;
  } else {
    start.textContent = playing ? 'Match in progress' : 'Waiting for the host to start…';
    start.disabled = true;
  }
  $('mute').textContent = isMuted() ? 'Sound: off' : 'Sound: on';
}

function setStatus(text) {
  $('status').textContent = text;
}

function showNotice(text) {
  $('notice-text').textContent = text;
  $('notice').hidden = false;
  $('lobby').hidden = true;
  $('menu-button').hidden = true;
}

function initUi() {
  buildSeats();
  const nameInput = $('name');
  nameInput.value = cleanName(localStorage.getItem('lanternfall.name'));
  nameInput.addEventListener('change', () => {
    const name = cleanName(nameInput.value);
    nameInput.value = name;
    localStorage.setItem('lanternfall.name', name);
    if (isHost) {
      app.lobby.names[HOST_ID] = name;
      pushLobby();
    } else {
      app.net.send({ t: 'name', name });
    }
  });

  $('copy').addEventListener('click', async () => {
    const input = $('invite');
    try {
      await navigator.clipboard.writeText(input.value);
    } catch {
      input.select();
      document.execCommand('copy');
    }
    $('copy').textContent = 'Copied!';
    setTimeout(() => ($('copy').textContent = 'Copy'), 1500);
  });
  $('invite').addEventListener('focus', (e) => e.target.select());

  $('start').addEventListener('click', () => {
    if (!isHost) return;
    if (inGame()) endMatch();
    else startMatch();
  });
  $('resume').addEventListener('click', () => toggleMenu(false));
  $('menu-button').addEventListener('click', () => toggleMenu(true));
  $('mute').addEventListener('click', () => {
    setMuted(!isMuted());
    renderLobby();
  });
  stage.addEventListener(StageKey.KEY_DOWN, (e) => {
    if (e.keyCode === Keyboard.ESCAPE && inGame()) toggleMenu(!app.menuOpen);
  });
  for (const type of ['pointerdown', 'keydown']) {
    window.addEventListener(type, unlockAudio, { passive: true });
  }
}

function toggleMenu(open) {
  app.menuOpen = open;
  renderLobby();
}

function showInvite(code) {
  const url = new URL(location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('room', code);
  for (const key of ['peerHost', 'peerPort', 'peerPath', 'peerSecure']) {
    const value = new URLSearchParams(location.search).get(key);
    if (value) url.searchParams.set(key, value);
  }
  $('invite').value = url.href;
  $('copy').disabled = false;
  const local = ['localhost', '127.0.0.1', '[::1]', ''].includes(location.hostname);
  setStatus(local
    ? `Room ${code} is open. This page is served from your own computer, so the link only works here — host the folder online (see README) to invite friends.`
    : `Room ${code} is open. Send the link to up to nine friends.`);
}

// --- Host -------------------------------------------------------------------------

function pushLobby() {
  app.net?.broadcast({ t: 'lobby', lobby: app.lobby });
  renderLobby();
}

function claimSeat(id, seat) {
  const { seats } = app.lobby;
  if (!Number.isInteger(seat) || seat < 0 || seat >= SEAT_COUNT || seats[seat] !== null) return;
  const old = seats.indexOf(id);
  if (old >= 0) seats[old] = null;
  seats[seat] = id;
  app.botMemory[seat] = createBotMemory();
  if (old >= 0) app.botMemory[old] = createBotMemory();
}

function autoSeat(id) {
  const free = SEAT_ORDER.find((seat) => app.lobby.seats[seat] === null);
  if (free !== undefined) claimSeat(id, free);
}

function removePlayer(id) {
  const seat = app.lobby.seats.indexOf(id);
  if (seat >= 0) app.lobby.seats[seat] = null;
  delete app.lobby.names[id];
  app.remoteInput.delete(id);
  app.lastSeen.delete(id);
  pushLobby();
}

function requestSeat(seat) {
  if (isHost) {
    claimSeat(HOST_ID, seat);
    pushLobby();
  } else {
    app.net.send({ t: 'seat', seat });
  }
}

function startMatch() {
  app.state = createState((Math.random() * 2 ** 32) >>> 0);
  app.botMemory = app.state.actors.map(createBotMemory);
  app.pendingEvents = [];
  app.lobby.phase = 'game';
  app.menuOpen = false;
  pushLobby();
}

function endMatch() {
  app.state = null;
  app.lobby.phase = 'lobby';
  app.menuOpen = false;
  pushLobby();
}

function hostStep() {
  const state = app.state;
  const local = takeInput();
  const inputs = state.actors.map((a) => {
    const owner = app.lobby.seats[a.id];
    if (owner === null) return botInput(state, a, app.botMemory[a.id]);
    if (owner === HOST_ID) return local.held | local.pressed;
    const remote = app.remoteInput.get(owner);
    if (!remote) return 0;
    const input = remote.held | remote.pressed;
    remote.pressed = 0;
    return input;
  });
  step(state, inputs);

  const events = state.events.splice(0);
  if (events.length) {
    arena.spawnEffects(events, state);
    playEvents(events);
    app.pendingEvents.push(...events);
  }
  if (state.tick % SNAPSHOT_EVERY === 0) {
    app.net.broadcast({ t: 's', s: packState(state), ev: app.pendingEvents });
    app.pendingEvents = [];
  }
  if (state.phase === 'over' && state.phaseTick > TICK_RATE * 7) endMatch();
}

/** Drive the simulation from a worker timer so it keeps running in a background tab. */
function startHostLoop() {
  let last = performance.now();
  let backlog = 0;
  const pump = () => {
    const now = performance.now();
    backlog += now - last;
    last = now;
    if (backlog > 250) backlog = STEP_MS; // long stall: don't fast-forward
    while (backlog >= STEP_MS) {
      backlog -= STEP_MS;
      if (app.state) hostStep();
    }
  };
  try {
    const source = 'setInterval(() => postMessage(0), 8);';
    const worker = new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })));
    worker.onmessage = pump;
  } catch {
    setInterval(pump, 8);
  }
}

function onHostMessage(id, msg) {
  app.lastSeen.set(id, performance.now());
  if (msg.t === 'i') {
    const remote = app.remoteInput.get(id) ?? { held: 0, pressed: 0 };
    remote.held = msg.h & 7;
    remote.pressed |= msg.p & 24;
    app.remoteInput.set(id, remote);
  } else if (msg.t === 'name') {
    app.lobby.names[id] = cleanName(msg.name);
    pushLobby();
  } else if (msg.t === 'seat') {
    claimSeat(id, msg.seat);
    pushLobby();
  }
}

function startHost() {
  app.lobby.names[HOST_ID] = $('name').value;
  autoSeat(HOST_ID);
  app.net = hostRoom({
    onReady: showInvite,
    onStatus: setStatus,
    onJoin(id) {
      app.lobby.names[id] = 'Player';
      app.lastSeen.set(id, performance.now());
      autoSeat(id);
      app.net.send(id, { t: 'welcome', id });
      pushLobby();
    },
    onLeave: removePlayer,
    onMessage: onHostMessage,
  });
  startHostLoop();
  every(2000, () => {
    app.net.broadcast({ t: 'ping' });
    const now = performance.now();
    for (const [id, seen] of app.lastSeen) {
      if (now - seen > 15000) app.net.drop(id);
    }
  });
}

// --- Client -----------------------------------------------------------------------

function onClientMessage(msg) {
  app.lastMessageAt = performance.now();
  if (msg.t === 'welcome') {
    app.myId = msg.id;
    app.net.send({ t: 'name', name: $('name').value });
  } else if (msg.t === 'lobby') {
    const wasPlaying = inGame();
    app.lobby = msg.lobby;
    if (!inGame()) app.snap = app.prevSnap = null;
    if (wasPlaying !== inGame()) app.menuOpen = false;
    renderLobby();
  } else if (msg.t === 's') {
    const view = unpackState(msg.s);
    app.prevSnap = app.snap;
    app.snap = view;
    app.snapAt = performance.now();
    if (msg.ev?.length) {
      arena.spawnEffects(msg.ev, view);
      playEvents(msg.ev);
    }
  }
}

function startClient() {
  $('invite-row').hidden = true;
  let lost = false;
  const onClose = (reason) => {
    if (lost) return;
    lost = true;
    app.lobby.phase = 'lobby';
    showNotice(reason);
  };
  app.net = joinRoom(roomCode, {
    onStatus: setStatus,
    onOpen() {
      app.lastMessageAt = performance.now();
      setStatus(`Connected to room ${roomCode}.`);
    },
    onMessage: onClientMessage,
    onClose,
  });
  every(3000, () => {
    if (lost || !app.myId) return;
    app.net.send({ t: 'ping' });
    if (performance.now() - app.lastMessageAt > 10000) {
      app.net.close();
      onClose('Lost the connection to the host.');
    }
  });
}

function sendClientInput() {
  const { held, pressed } = takeInput();
  if (!inGame() || mySeat() < 0) return;
  if (held !== app.lastSentHeld || pressed) {
    app.net.send({ t: 'i', h: held, p: pressed });
    app.lastSentHeld = held;
  }
}

// --- Stage -------------------------------------------------------------------------
// Flanvas owns the canvas: the arena is a display list on its stage, and the
// stage's ENTER_FRAME event is the app's frame loop.

const arena = new ArenaView();

/** Run fn every `ms` milliseconds on a Flanvas Timer. */
function every(ms, fn) {
  const timer = new Timer(ms);
  timer.addEventListener(TimerEvent.TIMER, fn);
  timer.start();
  return timer;
}

function fitStage() {
  const scale = Math.min(innerWidth / W, innerHeight / H);
  stage.setDisplaySize(Math.floor(W * scale), Math.floor(H * scale));
}

function demoView() {
  if (!app.demo || (app.demo.phase === 'over' && app.demo.phaseTick > 180)) {
    app.demo = createState((Math.random() * 2 ** 32) >>> 0);
    app.demo.phase = 'play';
    app.demoMemory = app.demo.actors.map(createBotMemory);
  }
  const demo = app.demo;
  step(demo, demo.actors.map((a) => botInput(demo, a, app.demoMemory[a.id])));
  arena.spawnEffects(demo.events.splice(0), demo);
  return demo;
}

let lastFrame = getTimer();

function onEnterFrame() {
  const now = getTimer();
  const dt = Math.min(now - lastFrame, 100);
  lastFrame = now;
  if (!isHost) sendClientInput();

  let view = null;
  if (inGame()) {
    view = isHost
      ? app.state
      : app.snap && interpolate(app.prevSnap, app.snap, (performance.now() - app.snapAt) / (STEP_MS * SNAPSHOT_EVERY));
  }
  const attract = !view;
  if (attract) view = demoView();

  const { seats, names } = app.lobby;
  arena.update(view, {
    time: now,
    dt,
    attract,
    mySeat: mySeat(),
    labels: seats.map((owner) => (attract || owner === null ? null : names[owner])),
  });
}

function initStage() {
  stage.frameRate = TICK_RATE;
  stage.canvas = $('stage');
  stage.addChild(arena);
  stage.addEventListener(StageEvent.ENTER_FRAME, onEnterFrame);
  fitStage();
  window.addEventListener('resize', fitStage);
}

// --- Boot -------------------------------------------------------------------------

initUi();
initInput($('touch'));
initStage();
if (isHost) startHost();
else startClient();
renderLobby();
