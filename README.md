# Sync Wall v2 (No PIN, Local or Link Source, Auto-Fullscreen)
Run one Node.js server; TVs just use their browser.

## Run
```bash
cd sync-wall-unified-v2
npm install
npm start
# visit http://<PC-IP>:8080/admin.html and /client.html
```

## Local video
Put MP4/M3U8/etc. files into `playing_video/`. The server serves them at `/media/<filename>` and lists them at `/local-media` for the Admin dropdown.

## Sync
Admin picks layout + source (server file or link), hits **Sync (10s) & Fullscreen**. All clients go fullscreen (best-effort) and start together.
