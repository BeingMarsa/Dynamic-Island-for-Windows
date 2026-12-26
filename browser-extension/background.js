const WS_URL = "ws://127.0.0.1:47832";
let ws = null;
let reconnectTimer = null;
let downloadPollTimer = null;

// Map<downloadId, { bytes: number, timeMs: number, speedMbps: number }>
const downloadSamples = new Map();

const MIME_TO_EXT = {
  "application/zip": "ZIP",
  "application/x-zip-compressed": "ZIP",
  "application/x-rar-compressed": "RAR",
  "application/vnd.rar": "RAR",
  "application/x-7z-compressed": "7Z",
  "application/x-tar": "TAR",
  "application/gzip": "GZ",
  "application/x-gzip": "GZ",
  "application/pdf": "PDF",
  "application/x-msdownload": "EXE",
  "application/vnd.microsoft.portable-executable": "EXE",
  "application/x-msi": "MSI",
  "application/vnd.android.package-archive": "APK",
  "application/x-iso9660-image": "ISO",
  "application/x-apple-diskimage": "DMG",
  "application/json": "JSON",
  "text/plain": "TXT",
  "text/csv": "CSV",
  "text/html": "HTML",
  "video/mp4": "MP4",
  "video/x-matroska": "MKV",
  "video/webm": "WEBM",
  "video/quicktime": "MOV",
  "video/x-msvideo": "AVI",
  "audio/mpeg": "MP3",
  "audio/mp3": "MP3",
  "audio/wav": "WAV",
  "audio/x-wav": "WAV",
  "audio/flac": "FLAC",
  "audio/ogg": "OGG",
  "audio/mp4": "M4A",
  "image/jpeg": "JPG",
  "image/png": "PNG",
  "image/webp": "WEBP",
  "image/gif": "GIF",
  "image/svg+xml": "SVG",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "DOCX",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "XLSX",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "PPTX",
};

function detectBrowserName() {
  const ua = typeof navigator !== "undefined" && navigator.userAgent ? navigator.userAgent : "";
  return ua.includes("Edg/") ? "Edge" : "Chrome";
}

function sendHello() {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(
      JSON.stringify({
        type: "hello",
        version: 3,
        hasDownloads: Boolean(chrome.downloads),
      })
    );
  } catch {
    // ignore
  }
}

async function sendWindowState() {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  try {
    const wins = await chrome.windows.getAll({});
    const hasFullscreenWindow = wins.some((w) => Boolean(w.focused && w.state === "fullscreen"));
    ws.send(
      JSON.stringify({
        type: "windowState",
        hasFullscreenWindow,
      })
    );
  } catch {
    // ignore
  }
}

function connect() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }

  try {
    ws = new WebSocket(WS_URL);

    ws.onopen = () => {
      sendHello();
      sendWindowState();
      sendTabsSnapshot();
      sendDownloadsSnapshot();
    };

    ws.onmessage = async (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === "focusTab") {
          await handleFocusTab(msg);
        } else if (msg.type === "openDownloads") {
          await handleOpenDownloads();
        }
      } catch (e) {
        // ignore malformed message
      }
    };

    ws.onclose = () => {
      ws = null;
      stopDownloadPolling();
      scheduleReconnect();
    };

    ws.onerror = () => {
      if (ws) ws.close();
    };
  } catch (e) {
    scheduleReconnect();
  }
}

function scheduleReconnect() {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, 3000);
}

function startDownloadPolling() {
  if (downloadPollTimer) return;
  downloadPollTimer = setInterval(() => {
    sendDownloadsSnapshot();
  }, 500);
}

function stopDownloadPolling() {
  if (!downloadPollTimer) return;
  clearInterval(downloadPollTimer);
  downloadPollTimer = null;
}

function parseExtFromName(name) {
  const dotIdx = name.lastIndexOf(".");
  if (dotIdx > 0 && dotIdx < name.length - 1) {
    const ext = name.slice(dotIdx + 1).trim().toUpperCase();
    if (/^[A-Z0-9]{1,7}$/.test(ext)) {
      return ext;
    }
  }
  return "";
}

function parseNameFromUrl(urlStr) {
  if (!urlStr) return "";
  try {
    const parsed = new URL(urlStr);
    // Check common filename query parameters (e.g. response-content-disposition, filename, file)
    for (const key of ["filename", "file", "name", "download"]) {
      const v = parsed.searchParams.get(key);
      if (v && v.includes(".")) {
        return decodeURIComponent(v.split(/[/\\]/).pop() || "");
      }
    }
    const rcd = parsed.searchParams.get("response-content-disposition");
    if (rcd) {
      const m = rcd.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i);
      if (m && m[1]) {
        return decodeURIComponent(m[1].trim());
      }
    }
    const seg = decodeURIComponent(parsed.pathname.split("/").pop() || "");
    return seg;
  } catch {
    return "";
  }
}

