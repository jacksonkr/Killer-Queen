// WebRTC transport built on PeerJS (vendor/peerjs.min.js, loaded as window.Peer).
//
// One browser hosts: it owns the simulation and registers on the PeerJS broker
// under an id derived from the room code. Everyone else opens a data channel
// straight to the host. The broker only introduces peers; game traffic is
// peer-to-peer.

const ID_PREFIX = 'lanternfall-v2-';
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function randomCode(length = 5) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

export const cleanCode = (code) =>
  String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);

/**
 * PeerJS options. By default the public PeerJS cloud broker is used; add
 * ?peerHost=example.com&peerPort=443&peerPath=/myapp to the page URL to use
 * a self-hosted PeerServer instead.
 */
function peerOptions() {
  const q = new URLSearchParams(location.search);
  const options = { debug: 1 };
  if (q.get('peerHost')) {
    options.host = q.get('peerHost');
    options.port = Number(q.get('peerPort')) || 443;
    options.path = q.get('peerPath') || '/';
    options.secure = q.get('peerSecure') !== '0';
  }
  return options;
}

const hasPeerJs = () => typeof window.Peer === 'function';

/**
 * Host side. Callbacks: onReady(code), onJoin(id), onLeave(id),
 * onMessage(id, msg), onStatus(text).
 */
export function hostRoom(handlers) {
  const conns = new Map();
  let peer = null;
  let closed = false;
  let nextId = 1;

  function open(code, attempt = 0) {
    if (closed) return;
    if (!hasPeerJs()) {
      handlers.onStatus('Networking library failed to load — playing offline.');
      return;
    }
    handlers.onStatus('Opening room…');
    peer = new window.Peer(ID_PREFIX + code, peerOptions());
    peer.on('open', () => handlers.onReady(code));
    peer.on('connection', (conn) => {
      const id = 'c' + nextId++;
      conn.on('open', () => {
        conns.set(id, conn);
        handlers.onJoin(id);
      });
      conn.on('data', (msg) => {
        if (conns.get(id) === conn && msg && typeof msg === 'object') handlers.onMessage(id, msg);
      });
      const drop = () => {
        if (conns.get(id) !== conn) return;
        conns.delete(id);
        handlers.onLeave(id);
      };
      conn.on('close', drop);
      conn.on('error', drop);
    });
    peer.on('disconnected', () => {
      // Lost the broker, not the players. Existing channels keep working;
      // reconnect so new players can still find the room.
      if (closed) return;
      handlers.onStatus('Reconnecting to the lobby service…');
      setTimeout(() => !closed && !peer.destroyed && peer.reconnect(), 2000);
    });
    peer.on('error', (err) => {
      if (err.type === 'unavailable-id' && attempt < 5) {
        peer.destroy();
        open(randomCode(), attempt + 1);
      } else if (err.type !== 'peer-unavailable') {
        handlers.onStatus(`Can't reach the lobby service (${err.type}). Invites are offline; you can still play with bots.`);
      }
    });
  }

  open(randomCode());

  return {
    send(id, msg) {
      const conn = conns.get(id);
      if (conn?.open) conn.send(msg);
    },
    broadcast(msg) {
      for (const conn of conns.values()) if (conn.open) conn.send(msg);
    },
    /** Disconnect one player; onLeave fires as if they had left. */
    drop(id) {
      conns.get(id)?.close();
    },
    close() {
      closed = true;
      peer?.destroy();
    },
  };
}

/**
 * Client side. Callbacks: onOpen(), onMessage(msg), onClose(reason),
 * onStatus(text).
 */
export function joinRoom(code, handlers) {
  let conn = null;
  let done = false;
  const fail = (reason) => {
    if (done) return;
    done = true;
    peer?.destroy();
    handlers.onClose(reason);
  };

  if (!hasPeerJs()) {
    queueMicrotask(() => fail('The networking library failed to load.'));
    return { send() {}, close() {} };
  }

  handlers.onStatus('Connecting…');
  const peer = new window.Peer(peerOptions());
  const timeout = setTimeout(() => fail('Timed out connecting to the host.'), 20000);

  peer.on('open', () => {
    conn = peer.connect(ID_PREFIX + code, { reliable: true, serialization: 'json' });
    conn.on('open', () => {
      clearTimeout(timeout);
      handlers.onOpen();
    });
    conn.on('data', (msg) => {
      if (msg && typeof msg === 'object') handlers.onMessage(msg);
    });
    conn.on('close', () => fail('The host closed the room.'));
    conn.on('error', () => fail('The connection to the host failed.'));
  });
  peer.on('error', (err) => {
    clearTimeout(timeout);
    fail(err.type === 'peer-unavailable'
      ? `Room ${code} wasn't found. The host may have closed their tab.`
      : `Connection problem (${err.type}).`);
  });

  return {
    send(msg) {
      if (conn?.open) conn.send(msg);
    },
    close() {
      done = true;
      clearTimeout(timeout);
      peer.destroy();
    },
  };
}
