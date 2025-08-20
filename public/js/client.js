import { state } from './state.js';
import { connectWs, hello } from './ws.js';
import { updateOffset } from './time.js';
import { handleSync } from './player.js';
import { goFullscreen } from './fullscreen.js';

const $ = (s) => document.querySelector(s);
const deviceIndexEl = $('#deviceIndex');
const connStatus = $('#connStatus');
const offsetEl = $('#offset');
const fullscreenBtn = $('#fullscreenBtn');
const playerContainer = $('#playerContainer');

let ws = null;
let lastSyncPayload = null;

connectWs().then(sock => {
  ws = sock;
  connStatus.textContent = 'Connected';
  hello(ws, 'client');
  
  ws.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'SYNC') {
        lastSyncPayload = msg;
        const idx = Number(deviceIndexEl.value) || 0;
        console.log(`Client received SYNC, playing as index ${idx}`);
        handleSync(msg, idx, playerContainer, { isAdmin: false });
      }
    } catch (e) {
      console.error('Message handling error:', e);
    }
  };
  
  ws.onclose = () => {
    connStatus.textContent = 'Disconnected';
  };
});

// Time sync for accurate playback
updateOffset(state, offsetEl);

// Manual fullscreen button
fullscreenBtn.onclick = () => {
  goFullscreen(playerContainer);
};