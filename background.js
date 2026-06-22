// Background service worker with proper stitching

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'captureScreenshot') {
    handleCapture(request.fullPage, request.quality, request.format)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
});

// Keyboard shortcut
chrome.commands.onCommand.addListener((command) => {
  if (command === 'capture-screenshot') {
    chrome.storage.local.get(['fullPage', 'quality', 'format'], (settings) => {
      const isFullPage = settings.fullPage !== undefined ? settings.fullPage : true;
      const quality = settings.quality ? parseFloat(settings.quality) : 0.8;
      const format = settings.format || 'png';
      
      handleCapture(isFullPage, quality, format)
        .then(() => {
          showNotification('✅ Screenshot Captured', 'Your screenshot has been saved!');
        })
        .catch(error => {
          showNotification('❌ Failed', error.message || 'Could not capture screenshot');
        });
    });
  }
});

async function handleCapture(isFullPage, quality, format) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) throw new Error('No active tab found');

    if (isFullPage) {
      return await captureFullPageWithScroll(tab, quality, format);
    } else {
      return await captureVisible(tab, quality, format);
    }
  } catch (error) {
    console.error('Capture error:', error);
    throw error;
  }
}

async function captureVisible(tab, quality, format) {
  const captureOptions = {
    format: format === 'png' ? 'png' : 'jpeg',
    quality: format === 'png' ? undefined : quality
  };
  
  const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, captureOptions);
  await downloadImage(dataUrl, format);
  return { success: true };
}

async function captureFullPageWithScroll(tab, quality, format) {
  try {
    // First, scroll to top
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: scrollToTop
    });
    await sleep(300);

    // Get page dimensions
    const [dimResult] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: getPageDimensions
    });
    
    const { scrollHeight, scrollWidth } = dimResult.result;
    
    // Get viewport height
    const [viewportResult] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: getViewportHeight
    });
    
    const viewportHeight = viewportResult.result;
    
    // If page fits in one viewport, capture directly
    if (scrollHeight <= viewportHeight) {
      const captureOptions = {
        format: format === 'png' ? 'png' : 'jpeg',
        quality: format === 'png' ? undefined : quality
      };
      const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, captureOptions);
      await downloadImage(dataUrl, format);
      return { success: true };
    }

    // Calculate number of captures needed with overlap
    const overlap = 100;
    const effectiveHeight = viewportHeight - overlap;
    const numCaptures = Math.ceil((scrollHeight - viewportHeight) / effectiveHeight) + 1;
    const imageDataUrls = [];
    const positions = [];
    
    // Calculate all scroll positions
    for (let i = 0; i < numCaptures; i++) {
      const scrollY = Math.min(i * effectiveHeight, scrollHeight - viewportHeight);
      positions.push(scrollY);
    }
    
    showNotification('📸 Capturing', `Capturing ${positions.length} sections...`);
    
    // Send progress to popup
    chrome.runtime.sendMessage({
      action: 'updateProgress',
      percent: 5,
      text: `Starting capture of ${positions.length} sections...`
    });
    
    // Capture each section
    for (let i = 0; i < positions.length; i++) {
      const scrollY = positions[i];
      
      // Scroll to position
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: scrollToPosition,
        args: [scrollY]
      });
      
      // Wait for scroll and render
      await sleep(500);
      
      // Capture current viewport - always use PNG for stitching
      const captureOptions = {
        format: 'png',
        quality: undefined
      };
      
      try {
        const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, captureOptions);
        imageDataUrls.push(dataUrl);
        
        // Update progress
        const progress = Math.round((i + 1) / positions.length * 90) + 5;
        chrome.runtime.sendMessage({
          action: 'updateProgress',
          percent: progress,
          text: `Captured section ${i + 1} of ${positions.length}...`
        });
        
      } catch (error) {
        console.error('Capture error on section', i, error);
        if (error.message.includes('MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND')) {
          await sleep(1000);
          const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, captureOptions);
          imageDataUrls.push(dataUrl);
        } else {
          throw error;
        }
      }
      
      // Delay between captures
      if (i < positions.length - 1) {
        await sleep(400);
      }
    }

    // Now stitch all images together using content script
    chrome.runtime.sendMessage({
      action: 'updateProgress',
      percent: 95,
      text: 'Stitching images together...'
    });
    
    // Send images to content script for stitching
    const stitchResult = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: stitchImagesInContent,
      args: [imageDataUrls, scrollWidth, scrollHeight, viewportHeight]
    });
    
    const stitchedDataUrl = stitchResult[0].result;
    
    if (!stitchedDataUrl) {
      throw new Error('Failed to stitch images');
    }
    
    // Download the stitched image
    await downloadImage(stitchedDataUrl, format);
    
    chrome.runtime.sendMessage({
      action: 'updateProgress',
      percent: 100,
      text: 'Complete!'
    });
    
    return { 
      success: true, 
      note: `📸 Captured ${imageDataUrls.length} sections and stitched together` 
    };
  } catch (error) {
    console.error('Full page capture error:', error);
    // Fallback to visible capture
    try {
      const captureOptions = {
        format: format === 'png' ? 'png' : 'jpeg',
        quality: format === 'png' ? undefined : quality
      };
      const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, captureOptions);
      await downloadImage(dataUrl, format);
      return { success: true, note: '⚠️ Full page limited, saved visible area' };
    } catch (fallbackError) {
      throw new Error('Failed to capture: ' + fallbackError.message);
    }
  }
}

