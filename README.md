# Lanternfall

A 5v5 browser arena game with three ways to win, played peer-to-peer over
WebRTC. Open the page, copy the invite link, send it to friends. Seats nobody
takes are played by bots, so it also works solo.

No build step, no backend, no image or audio assets: plain HTML, CSS and
ES modules. The arena is drawn with [Flanvas](https://github.com/jacksonkr/Flanvas),
an ActionScript-3-style display list for the canvas.

## Inspiration and credit

This project started in 2017 as a hobby homage to
**[Killer Queen](https://www.killerqueenarcade.com/)**, the ten-player arcade
strategy platformer by BumbleBear Games, after playing the cabinet at a bar.
Lanternfall is a tribute to it. What it borrows is the shape of the play: two
teams of five, a single powerful leader with limited lives, workers who can
trade what they carry for an upgrade, shrines a leader can claim, and three
different victory conditions all in play at once.

Everything else here is original: the name, characters, art, arena and code.
Lanternfall is not affiliated with or endorsed by BumbleBear Games, and it
isn't a substitute for the real thing. If you get the chance,
[go find a cabinet](https://www.killerqueenarcade.com/) and play it with nine
other people.

## How to play

Two teams, **Ember** and **Tide**. Your team wins by doing any one of these:

| Victory | How |
| --- | --- |
| **Harvest** | Sprites carry 12 sparks from the bushes to your team's lantern. |
| **Duel** | Defeat the rival Keeper three times. |
| **Toll** | A Sprite pushes the Great Bell along the floor to your belfry. |

- **Keeper** (one per team) flies, strikes with a blade and can dive onto
  enemies from above. Three lives. A Keeper who touches a shrine claims it for
  their team: only that team's Sprites can use it until the rival Keeper takes
  it back (a fresh claim holds for ten seconds).
- **Sprites** (four per team) run and jump. Kneel at a shrine while holding a
  spark to trade it for an upgrade: a **blade shrine** turns the Sprite into a
  flying **Vanguard** who can fight but can no longer carry sparks or push the
  bell; the **gale shrine** at the top makes a Sprite faster. Kneel beside the
  bell to climb on, hold toward your side to push, jump to hop off.
- Two fighters who strike each other head-on parry and bounce apart.
- The arena wraps around at the left and right edges.

| Action | Keys |
| --- | --- |
| Move | `A` `D` or `←` `→` |
| Jump / flap | `W`, `↑` or `Space` |
| Kneel / dive | `S` or `↓` |
| Strike | `J`, `X` or `Shift` |
| Menu (swap seats mid-match) | `Esc` |

Touch devices get on-screen buttons.

## Run it locally

Requires Node 18+ (only for the dev server and tests; the game has no runtime
dependencies).

```
git clone https://github.com/jacksonkr/Killer-Queen
cd Killer-Queen
npm start        # http://localhost:3000
npm test         # simulation and bot tests
```

To try multiplayer on one machine, open the invite link in a second tab.

## Play with friends

An invite link only works if your friends can load the page, so the folder
needs to be on a public static host. The simplest option is GitHub Pages:
**Settings → Pages → Deploy from a branch → `main` / root**. After that:

1. Open `https://<you>.github.io/Killer-Queen/`. You are the host.
2. Click **Copy** next to the invite link and send it to up to nine friends.
3. Everyone picks a seat; press **Start match**.

Any other static host (Netlify, Cloudflare Pages, an S3 bucket, …) works the
same way.

## How the networking works

- The first player's browser is the **host**. It runs the whole simulation at
  60 Hz, plays the bots, and sends a compact snapshot to everyone 30 times a
  second.
- Players who open the invite link are **clients**. They send their inputs to
  the host and draw the snapshots they receive, interpolating between them.
- Connections are WebRTC data channels made with
  [PeerJS](https://peerjs.com/) (vendored in `vendor/`, MIT). The free PeerJS
  cloud broker is used only to introduce browsers to each other; game traffic
  goes directly between players.

Things to know:

- The room lives in the host's tab. If the host closes it, the match ends.
  The host keeps simulating in a background tab.
- There is no client-side prediction, so a client's controls feel as laggy as
  their connection to the host.
- Players behind strict corporate or carrier NATs may fail to connect.
- To use your own [PeerServer](https://github.com/peers/peerjs-server) instead
  of the public broker, add
  `?peerHost=example.com&peerPort=443&peerPath=/myapp` to the URL. The invite
  link carries those settings along.

## Flanvas

Everything on the canvas goes through Flanvas:

- **Display list.** The arena is a tree of `Sprite`s and `Shape`s
  (`js/view.js`): one object per character, shrine, bush, lantern and the
  bell, built once with the `graphics` API and then moved, flipped, shown or
  hidden each frame. Text is `TextField`s. The static scenery is flattened to
  a `Bitmap` with `BitmapData.draw`.
- **Frame loop.** The stage's `ENTER_FRAME` event drives every frame, and
  `stage.setDisplaySize` fits the 960×540 stage to the window.
- **Keyboard.** Keys arrive as stage `KeyboardEvent`s.
- **Tweens and timers.** Tweener animates the win banner, the countdown and
  sparks landing in a lantern; `Timer` runs the network heartbeats.

What deliberately stays outside Flanvas: the simulation, bots and networking
(they never touch the canvas, and the tests run them in Node), the lobby
(real HTML inputs and links), the on-screen touch buttons (they need
multi-touch), the host's simulation clock (a worker timer, so it keeps running
in a background tab) and the synthesized sound effects.

## Project layout

```
index.html        page and lobby markup
css/style.css     lobby and overlay styles
js/level.js       arena layout and tuning constants
js/sim.js         the game simulation (pure, no DOM) and snapshot packing
js/bots.js        bot AI and platform pathfinding
js/view.js        the arena as a Flanvas display list (all art is drawn in code)
js/input.js       keyboard (Flanvas stage events) and touch input
js/net.js         PeerJS host/client transport
js/sfx.js         synthesized sound effects
js/main.js        lobby UI, Flanvas stage setup, host loop, client playback
server.js         zero-dependency static server for development
test/             node:test suite for the simulation and bots
vendor/           Flanvas runtime and Tweener (commit 271416d), PeerJS 1.5.5
```

## History

The original 2017 prototype (Node, Socket.IO, DOM elements positioned from
server state) is still in this repository's history and on the `dev` branch.
The 2026 rewrite replaced it with the static, peer-to-peer version described
above.

## License

ISC. Flanvas and PeerJS are MIT licensed; see `vendor/peerjs.LICENSE` for PeerJS.
