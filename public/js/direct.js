export function createVideoEl(src) {
    const video = document.createElement('video');
    video.src = src;
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    video.controls = false;
    video.loop = false;
    
    // Ensure proper sizing
    video.style.position = 'absolute';
    video.style.top = '0';
    video.style.left = '0';
    video.style.width = '100%';
    video.style.height = '100%';
    video.style.objectFit = 'cover';
    video.style.backgroundColor = '#000';
    
    // Add error handling
    video.addEventListener('error', (e) => {
        console.error('Video error:', e);
        const errorDiv = document.createElement('div');
        errorDiv.style.cssText = `
            position: absolute;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            color: #ff6b6b;
            text-align: center;
            font-size: 16px;
        `;
        errorDiv.textContent = 'Video failed to load';
        video.parentNode?.appendChild(errorDiv);
    });
    
    return video;
}