// Helper functions for content script
function scrollToTop() {
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function getPageDimensions() {
  return {
    scrollHeight: Math.max(
      document.documentElement.scrollHeight,
      document.body.scrollHeight,
      document.documentElement.offsetHeight,
      document.body.offsetHeight
    ),
    scrollWidth: Math.max(
      document.documentElement.scrollWidth,
      document.body.scrollWidth,
      document.documentElement.offsetWidth,
      document.body.offsetWidth
    )
  };
}

function getViewportHeight() {
  return window.innerHeight;
}

function scrollToPosition(y) {
  window.scrollTo({ 
    top: y, 
    behavior: 'instant' 
  });
}

function stitchImagesInContent(imageDataUrls, totalWidth, totalHeight, viewportHeight) {
  return new Promise((resolve) => {
    // Create canvas in content script (has DOM access)
    const canvas = document.createElement('canvas');
    canvas.width = totalWidth;
    canvas.height = totalHeight;
    const ctx = canvas.getContext('2d');
    
    // Fill with white background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, totalWidth, totalHeight);
    
    let loadedCount = 0;
    
    if (imageDataUrls.length === 0) {
      resolve(null);
      return;
    }
    
    // Calculate positions for each image based on viewport height
    const overlap = 100;
    const effectiveHeight = viewportHeight - overlap;
    let currentY = 0;
    
    imageDataUrls.forEach((dataUrl, index) => {
      const img = new Image();
      img.onload = function() {
        // Draw image at current Y position
        ctx.drawImage(img, 0, currentY, img.width, img.height);
        
        // Move down for next image (with overlap)
        if (index < imageDataUrls.length - 1) {
          currentY += (img.height - overlap);
        }
        
        loadedCount++;
        
        if (loadedCount === imageDataUrls.length) {
          resolve(canvas.toDataURL('image/png'));
        }
      };
      img.onerror = function() {
        console.error('Failed to load image:', index);
        loadedCount++;
        if (loadedCount === imageDataUrls.length) {
          resolve(canvas.toDataURL('image/png'));
        }
      };
      img.src = dataUrl;
    });
    
    // Timeout fallback
    setTimeout(() => {
      if (loadedCount < imageDataUrls.length) {
        console.warn('Timeout stitching images, resolving with partial');
        resolve(canvas.toDataURL('image/png'));
      }
    }, 15000);
  });
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function downloadImage(dataUrl, format) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const extension = format === 'png' ? 'png' : 'jpg';
  const filename = `screenshot-${timestamp}.${extension}`;
  
  try {
    await chrome.downloads.download({
      url: dataUrl,
      filename: filename,
      saveAs: true
    });
  } catch (error) {
    if (error.message !== 'User cancelled') {
      throw error;
    }
  }
}

function showNotification(title, message) {
  try {
    chrome.notifications.create({
      type: 'basic',
      iconUrl: 'icon128.png',
      title: title,
      message: message,
      priority: 1
    });
  } catch (error) {
    console.log('Notification error:', error);
  }
}

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    chrome.storage.local.set({
      fullPage: true,
      visibleOnly: false,
      quality: '0.8',
      format: 'png'
    });
  }
});