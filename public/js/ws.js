export function connectWs() {
  return new Promise((resolve, reject) => {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const url = proto + '://' + location.host + '/ws';
    const ws = new WebSocket(url);
    let settled = false;
    ws.onopen = () => { settled = true; resolve(ws); };
    ws.onerror = (e) => { if (!settled) reject(e); };
  });
}

export function hello(ws, role) {
  try { ws.send(JSON.stringify({ type: 'HELLO', role })); } catch {}
}
