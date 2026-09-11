// SnapMaster Pro - background.js

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "captureScreenshot") {
    handleCapture(
      request.fullPage,
      request.quality,
      request.format
    )
      .then(result => sendResponse(result))
      .catch(error => {
        sendResponse({
          success: false,
          error: error.message
        });
      });

    return true;
  }
});

chrome.commands.onCommand.addListener(command => {
  if (command === "capture-screenshot") {

    chrome.storage.local.get(
      ["fullPage", "quality", "format"],
      settings => {

        const fullPage =
          settings.fullPage !== undefined
            ? settings.fullPage
            : true;

        const quality =
          settings.quality
            ? parseFloat(settings.quality)
            : 0.9;

        const format =
          settings.format || "png";

        handleCapture(
          fullPage,
          quality,
          format
        )
          .then(() => {
            showNotification(
              "Screenshot Captured",
              "Screenshot saved successfully."
            );
          })
          .catch(error => {
            showNotification(
              "Capture Failed",
              error.message
            );
          });
      }
    );
  }
});

async function handleCapture(
  fullPage,
  quality,
  format
) {
  const [tab] =
    await chrome.tabs.query({
      active: true,
      currentWindow: true
    });

  if (!tab) {
    throw new Error("No active tab.");
  }

  if (fullPage) {
    return captureFullPage(
      tab,
      quality,
      format
    );
  }

  return captureVisible(
    tab,
    quality,
    format
  );
}

async function captureVisible(
  tab,
  quality,
  format
) {

  const dataUrl =
    await chrome.tabs.captureVisibleTab(
      tab.windowId,
      {
        format:
          format === "png"
            ? "png"
            : "jpeg",

        quality:
          format === "png"
            ? undefined
            : quality
      }
    );

  await downloadImage(
    dataUrl,
    format
  );

  return {
    success: true
  };
}

async function captureFullPage(
  tab,
  quality,
  format
) {

  const [scrollPos] =
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => ({
        x: window.scrollX,
        y: window.scrollY
      })
    });

  // Hide headers and floating elements
  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {

      const hidden = [];

      document
        .querySelectorAll("*")
        .forEach(el => {

          const style =
            getComputedStyle(el);

          const rect =
            el.getBoundingClientRect();

          const isTopBar =
            rect.top <= 100 &&
            rect.height <= 200;

          const fixed =
            style.position === "fixed";

          const sticky =
            style.position === "sticky";

          if (
            fixed ||
            sticky ||
            isTopBar
          ) {

            hidden.push(el);

            el.dataset.snap =
              el.style.display;

            el.style.display =
              "none";
          }
        });
    }
  });

  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      window.scrollTo(0, 0);
    }
  });

  await sleep(1200);

  const [page] =
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => ({
        width: Math.max(
          document.documentElement.scrollWidth,
          document.body.scrollWidth
        ),

        height: Math.max(
          document.documentElement.scrollHeight,
          document.body.scrollHeight
        ),

        viewportWidth:
          window.innerWidth,

        viewportHeight:
          window.innerHeight
      })
    });

  const pageWidth =
    page.result.width;

  const pageHeight =
    page.result.height;

  const viewportWidth =
    page.result.viewportWidth;

  const viewportHeight =
    page.result.viewportHeight;

  const overlapY = 40;

  const stepY =
    viewportHeight -
    overlapY;

  const rows =
    Math.ceil(
      pageHeight / stepY
    );

  const tiles = [];

  for (let row = 0; row < rows; row++) {

    const y =
      Math.min(
        row * stepY,
        pageHeight -
          viewportHeight
      );

    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: y => {
        window.scrollTo(0, y);
      },
      args: [y]
    });

    await sleep(1200);

    const dataUrl =
      await chrome.tabs.captureVisibleTab(
        tab.windowId,
        {
          format: "png"
        }
      );

    tiles.push({
      dataUrl,
      y,
      cropTop:
        row === 0
          ? 0
          : overlapY
    });
  }

  const [result] =
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: stitchImages,
      args: [
        tiles,
        pageWidth,
        pageHeight,
        format,
        quality
      ]
    });

  // Restore elements
  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {

      document
        .querySelectorAll(
          "[data-snap]"
        )
        .forEach(el => {

          el.style.display =
            el.dataset.snap || "";

          el.removeAttribute(
            "data-snap"
          );
        });
    }
  });

  // Restore scroll
  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: pos => {
      window.scrollTo(
        pos.x,
        pos.y
      );
    },
    args: [scrollPos.result]
  });

  if (!result.result) {
    throw new Error(
      "Unable to stitch image."
    );
  }

  await downloadImage(
    result.result,
    format
  );

  return {
    success: true
  };
}

function stitchImages(
  tiles,
  width,
  height,
  format,
  quality
) {

  return new Promise(resolve => {

    const canvas =
      document.createElement(
        "canvas"
      );

    canvas.width = width;
    canvas.height = height;

    const ctx =
      canvas.getContext("2d");

    ctx.fillStyle =
      "#ffffff";

    ctx.fillRect(
      0,
      0,
      width,
      height
    );

    let loaded = 0;

    tiles.forEach(tile => {

      const img =
        new Image();

      img.onload = () => {

        const crop =
          tile.cropTop;

        ctx.drawImage(
          img,
          0,
          crop,
          img.width,
          img.height - crop,

          0,
          tile.y + crop,

          img.width,
          img.height - crop
        );

        loaded++;

        if (
          loaded ===
          tiles.length
        ) {

          resolve(
            canvas.toDataURL(
              format === "jpeg"
                ? "image/jpeg"
                : "image/png",
              quality
            )
          );
        }
      };

      img.src =
        tile.dataUrl;
    });
  });
}

function sleep(ms) {
  return new Promise(resolve => {
    setTimeout(
      resolve,
      ms
    );
  });
}

async function downloadImage(
  dataUrl,
  format
) {

  const time =
    new Date()
      .toISOString()
      .replace(
        /[:.]/g,
        "-"
      );

  const ext =
    format === "png"
      ? "png"
      : "jpg";

  await chrome.downloads.download({
    url: dataUrl,
    filename:
      `screenshot-${time}.${ext}`,
    saveAs: true
  });
}

function showNotification(
  title,
  message
) {

  chrome.notifications.create({
    type: "basic",
    iconUrl: "icon128.png",
    title,
    message
  });
}

chrome.runtime.onInstalled.addListener(() => {

  chrome.storage.local.set({
    fullPage: true,
    visibleOnly: false,
    quality: "0.9",
    format: "png"
  });
});