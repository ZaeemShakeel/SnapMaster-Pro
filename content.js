chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "getPageInfo") {
    sendResponse({
      url: location.href,
      title: document.title,
      width: document.documentElement.scrollWidth,
      height: document.documentElement.scrollHeight
    });
  }
});