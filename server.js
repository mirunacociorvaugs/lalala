import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';
import fs from 'fs';
import { spawn } from 'child_process';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Get ffmpeg path from the installer package
let ffmpegPath = 'ffmpeg';
let ffprobePath = 'ffprobe';

try {
  const ffmpegInstaller = require('@ffmpeg-installer/ffmpeg');
  ffmpegPath = ffmpegInstaller.path;
  ffprobePath = ffmpegInstaller.path.replace('ffmpeg', 'ffprobe');
  console.log('Using bundled ffmpeg from:', ffmpegPath);
} catch (e) {
  console.log('Using system ffmpeg (if available)');
}

const app = express();
app.use(express.json());

// CORS middleware for all routes
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Range');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

// Serve static UI
const pub = path.join(__dirname, 'public');
app.use(express.static(pub));

// Serve local media from playing_video/
const mediaDir = path.join(__dirname, 'playing_video');
if (!fs.existsSync(mediaDir)) fs.mkdirSync(mediaDir, { recursive: true });

// Auto-convert videos on startup
async function autoConvertVideos() {
  console.log('=====================================');
  console.log('Checking videos for compatibility...');
  console.log('=====================================');
  
  // Clean up any temp files from previous runs
  const tempFiles = fs.readdirSync(mediaDir).filter(f => f.startsWith('temp_'));
  for (const tempFile of tempFiles) {
    fs.unlinkSync(path.join(mediaDir, tempFile));
    console.log(`Cleaned up temp file: ${tempFile}`);
  }
  
  // Check if ffmpeg is available
  const checkFfmpeg = spawn(ffmpegPath, ['-version']);
  const ffmpegAvailable = await new Promise(resolve => {
    checkFfmpeg.on('close', code => resolve(code === 0));
    checkFfmpeg.on('error', () => resolve(false));
  });
  
  if (!ffmpegAvailable) {
    console.log('⚠️  FFmpeg not found!');
    console.log('   Run: npm install');
    console.log('   This will install ffmpeg automatically');
    return;
  }
  
  console.log('✓ FFmpeg is available');
  
  const files = fs.readdirSync(mediaDir).filter(f => {
    const ext = path.extname(f).toLowerCase();
    return ['.mp4', '.mov', '.mkv', '.avi', '.m4v', '.webm'].includes(ext) && 
           !f.startsWith('.') && 
           !f.startsWith('temp_') &&
           !f.endsWith('.original');
  });
  
  if (files.length === 0) {
    console.log('No video files found in playing_video/');
    console.log('=====================================');
    return;
  }
  
  for (const file of files) {
    const filepath = path.join(mediaDir, file);
    
    // Check if video needs conversion using ffprobe
    const probe = spawn(ffprobePath, [
      '-v', 'error',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=codec_name,width,height',
      '-of', 'json',
      filepath
    ]);
    
    let probeOutput = '';
    probe.stdout.on('data', data => probeOutput += data);
    probe.stderr.on('data', data => {
      // Ignore stderr unless it's an error
      const msg = data.toString();
      if (msg.includes('Invalid') || msg.includes('Error')) {
        console.error('Probe error:', msg);
      }
    });
    
    const probeResult = await new Promise(resolve => {
      probe.on('close', () => {
        try {
          const json = JSON.parse(probeOutput);
          const stream = json.streams?.[0];
          resolve({
            codec: stream?.codec_name || 'unknown',
            width: stream?.width || 0,
            height: stream?.height || 0
          });
        } catch {
          resolve({ codec: 'unknown', width: 0, height: 0 });
        }
      });
      probe.on('error', () => resolve({ codec: 'error', width: 0, height: 0 }));
    });
    
    console.log(`${file}: ${probeResult.codec} (${probeResult.width}x${probeResult.height})`);
    
    // ALWAYS convert non-h264 OR files that previously failed (unknown/error codec)
    const needsConversion = probeResult.codec !== 'h264' || 
                           probeResult.codec === 'unknown' ||
                           probeResult.codec === 'error' ||
                           probeResult.width > 1920 || 
                           probeResult.height > 1920;
    
    if (needsConversion) {
      console.log(`Converting ${file} (${probeResult.codec} → h264)...`);
      
      const tempFile = path.join(mediaDir, `temp_${Date.now()}_${file}`);
      
      // Build ffmpeg command with MAXIMUM compatibility settings
      const ffmpegArgs = [
        '-i', filepath,
        // Video codec settings for maximum compatibility
        '-c:v', 'libx264',
        '-preset', 'slow',           // Better compression and compatibility
        '-crf', '23',
        '-pix_fmt', 'yuv420p',       // CRITICAL for browser compatibility
        '-profile:v', 'baseline',    // MOST compatible profile (not main or high)
        '-level', '3.0',             // Lower level for better compatibility
        '-refs', '1',                // Single reference frame
        '-bf', '0',                  // No B-frames for baseline profile
        '-b:v', '2M',                // Constrain bitrate
        '-maxrate', '2M',            // Maximum bitrate
        '-bufsize', '4M',            // Buffer size
        '-movflags', '+faststart',   // Web optimization
        '-max_muxing_queue_size', '9999',
      ];
      
      // Scale down if > 1080p for better performance
      if (probeResult.width > 1920 || probeResult.height > 1080) {
        ffmpegArgs.push('-vf', 'scale=w=min(1920\\,iw):h=min(1080\\,ih):force_original_aspect_ratio=decrease');
        console.log('  Scaling down to 1080p max...');
      }
      
      // Audio settings
      ffmpegArgs.push(
        '-c:a', 'aac',
        '-b:a', '128k',
        '-ar', '44100',              // Standard sample rate
        '-ac', '2',                  // Stereo
        '-y',
        tempFile
      );
      
      // Convert to H.264
      const convert = spawn(ffmpegPath, ffmpegArgs);
      
      // Log progress
      convert.stderr.on('data', (data) => {
        const str = data.toString();
        if (str.includes('time=')) {
          const time = str.match(/time=([^\s]+)/)?.[1];
          if (time) {
            process.stdout.write('\r  Converting... ' + time);
          }
        }
      });
      
      const success = await new Promise(resolve => {
        convert.on('close', code => {
          process.stdout.write('\n');
          resolve(code === 0);
        });
        convert.on('error', (err) => {
          console.error('Conversion error:', err);
          resolve(false);
        });
      });
      
      if (success) {
        // Backup original and replace
        const backupFile = `${filepath}.original`;
        if (!fs.existsSync(backupFile)) {
          fs.renameSync(filepath, backupFile);
        } else {
          fs.unlinkSync(filepath);
        }
        fs.renameSync(tempFile, filepath);
        console.log(`✓ Converted ${file}`);
      } else {
        console.log(`✗ Failed to convert ${file}`);
        if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
      }
    } else if (probeResult.codec === 'h264') {
      console.log(`✓ ${file} already compatible (h264)`);
    } else {
      console.log(`⚠️  ${file} has unknown codec, may not play`);
    }
  }
  
  console.log('=====================================');
  console.log('Video compatibility check complete!');
  console.log('=====================================');
}

