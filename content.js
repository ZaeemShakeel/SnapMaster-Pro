// Content script with stitching support
console.log('📸 SnapMaster Pro loaded with auto-scroll');

// Add floating indicator with orange theme
const indicator = document.createElement('div');
indicator.style.cssText = `
  position: fixed;
  top: 20px;
  right: 20px;
  background: linear-gradient(135deg, #ff6b35 0%, #f7931e 100%);
  color: white;
  padding: 8px 16px;
  border-radius: 12px;
  font-size: 13px;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  z-index: 999999;
  pointer-events: none;
  box-shadow: 0 4px 20px rgba(255, 107, 53, 0.4);
  opacity: 0;
  transition: opacity 0.5s ease, transform 0.3s ease;
  transform: translateY(-10px);
  font-weight: 500;
`;
indicator.innerHTML = '📸 SnapMaster Pro';
document.body.appendChild(indicator);

// Show indicator with animation
setTimeout(() => {
  indicator.style.opacity = '1';
  indicator.style.transform = 'translateY(0)';
  setTimeout(() => {
    indicator.style.opacity = '0';
    indicator.style.transform = 'translateY(-10px)';
    setTimeout(() => indicator.remove(), 500);
  }, 2500);
}, 500);

// Listen for messages
chrome.runtime.onMessage.addListener(function(request, sender, sendResponse) {
  if (request.action === 'getPageInfo') {
    sendResponse({
      url: window.location.href,
      title: document.title,
      scrollHeight: document.documentElement.scrollHeight,
      scrollWidth: document.documentElement.scrollWidth,
      viewportHeight: window.innerHeight,
      viewportWidth: window.innerWidth
    });
  }
});

// Stitching function exposed for background script
window.stitchImages = function(imageDataUrls, totalWidth, totalHeight, viewportHeight) {
  return new Promise((resolve) => {
    const canvas = document.createElement('canvas');
    canvas.width = totalWidth;
    canvas.height = totalHeight;
    const ctx = canvas.getContext('2d');
    
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, totalWidth, totalHeight);
    
    let loadedCount = 0;
    const overlap = 100;
    const effectiveHeight = viewportHeight - overlap;
    let currentY = 0;
    
    imageDataUrls.forEach((dataUrl, index) => {
      const img = new Image();
      img.onload = function() {
        ctx.drawImage(img, 0, currentY, img.width, img.height);
        if (index < imageDataUrls.length - 1) {
          currentY += (img.height - overlap);
        }
        loadedCount++;
        if (loadedCount === imageDataUrls.length) {
          resolve(canvas.toDataURL('image/png'));
        }
      };
      img.onerror = function() {
        loadedCount++;
        if (loadedCount === imageDataUrls.length) {
          resolve(canvas.toDataURL('image/png'));
        }
      };
      img.src = dataUrl;
    });
    
    setTimeout(() => {
      if (loadedCount < imageDataUrls.length) {
        resolve(canvas.toDataURL('image/png'));
      }
    }, 15000);
  });
};