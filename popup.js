document.addEventListener('DOMContentLoaded', function() {
  const captureBtn = document.getElementById('captureBtn');
  const statusDiv = document.getElementById('status');
  const fullPageCheck = document.getElementById('fullPage');
  const visibleOnlyCheck = document.getElementById('visibleOnly');
  const qualitySelect = document.getElementById('quality');
  const formatSelect = document.getElementById('format');
  const progressContainer = document.getElementById('progressContainer');
  const progressFill = document.getElementById('progressFill');
  const progressText = document.getElementById('progressText');

  // Load saved preferences
  chrome.storage.local.get(['fullPage', 'visibleOnly', 'quality', 'format'], function(result) {
    if (result.fullPage !== undefined) fullPageCheck.checked = result.fullPage;
    if (result.visibleOnly !== undefined) visibleOnlyCheck.checked = result.visibleOnly;
    if (result.quality) qualitySelect.value = result.quality;
    if (result.format) formatSelect.value = result.format;
  });

  // Save preferences
  function savePreferences() {
    chrome.storage.local.set({
      fullPage: fullPageCheck.checked,
      visibleOnly: visibleOnlyCheck.checked,
      quality: qualitySelect.value,
      format: formatSelect.value
    });
  }

  // Toggle between full page and visible
  fullPageCheck.addEventListener('change', function() {
    if (this.checked) {
      visibleOnlyCheck.checked = false;
      animateCheckbox(this);
    }
    savePreferences();
  });

  visibleOnlyCheck.addEventListener('change', function() {
    if (this.checked) {
      fullPageCheck.checked = false;
      animateCheckbox(this);
    }
    savePreferences();
  });

  [qualitySelect, formatSelect].forEach(element => {
    element.addEventListener('change', savePreferences);
  });

  function animateCheckbox(checkbox) {
    checkbox.style.transform = 'scale(0.8)';
    setTimeout(() => {
      checkbox.style.transform = 'scale(1)';
    }, 150);
  }

  function showStatus(message, type = 'success') {
    statusDiv.textContent = message;
    statusDiv.className = 'status ' + type;
    statusDiv.style.display = 'block';
    
    clearTimeout(statusDiv._timeout);
    statusDiv._timeout = setTimeout(() => {
      statusDiv.style.display = 'none';
    }, 5000);
  }

  function updateProgress(percent, text) {
    progressContainer.className = 'progress-container active';
    progressFill.style.width = Math.min(percent, 100) + '%';
    progressText.textContent = text;
  }

  function hideProgress() {
    progressContainer.className = 'progress-container';
    progressFill.style.width = '0%';
  }

  setTimeout(() => {
    showStatus('🚀 Ready to capture!', 'info');
  }, 300);

  captureBtn.addEventListener('click', function() {
    const isFullPage = fullPageCheck.checked;
    const quality = parseFloat(qualitySelect.value);
    const format = formatSelect.value;

    captureBtn.disabled = true;
    captureBtn.innerHTML = '<i class="fas fa-spinner spinner"></i><span>Capturing...</span>';
    showStatus('📸 Capturing screenshot...', 'info');

    if (isFullPage) {
      updateProgress(5, 'Starting full page capture...');
    }

    chrome.runtime.sendMessage({
      action: 'captureScreenshot',
      fullPage: isFullPage,
      quality: quality,
      format: format
    }, function(response) {
      captureBtn.disabled = false;
      captureBtn.innerHTML = '<i class="fas fa-camera"></i><span>Capture</span>';
      
      setTimeout(() => hideProgress(), 1000);

      if (response && response.success) {
        showStatus('✅ Screenshot saved!', 'success');
        if (response.note) {
          setTimeout(() => showStatus('ℹ️ ' + response.note, 'info'), 1500);
        }
      } else {
        showStatus('❌ ' + (response?.error || 'Failed to capture'), 'error');
      }
    });
  });

  // Listen for progress updates from background
  chrome.runtime.onMessage.addListener(function(request, sender, sendResponse) {
    if (request.action === 'updateProgress') {
      updateProgress(request.percent, request.text);
    }
  });
});