// Run auto-conversion on startup
autoConvertVideos().catch(err => {
  console.error('Auto-conversion error:', err);
});

// Custom video streaming endpoint with range support
app.get('/media/:filename', (req, res) => {
  const filename = decodeURIComponent(req.params.filename);
  const filepath = path.join(mediaDir, filename);
  
  // Check if file exists
  if (!fs.existsSync(filepath)) {
    return res.status(404).send('File not found');
  }
  
  const stat = fs.statSync(filepath);
  const fileSize = stat.size;
  const range = req.headers.range;
  
  // Set content type
  const ext = path.extname(filename).toLowerCase();
  const contentTypes = {
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.ogg': 'video/ogg',
    '.m4v': 'video/mp4',
    '.mov': 'video/quicktime',
    '.mkv': 'video/x-matroska',
    '.m3u8': 'application/vnd.apple.mpegurl'
  };
  
  const contentType = contentTypes[ext] || 'video/mp4';
  
  if (range) {
    // Parse Range header
    const parts = range.replace(/bytes=/, "").split("-");
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
    const chunksize = (end - start) + 1;
    
    const file = fs.createReadStream(filepath, { start, end });
    const head = {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunksize,
      'Content-Type': contentType,
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-cache'
    };
    
    res.writeHead(206, head);
    file.pipe(res);
  } else {
    const head = {
      'Content-Length': fileSize,
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-cache'
    };
    res.writeHead(200, head);
    fs.createReadStream(filepath).pipe(res);
  }
});

