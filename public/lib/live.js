// Finalized heads drive normal updates. The independent timer also covers a silent
// connection and browsers where the public WebSocket is blocked.
export function watchBlocks(refresh) {
  let socket, poll, reconnect;
  let height = 0;
  let pending = false;
  let reading = false;
  let active = false;

  async function read() {
    if (!active) return;
    if (reading) { pending = true; return; }
    reading = true;
    try {
      do {
        pending = false;
        clearTimeout(poll);
        await refresh();
      } while (active && pending);
    } finally {
      reading = false;
      if (active) poll = setTimeout(read, 20_000);
    }
  }

  function subscribe() {
    if (!active || !window.WebSocket) return;
    let ws;
    try { ws = new WebSocket('wss://lite.chain.opentensor.ai'); }
    catch { reconnect = setTimeout(subscribe, 20_000); return; }
    socket = ws;
    ws.onopen = () => ws.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'chain_subscribeFinalizedHeads', params: [] }));
    ws.onmessage = event => {
      if (socket !== ws) return;
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      const next = Number(message.params?.result?.number);
      if (message.method !== 'chain_finalizedHead' || !Number.isSafeInteger(next) || next <= height) return;
      height = next;
      read();
    };
    ws.onclose = () => { if (socket === ws && active) reconnect = setTimeout(subscribe, 5000); };
  }

  function stop() {
    active = false;
    pending = false;
    clearTimeout(poll);
    clearTimeout(reconnect);
    const previous = socket;
    socket = null;
    previous?.close();
  }

  function start() {
    stop();
    if (document.hidden) return;
    active = true;
    read();
    subscribe();
  }

  document.addEventListener('visibilitychange', start);
  window.addEventListener('online', start);
  window.addEventListener('pagehide', stop);
  window.addEventListener('pageshow', event => { if (event.persisted) start(); });
  start();
}
