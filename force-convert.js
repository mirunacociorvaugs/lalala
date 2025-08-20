// force-convert.js - Force reconvert all videos with maximum compatibility
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Get ffmpeg path
let ffmpegPath = 'ffmpeg';
try {
  const ffmpegInstaller = require('@ffmpeg-installer/ffmpeg');
  ffmpegPath = ffmpegInstaller.path;
} catch (e) {
  console.log('Using system ffmpeg');
}

const mediaDir = path.join(__dirname, 'playing_video');

async function forceConvertAll() {
  console.log('=====================================');
  console.log('FORCE CONVERTING ALL VIDEOS');
  console.log('=====================================');
  
  // Restore any .original files first
  const originalFiles = fs.readdirSync(mediaDir).filter(f => f.endsWith('.original'));
  for (const origFile of originalFiles) {
    const targetName = origFile.replace('.original', '');
    const origPath = path.join(mediaDir, origFile);
    const targetPath = path.join(mediaDir, targetName);
    
    if (fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
    }
    fs.renameSync(origPath, targetPath);
    console.log(`Restored original: ${targetName}`);
  }
  
  // Get all video files
  const files = fs.readdirSync(mediaDir).filter(f => {
    const ext = path.extname(f).toLowerCase();
    return ['.mp4', '.mov', '.mkv', '.avi', '.m4v', '.webm'].includes(ext) && 
           !f.startsWith('.');
  });
  
  for (const file of files) {
    console.log(`\nConverting: ${file}`);
    const filepath = path.join(mediaDir, file);
    const tempFile = path.join(mediaDir, `converted_${file}`);
    
    // Maximum compatibility settings
    const ffmpegArgs = [
      '-i', filepath,
      // Force baseline H.264 for MAXIMUM compatibility
      '-c:v', 'libx264',
      '-preset', 'slow',
      '-crf', '22',
      '-pix_fmt', 'yuv420p',
      '-profile:v', 'baseline',
      '-level', '3.0',
      '-refs', '1',
      '-bf', '0',
      '-g', '30',                  // GOP size
      '-keyint_min', '15',
      '-b:v', '1500k',            // Lower bitrate
      '-maxrate', '2000k',
      '-bufsize', '3000k',
      '-vf', 'scale=w=min(1280\\,iw):h=min(720\\,ih):force_original_aspect_ratio=decrease,format=yuv420p',
      '-movflags', '+faststart',
      '-strict', '-2',            // Allow experimental codecs
      // Audio
      '-c:a', 'aac',
      '-b:a', '128k',
      '-ar', '44100',
      '-ac', '2',
      '-y',
      tempFile
    ];
    
    const convert = spawn(ffmpegPath, ffmpegArgs);
    
    // Log stderr for debugging
    convert.stderr.on('data', (data) => {
      const str = data.toString();
      if (str.includes('time=')) {
        const time = str.match(/time=([^\s]+)/)?.[1];
        if (time) process.stdout.write('\r  Progress: ' + time);
      }
    });
    
    const success = await new Promise(resolve => {
      convert.on('close', code => {
        process.stdout.write('\n');
        resolve(code === 0);
      });
    });
    
    if (success) {
      // Backup and replace
      const backupFile = `${filepath}.original`;
      fs.renameSync(filepath, backupFile);
      fs.renameSync(tempFile, filepath);
      console.log(`✓ Converted successfully`);
      
      // Test the converted file
      const testProbe = spawn(ffmpegPath, ['-i', filepath, '-f', 'null', '-']);
      const testSuccess = await new Promise(resolve => {
        testProbe.on('close', code => resolve(code === 0));
      });
      
      if (!testSuccess) {
        console.log('⚠️  Converted file may have issues');
      }
    } else {
      console.log(`✗ Conversion failed`);
      if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
    }
  }
  
  console.log('\n=====================================');
  console.log('CONVERSION COMPLETE');
  console.log('Restart the server: npm start');
  console.log('=====================================');
}

forceConvertAll().catch(console.error);