// List local media files
app.get('/local-media', (_req, res) => {
  try {
    const exts = new Set(['.mp4', '.m4v', '.mov', '.webm', '.mkv', '.m3u8', '.ogg']);
    const files = fs.readdirSync(mediaDir)
      .filter(f => {
        const ext = path.extname(f).toLowerCase();
        return exts.has(ext) && !f.startsWith('.');
      })
      .map(name => ({ 
        name, 
        url: `/media/${encodeURIComponent(name)}`,
        size: fs.statSync(path.join(mediaDir, name)).size
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    
    console.log(`Found ${files.length} media files:`, files.map(f => f.name));
    res.json({ files });
  } catch (e) {
    console.error('Error listing media:', e);
    res.status(500).json({ error: String(e) });
  }
});

// Time + health
app.get('/time', (_req, res) => res.json({ now: Date.now() }));
app.get('/health', (_req, res) => res.json({ status: 'ok' }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

// Track connections + roles so Admin sees client count (excluding admin)
const clients = new Set();

/** Count only clients (not admin) */
function countClientsOnly() {
  let n = 0;
  for (const s of clients) if (s.role === 'client') n++;
  return n;
}

function broadcast(obj) {
  const msg = JSON.stringify(obj);
  for (const s of clients) {
    if (s.readyState === 1) { 
      try { s.send(msg); } catch (e) {
        console.error('Broadcast error:', e);
      }
    }
  }
}

function broadcastCount() {
  broadcast({ type: 'COUNT', clients: countClientsOnly() });
}

wss.on('connection', (ws) => {
  console.log('New WebSocket connection');
  /** @type {any} */ (ws).role = undefined;
  clients.add(ws);

  ws.on('message', (raw) => {
    let msg;
    try { 
      msg = JSON.parse(String(raw)); 
    } catch (e) { 
      console.error('Invalid message:', e);
      return; 
    }

    switch (msg.type) {
      case 'HELLO': {
        // msg.role = 'admin' | 'client'
        /** @type {any} */ (ws).role = (msg.role === 'client') ? 'client' : 'admin';
        console.log(`Client identified as: ${ws.role}`);
        broadcastCount();
        break;
      }
      case 'SYNC': {
        // Admin sends SYNC via WS; rebroadcast to everyone (including admin)
        console.log('Broadcasting SYNC command:', msg);
        broadcast(msg);
        break;
      }
      case 'PING': {
        try { ws.send(JSON.stringify({ type: 'PONG', t: Date.now() })); } catch {}
        break;
      }
      default: 
        console.log('Unknown message type:', msg.type);
        break;
    }
  });

  ws.on('close', () => { 
    console.log('WebSocket disconnected');
    clients.delete(ws); 
    broadcastCount(); 
  });
  
  ws.on('error', (e) => { 
    console.error('WebSocket error:', e);
    clients.delete(ws); 
    broadcastCount(); 
  });
});

// Optional REST trigger for SYNC (not required)
app.post('/sync', (req, res) => { 
  broadcast({ type: 'SYNC', ...req.body }); 
  res.json({ ok: true }); 
});

const PORT = process.env.PORT || 8080;
server.listen(PORT, () => {
  console.log('=====================================');
  console.log('Sync-wall unified v2 running');
  console.log('=====================================');
  console.log('Server:  http://0.0.0.0:' + PORT);
  console.log('Admin:   http://<your-ip>:' + PORT + '/admin.html');
  console.log('Client:  http://<your-ip>:' + PORT + '/client.html');
  console.log('=====================================');
  console.log('Media directory:', mediaDir);
  console.log('Place video files in:', mediaDir);
  console.log('=====================================');
});