function extractFilenameAndExt(item) {
  const rawPath = item.filename || "";
  const rawBase = rawPath.split(/[/\\]/).pop() || "";
  const strippedBase = rawBase
    .replace(/\.crdownload$/i, "")
    .replace(/\.part$/i, "")
    .replace(/\.opdownload$/i, "");

  const isPlaceholder =
    !strippedBase || /^unconfirmed(\s+\d+)?$/i.test(strippedBase.trim());

  let filename = !isPlaceholder ? strippedBase : "";
  let extension = filename ? parseExtFromName(filename) : "";

  if (!filename || !extension) {
    const urlName = parseNameFromUrl(item.finalUrl) || parseNameFromUrl(item.url);
    if (urlName) {
      if (!filename) filename = urlName;
      if (!extension) extension = parseExtFromName(urlName);
    }
  }

  if (!extension && item.mime) {
    const mimeKey = String(item.mime).split(";")[0].trim().toLowerCase();
    extension = MIME_TO_EXT[mimeKey] || "";
    if (!extension && mimeKey.includes("/")) {
      const sub = mimeKey.split("/")[1].replace(/^x-/, "").toUpperCase();
      if (/^[A-Z0-9]{2,5}$/.test(sub) && sub !== "OCTET") {
        extension = sub;
      }
    }
  }

  if (!filename) {
    filename = strippedBase || rawBase || "download";
  }

  if (!extension) {
    extension = "FILE";
  }

  return { filename, extension };
}

async function sendTabsSnapshot() {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  try {
    const allTabs = await chrome.tabs.query({});
    const payload = {
      type: "tabsSnapshot",
      tabs: allTabs.map((t) => ({
        tabId: t.id ?? -1,
        windowId: t.windowId ?? -1,
        title: t.title ?? "",
        url: t.url ?? "",
        favIconUrl: t.favIconUrl ?? "",
        audible: Boolean(t.audible),
        active: Boolean(t.active),
      })),
    };
    ws.send(JSON.stringify(payload));
  } catch (e) {
    // ignore
  }
}

function getEffectiveState(d) {
  if (d.state === "in_progress" && d.paused) {
    return "paused";
  }
  return d.state || "in_progress";
}

async function sendDownloadsSnapshot() {
  if (!chrome.downloads) return;
  try {
    const items = await chrome.downloads.search({
      orderBy: ["-startTime"],
      limit: 15,
    });

    const now = Date.now();
    const browserName = detectBrowserName();
    const recentCutoffMs = 90 * 1000;

    // Keep all active/paused downloads plus recently finished/interrupted ones (within 90s)
    const relevant = items.filter((d) => {
      if (d.state === "in_progress") return true;
      const refTime = Date.parse(d.endTime || d.startTime || "");
      if (!Number.isNaN(refTime) && now - refTime <= recentCutoffMs) {
        return true;
      }
      return downloadSamples.has(d.id);
    });

    // Prioritize actively downloading items first (LIFO: newest first),
    // then paused/interrupted items, then completed items so pausing/stopping the top
    // download automatically promotes the active download underneath it.
    const rank = (d) => {
      const st = getEffectiveState(d);
      if (st === "in_progress") return 0;
      if (st === "paused" || st === "interrupted") return 1;
      return 2;
    };

    relevant.sort((a, b) => {
      const ra = rank(a);
      const rb = rank(b);
      if (ra !== rb) return ra - rb;
      const ta = Date.parse(a.startTime || "") || 0;
      const tb = Date.parse(b.startTime || "") || 0;
      if (tb !== ta) return tb - ta;
      return (b.id || 0) - (a.id || 0);
    });

    let hasInProgress = false;
    const downloads = relevant.slice(0, 8).map((d) => {
      const bytesReceived = Math.max(0, Math.round(Number(d.bytesReceived) || 0));
      const rawTotal =
        Number(d.totalBytes) > 0
          ? Number(d.totalBytes)
          : Number(d.fileSize) > 0
            ? Number(d.fileSize)
            : 0;
      const totalBytes = Math.max(0, Math.round(rawTotal));
      const state = getEffectiveState(d);
      const { filename, extension } = extractFilenameAndExt(d);

      let progress = 0;
      if (state === "complete") {
        progress = 1;
      } else if (totalBytes > 0) {
        progress = Math.min(1, Math.max(0, bytesReceived / totalBytes));
      }

      let speedMbps = 0;
      let etaSeconds = null;

      if (state === "in_progress") {
        hasInProgress = true;
        const prev = downloadSamples.get(d.id);
        if (prev && now > prev.timeMs) {
          const dtSec = (now - prev.timeMs) / 1000;
          const dBytes = Math.max(0, bytesReceived - prev.bytes);
          if (dtSec >= 0.12) {
            const instantMbps = (dBytes * 8) / (dtSec * 1_000_000);
            speedMbps =
              prev.speedMbps > 0
                ? prev.speedMbps * 0.35 + instantMbps * 0.65
                : instantMbps;
            downloadSamples.set(d.id, { bytes: bytesReceived, timeMs: now, speedMbps });
          } else {
            speedMbps = prev.speedMbps || 0;
          }
        } else {
          downloadSamples.set(d.id, { bytes: bytesReceived, timeMs: now, speedMbps: 0 });
        }

        if (totalBytes > bytesReceived && speedMbps > 0.001) {
          const remainingBits = (totalBytes - bytesReceived) * 8;
          etaSeconds = Math.max(0, Math.round(remainingBits / (speedMbps * 1_000_000)));
        } else if (d.estimatedEndTime) {
          const estMs = Date.parse(d.estimatedEndTime);
          if (!Number.isNaN(estMs)) {
            etaSeconds = Math.max(0, Math.round((estMs - now) / 1000));
          }
        }
      } else {
        downloadSamples.delete(d.id);
      }

      return {
        id: d.id,
        filename,
        extension,
        browserName,
        bytesReceived,
        totalBytes,
        progress: Number(progress.toFixed(4)),
        speedMbps: Number(speedMbps.toFixed(2)),
        etaSeconds,
        state,
      };
    });

    if (hasInProgress) {
      startDownloadPolling();
    } else {
      stopDownloadPolling();
    }

    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "downloadsSnapshot", downloads }));
    }
  } catch (e) {
    // ignore
  }
}

