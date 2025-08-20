// install-ffmpeg.js - Automatically installs ffmpeg binaries
import { createRequire } from 'module';
const require = createRequire(import.meta.url);

try {
  const ffmpegPath = require('@ffmpeg-installer/ffmpeg').path;
  console.log('✓ FFmpeg binary installed at:', ffmpegPath);
} catch (error) {
  console.error('Failed to install ffmpeg:', error);
}