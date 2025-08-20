import { state } from './state.js';
import { connectWs, hello } from './ws.js';
import { fetchNow, updateOffset } from './time.js';
import { extractVideoId } from './youtube.js';
import { handleSync } from './player.js';
import { goFullscreen } from './fullscreen.js';

const $ = (s) => document.querySelector(s);
const clientsCountEl = $('#clientsCount');
const connStatus = $('#connStatus');
const offsetEl = $('#offset');
const deviceIndexEl = $('#deviceIndex');
const rowsEl = $('#rows');
const colsEl = $('#cols');
const totalEl = $('#total');
const modeEl = $('#mode');
const srcEl = $('#source');
const serverRow = $('#serverRow');
const serverFile = $('#serverFile');
const serverHint = $('#serverHint');
const urlRow = $('#urlRow');
const mediaUrlEl = $('#mediaUrl');
const startAtEl = $('#startAt');
const syncBtn = $('#sync');
const fullscreenBtn = $('#fullscreenBtn');
const playerContainer = $('#playerContainer');

// Update total when rows/cols change
function updateTotal() {
  const rows = Number(rowsEl.value) || 1;
  const cols = Number(colsEl.value) || 1;
  totalEl.value = rows * cols;
}
rowsEl.addEventListener('input', updateTotal);
colsEl.addEventListener('input', updateTotal);
updateTotal();

// Source type switcher
srcEl.addEventListener('change', () => {
  const val = srcEl.value;
  if (val === 'server') {
    serverRow.classList.remove('hidden');
    urlRow.classList.add('hidden');
  } else {
    serverRow.classList.add('hidden');
    urlRow.classList.remove('hidden');
  }
});
srcEl.dispatchEvent(new Event('change'));

// Load server media files
async function loadLocalMedia() {
  try {
    const r = await fetch('/local-media', { cache: 'no-store' });
    const j = await r.json();
    serverFile.innerHTML = '';
    if (j.files && j.files.length) {
      for (const f of j.files) {
        const opt = document.createElement('option');
        opt.value = f.url;
        opt.textContent = f.name;
        serverFile.appendChild(opt);
      }
      serverHint.textContent = `${j.files.length} file(s) found`;
    } else {
      serverHint.textContent = 'No files in playing_video/. Add MP4/M3U8 etc.';
    }
  } catch {
    serverHint.textContent = 'Error listing local media';
  }
}
loadLocalMedia();

// WebSocket connection
let ws = null;
let lastSyncPayload = null;

connectWs().then(sock => {
  ws = sock;
  connStatus.textContent = 'Connected';
  hello(ws, 'admin');
  
  ws.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'COUNT') {
        clientsCountEl.textContent = String(msg.clients);
      } else if (msg.type === 'SYNC') {
        // Admin also receives and plays the sync like any client
        lastSyncPayload = msg;
        const idx = Number(deviceIndexEl.value) || 0;
        handleSync(msg, idx, playerContainer, { isAdmin: true });
      }
    } catch (e) {
      console.error('Message handling error:', e);
    }
  };
  
  ws.onclose = () => {
    connStatus.textContent = 'Disconnected';
  };
});

// Time sync
updateOffset(state, offsetEl);

// Sync button - broadcasts to ALL devices including this admin
syncBtn.onclick = async () => {
  if (!ws) return alert('WebSocket not connected yet');
  
  const { now } = await fetchNow();
  const startTimeEpoch = now + 1000; // T+1s (quick start!)

  const layout = {
    rows: Number(rowsEl.value),
    cols: Number(colsEl.value),
    total: Number(totalEl.value),
    mode: modeEl.value
  };

  let video;
  if (srcEl.value === 'server') {
    if (!serverFile.value) return alert('No server file selected');
    video = { type: 'server', url: serverFile.value };
  } else if (srcEl.value === 'youtube') {
    const url = mediaUrlEl.value.trim();
    const vid = extractVideoId(url);
    if (!vid) return alert('Invalid YouTube URL');
    video = { type: 'youtube', url, videoId: vid };
  } else {
    const url = mediaUrlEl.value.trim();
    if (!url) return alert('Enter a direct URL');
    video = { type: 'direct', url };
  }

  const payload = {
    type: 'SYNC',
    layout,
    video,
    startAtPosSeconds: Number(startAtEl.value) || 0,
    startTimeEpoch,
    version: Date.now(),
    fullscreen: true
  };

  // Store for potential re-use
  lastSyncPayload = payload;

  // Broadcast to everyone (including self via WebSocket echo)
  try {
    ws.send(JSON.stringify(payload));
    alert(`SYNC sent! All devices start in 1 second.\nMake sure Device Index is set correctly for each screen.`);
  } catch (e) {
    console.error('Failed to send sync:', e);
    alert('Failed to send sync command');
  }
};

// Manual fullscreen button
fullscreenBtn.onclick = () => {
  goFullscreen(playerContainer);
};