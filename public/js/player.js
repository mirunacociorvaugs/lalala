import { state } from './state.js';
import { loadYouTubeApi, extractVideoId } from './youtube.js';
import { goFullscreen, isFullscreen } from './fullscreen.js';

export async function handleSync(payload, deviceIndex, container, options = {}) {
  const { layout, video, startAtPosSeconds = 0, startTimeEpoch, fullscreen } = payload;
  const { isAdmin = false } = options;

  console.log('handleSync received:', { layout, video, deviceIndex });
  console.log(`Playing as device index ${deviceIndex} in ${layout.rows}x${layout.cols} grid`);

  // Auto-fullscreen if requested (best-effort)
  if (fullscreen && !isFullscreen()) {
    setTimeout(() => goFullscreen(container), 100);
  }

  // Clear container and set up wrapper structure
  container.innerHTML = '';
  
  // Create the video wrapper that maintains aspect ratio
  const wrapper = document.createElement('div');
  wrapper.className = 'video-wrapper';
  container.appendChild(wrapper);

  // Calculate position in grid
  const row = Math.floor(deviceIndex / layout.cols);
  const col = deviceIndex % layout.cols;
  
  // Apply scaling and translation based on mode
  let scaler;
  if (layout.mode === 'WALL') {
    // WALL mode: Each device shows a portion of the video
    scaler = document.createElement('div');
    scaler.className = 'scaler';
    
    // Scale up the video to fill the entire wall
    const scaleX = layout.cols;
    const scaleY = layout.rows;
    
    // Translate to show only this device's portion
    // Using percentage-based translation for proper cropping
    const translateX = -(col * (100 / scaleX));
    const translateY = -(row * (100 / scaleY));
    
    scaler.style.cssText = `
      position: absolute;
      top: 0;
      left: 0;
      width: ${scaleX * 100}%;
      height: ${scaleY * 100}%;
      transform: translate(${translateX}%, ${translateY}%);
      transform-origin: top left;
      overflow: hidden;
    `;
    
    wrapper.appendChild(scaler);
    console.log(`Wall mode: Scale ${scaleX}x${scaleY}, Translate (${translateX}%, ${translateY}%)`);
  } else {
    // INDIVIDUAL mode: Each device shows the full video
    scaler = document.createElement('div');
    scaler.className = 'scaler';
    scaler.style.cssText = `
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
    `;
    wrapper.appendChild(scaler);
  }

  // Compute delay for synchronized start
  const currentServerTime = Date.now() + (state.offset || 0);
  const delay = Math.max(0, startTimeEpoch - currentServerTime);
  
  console.log(`Starting in ${delay}ms, showing portion (${col},${row}) of ${layout.cols}x${layout.rows}`);

  // Helper functions for drift correction
  const driftIntervalMs = 1000; // Check every second
  const maxDriftSec = 0.5; // More tolerance to avoid interrupting playback

  function targetSeconds() {
    const elapsed = (Date.now() + (state.offset || 0)) - startTimeEpoch;
    return (elapsed / 1000) + startAtPosSeconds;
  }

  // YouTube player
  async function playYouTube() {
    await loadYouTubeApi();
    const vid = video.videoId || extractVideoId(video.url) || '';
    
    const playerDiv = document.createElement('div');
    playerDiv.id = 'yt-' + Math.random().toString(36).slice(2);
    playerDiv.style.cssText = `
      width: 100%;
      height: 100%;
      position: absolute;
      top: 0;
      left: 0;
    `;
    scaler.appendChild(playerDiv);

    let ytPlayer;
    // eslint-disable-next-line no-undef
    ytPlayer = new YT.Player(playerDiv.id, {
      videoId: vid,
      playerVars: {
        autoplay: 1,
        controls: 0,
        modestbranding: 1,
        playsinline: 1,
        rel: 0,
        showinfo: 0,
        origin: location.origin
      },
      events: {
        onReady: (event) => {
          const player = event.target;
          player.mute(); // Ensure autoplay works
          player.seekTo(startAtPosSeconds, true);
          
          // Start after delay
          setTimeout(() => {
            player.playVideo();
            console.log('YouTube playback started');
          }, delay);
        },
        onError: (event) => {
          console.error('YouTube player error:', event.data);
        }
      }
    });

    // Drift correction
    let lastYtSyncTime = Date.now();
    const driftTimer = setInterval(() => {
      try {
        if (ytPlayer && ytPlayer.getCurrentTime && ytPlayer.getPlayerState) {
          // Only sync if actually playing (state 1)
          const state = ytPlayer.getPlayerState();
          if (state === 1) { // YT.PlayerState.PLAYING
            const current = ytPlayer.getCurrentTime();
            const target = targetSeconds();
            const drift = Math.abs(current - target);
            
            // Only correct if significant drift AND enough time passed
            const timeSinceLastSync = Date.now() - lastYtSyncTime;
            if (drift > maxDriftSec && timeSinceLastSync > 2000) {
              console.log(`YT drift correction: ${drift.toFixed(2)}s`);
              ytPlayer.seekTo(target, true);
              lastYtSyncTime = Date.now();
            }
          }
        }
      } catch (e) {
        console.error('YT drift correction error:', e);
      }
    }, driftIntervalMs);

    return () => clearInterval(driftTimer);
  }

  // Direct video player (server files or direct URLs)
  async function playDirect() {
    const videoEl = document.createElement('video');
    
    // Ensure we're using the correct URL
    const videoUrl = video.url || video;
    console.log('Loading video from:', videoUrl);
    console.log('Full video object:', video);
    
    // Set up the video element first
    videoEl.style.cssText = `
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      background: #000;
    `;
    
    // Attach to DOM first
    scaler.appendChild(videoEl);
    
    // Then set properties
    videoEl.preload = 'auto';
    videoEl.muted = true;
    videoEl.playsInline = true;
    videoEl.controls = false;
    videoEl.loop = false;
    
    // Set source last
    videoEl.src = videoUrl;
    


    // Set initial position when metadata loads
    videoEl.addEventListener('loadedmetadata', () => {
      videoEl.currentTime = startAtPosSeconds;
      console.log(`Video ready, duration: ${videoEl.duration}s`);
    });

    // Start playback after delay
    setTimeout(() => {
      videoEl.play().then(() => {
        console.log('Video playback started');
      }).catch(err => {
        console.error('Playback failed:', err);
        // Retry with user interaction hint
        const retryDiv = document.createElement('div');
        retryDiv.style.cssText = `
          position: absolute;
          top: 50%;
          left: 50%;
          transform: translate(-50%, -50%);
          background: rgba(0,0,0,0.8);
          color: white;
          padding: 20px;
          border-radius: 8px;
          cursor: pointer;
          z-index: 1000;
        `;
        retryDiv.textContent = 'Click to start playback';
        retryDiv.onclick = () => {
          videoEl.play();
          retryDiv.remove();
        };
        wrapper.appendChild(retryDiv);
      });
    }, delay);

    // Drift correction for direct video
    const driftTimer = setInterval(() => {
      try {
        const current = videoEl.currentTime;
        const target = targetSeconds();
        const drift = Math.abs(current - target);
        
        if (drift > maxDriftSec && !videoEl.paused) {
          console.log(`Correcting drift: ${drift.toFixed(2)}s`);
          videoEl.currentTime = target;
        }
      } catch (e) {
        console.error('Drift correction error:', e);
      }
    }, driftIntervalMs);

    // Error handling
    videoEl.addEventListener('error', (e) => {
      console.error('Video error:', e);
      console.error('Failed URL:', video.url);
      console.error('Video object:', video);
      const errorDiv = document.createElement('div');
      errorDiv.style.cssText = `
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        color: #ff6b6b;
        text-align: center;
        font-size: 16px;
        padding: 20px;
        background: rgba(0,0,0,0.8);
        border-radius: 8px;
        max-width: 80%;
      `;
      errorDiv.innerHTML = `
        <div>Video failed to load</div>
        <div style="font-size: 12px; margin-top: 10px; opacity: 0.8;">
          ${video.url}
        </div>
        <div style="font-size: 12px; margin-top: 5px; opacity: 0.6;">
          Check if the file exists and is accessible
        </div>
      `;
      wrapper.appendChild(errorDiv);
    });

    return () => clearInterval(driftTimer);
  }

  // Choose player type
  if (video.type === 'youtube') {
    return playYouTube();
  } else {
    // Both 'server' and 'direct' use HTML5 video
    return playDirect();
  }
}