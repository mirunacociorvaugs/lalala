export function ensureScaler(container) {
  let scaler = container.querySelector('.scaler');
  if (!scaler) {
    scaler = document.createElement('div');
    scaler.className = 'scaler';
    scaler.style.width = '100%';
    scaler.style.height = '100%';
    scaler.style.willChange = 'transform';
    container.innerHTML = '';
    container.appendChild(scaler);
  }
  return scaler;
}

export function applyLayout(layout, index, container) {
  const scaler = ensureScaler(container);
  const r = Math.floor(index / layout.cols);
  const c = index % layout.cols;
  const scale = Math.max(layout.rows, layout.cols);
  const tx = -(c * 100);
  const ty = -(r * 100);
  scaler.style.transform = `scale(${scale}) translate(${tx}%, ${ty}%)`;
  scaler.style.transformOrigin = 'top left';
  container.style.overflow = 'hidden';
  container.style.background = '#000';
  return scaler;
}