async function handleFocusTab(msg) {
  try {
    let targetTabId = msg.tabId;
    let targetWindowId = msg.windowId;

    if (!targetTabId) {
      const allTabs = await chrome.tabs.query({});
      const needle = (msg.titleHint || "").toLowerCase();
      const match = allTabs.find((t) => {
        const title = (t.title || "").toLowerCase();
        const url = (t.url || "").toLowerCase();
        return (
          (needle && (title.includes(needle) || needle.includes(title) || url.includes(needle))) ||
          (t.audible && needle)
        );
      });
      if (match) {
        targetTabId = match.id;
        targetWindowId = match.windowId;
      }
    }

    if (targetTabId) {
      await chrome.tabs.update(targetTabId, { active: true });
      if (targetWindowId) {
        await chrome.windows.update(targetWindowId, { focused: true });
      }
    }
  } catch (e) {
    // ignore
  }
}

async function handleOpenDownloads() {
  try {
    const existing = await chrome.tabs.query({ url: "*://downloads/*" });
    if (existing.length > 0 && existing[0].id) {
      await chrome.tabs.update(existing[0].id, { active: true });
      if (existing[0].windowId) {
        await chrome.windows.update(existing[0].windowId, { focused: true });
      }
    } else {
      await chrome.tabs.create({ url: "chrome://downloads" });
    }
  } catch (e) {
    // ignore
  }
}

chrome.tabs.onCreated.addListener(sendTabsSnapshot);
chrome.tabs.onRemoved.addListener(sendTabsSnapshot);
chrome.tabs.onActivated.addListener(sendTabsSnapshot);
chrome.tabs.onUpdated.addListener((_tabId, changeInfo) => {
  if (
    changeInfo.title ||
    changeInfo.favIconUrl ||
    changeInfo.status === "complete" ||
    changeInfo.audible !== undefined
  ) {
    sendTabsSnapshot();
  }
});

if (chrome.windows) {
  chrome.windows.onFocusChanged.addListener(() => {
    sendWindowState();
  });
  chrome.windows.onBoundsChanged.addListener(() => {
    sendWindowState();
  });
  chrome.windows.onCreated.addListener(() => {
    sendWindowState();
  });
  chrome.windows.onRemoved.addListener(() => {
    sendWindowState();
  });
}

if (chrome.downloads) {
  chrome.downloads.onCreated.addListener(() => {
    connect();
    sendDownloadsSnapshot();
  });
  chrome.downloads.onChanged.addListener(() => {
    connect();
    sendDownloadsSnapshot();
  });
}

chrome.alarms.create("keepalive", { periodInMinutes: 0.4 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "keepalive") {
    connect();
    sendHello();
    sendWindowState();
    sendTabsSnapshot();
    sendDownloadsSnapshot();
  }
});

connect();
