(() => {
  "use strict";

  const isLocalServer =
    window.location.hostname === "127.0.0.1" ||
    window.location.hostname === "localhost";

  const STORAGE_ENGINE_KEY = "atexgrab_engine_url";
  const STORAGE_THEME_KEY = "atexgrab_theme_choice";
  const STORAGE_HISTORY_KEY = "atexgrab_history_v1";
  // Set your deployed Docker backend URL here (e.g. Render / Hugging Face Spaces) to enable 100% browser downloads for all visitors
  const DEFAULT_CLOUD_ENGINE = "";

  function resolveSavedEngine() {
    const saved = localStorage.getItem(STORAGE_ENGINE_KEY);
    if (saved) return saved.replace(/\/+$/, "");
    if (isLocalServer) return "";
    return DEFAULT_CLOUD_ENGINE ? DEFAULT_CLOUD_ENGINE.replace(/\/+$/, "") : "http://127.0.0.1:8000";
  }

  const state = {
    apiBase: resolveSavedEngine(),
    engineOnline: false,
    ffmpegAvailable: true,
    mediaInfo: null,
    inputMode: "single",
    mode: "video",
    selectedQuality: "best",
    tasks: new Map(),
    autoTriggeredFiles: new Set(),
    pollTimer: null,
    batchItems: [],
  };

  // =========================================================================
  // Theme Switcher (Auto | Frost [light] | Midnight [dark])
  // =========================================================================
  const themeButtons = document.querySelectorAll("[data-theme-choice]");

  function isDarkActive() {
    const choice = document.documentElement.getAttribute("data-theme") || "auto";
    const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    return choice === "dark" || (choice === "auto" && prefersDark);
  }

  function syncFavicon() {
    const favLink = document.getElementById("faviconLink");
    if (favLink) {
      favLink.href = isDarkActive() ? "/favicon-dark.png" : "/favicon-light.png";
    }
  }

  function applyTheme(choice, refreshHistory = true) {
    const valid = ["auto", "light", "dark"].includes(choice) ? choice : "auto";
    document.documentElement.setAttribute("data-theme", valid);
    localStorage.setItem(STORAGE_THEME_KEY, valid);
    themeButtons.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.themeChoice === valid);
    });
    syncFavicon();
    if (refreshHistory && document.getElementById("historyGrid")) {
      renderHistory();
    }
  }

  applyTheme(localStorage.getItem(STORAGE_THEME_KEY) || "auto", false);
  themeButtons.forEach((btn) => {
    btn.addEventListener("click", () => applyTheme(btn.dataset.themeChoice, true));
  });
  if (window.matchMedia) {
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
      if ((localStorage.getItem(STORAGE_THEME_KEY) || "auto") === "auto") {
        syncFavicon();
        if (document.getElementById("historyGrid")) renderHistory();
      }
    });
  }

  // =========================================================================
  // Guide 2-Part Tabs & Copy Code Buttons (guide.html)
  // =========================================================================
  const guideTabBtns = document.querySelectorAll("[data-guide-tab]");
  const guidePanelBrowser = document.getElementById("guidePanelBrowser");
  const guidePanelLocal = document.getElementById("guidePanelLocal");

  function setActiveGuideTab(tabName) {
    if (!guidePanelBrowser || !guidePanelLocal) return;
    const isLocal = tabName === "local";
    guidePanelBrowser.classList.toggle("hidden", isLocal);
    guidePanelLocal.classList.toggle("hidden", !isLocal);
    guideTabBtns.forEach((btn) => {
      const active = btn.dataset.guideTab === (isLocal ? "local" : "browser");
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });
  }

  if (guideTabBtns.length > 0) {
    guideTabBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        const tab = btn.dataset.guideTab;
        history.replaceState(null, "", `#${tab}`);
        setActiveGuideTab(tab);
      });
    });
    document.querySelectorAll("[data-jump-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tab = btn.dataset.jumpTab;
        history.replaceState(null, "", `#${tab}`);
        setActiveGuideTab(tab);
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    });
    setActiveGuideTab(window.location.hash === "#local" ? "local" : "browser");
    window.addEventListener("hashchange", () => {
      setActiveGuideTab(window.location.hash === "#local" ? "local" : "browser");
    });
  }

  document.querySelectorAll("[data-copy-target]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const block = btn.parentElement ? btn.parentElement.querySelector(".code-block") : null;
      if (!block) return;
      try {
        await navigator.clipboard.writeText(block.textContent || "");
        const prev = btn.textContent;
        btn.textContent = "Copied!";
        setTimeout(() => {
          btn.textContent = prev;
        }, 1600);
      } catch {
        btn.textContent = "Copy failed";
      }
    });
  });

  // =========================================================================
  // Shared Navbar & Engine Modal Elements
  // =========================================================================
  const engineStatusBtn = document.getElementById("engineStatusBtn");
  const ffmpegStatusPill = document.getElementById("ffmpegStatusPill");
  const ffmpegBanner = document.getElementById("ffmpegBanner");

  const engineModal = document.getElementById("engineModal");
  const closeModalBtn = document.getElementById("closeModalBtn");
  const engineUrlInput = document.getElementById("engineUrlInput");
  const resetEngineBtn = document.getElementById("resetEngineBtn");
  const saveEngineBtn = document.getElementById("saveEngineBtn");

  // Downloader DOM Elements
  const fetchForm = document.getElementById("fetchForm");
  const inputModeBtns = document.querySelectorAll("[data-input-mode]");
  const inputModeHint = document.getElementById("inputModeHint");
  const singleInputWrap = document.getElementById("singleInputWrap");
  const urlInput = document.getElementById("urlInput");
  const batchInput = document.getElementById("batchInput");
  const clearBtn = document.getElementById("clearBtn");
  const pasteBtn = document.getElementById("pasteBtn");
  const fetchBtn = document.getElementById("fetchBtn");
  const fetchBtnLabel = fetchBtn ? fetchBtn.querySelector(".btn-label") : null;
  const fetchSpinner = fetchBtn ? fetchBtn.querySelector(".spinner") : null;
  const fetchError = document.getElementById("fetchError");

  const searchSection = document.getElementById("searchSection");
  const searchHeading = document.getElementById("searchHeading");
  const searchGrid = document.getElementById("searchGrid");
  const closeSearchBtn = document.getElementById("closeSearchBtn");

  const batchSection = document.getElementById("batchSection");
  const batchTitle = document.getElementById("batchTitle");
  const batchSubtitle = document.getElementById("batchSubtitle");
  const batchList = document.getElementById("batchList");
  const batchSelectAllBtn = document.getElementById("batchSelectAllBtn");
  const batchSelectNoneBtn = document.getElementById("batchSelectNoneBtn");
  const closeBatchBtn = document.getElementById("closeBatchBtn");
  const batchPresetSelect = document.getElementById("batchPresetSelect");
  const startBatchBtn = document.getElementById("startBatchBtn");

  const previewSection = document.getElementById("previewSection");
  const mediaThumb = document.getElementById("mediaThumb");
  const mediaVideoPlayer = document.getElementById("mediaVideoPlayer");
  const thumbFallback = document.getElementById("thumbFallback");
  const mediaPlatform = document.getElementById("mediaPlatform");
  const mediaDuration = document.getElementById("mediaDuration");
  const liveBadge = document.getElementById("liveBadge");
  const mediaTitle = document.getElementById("mediaTitle");
  const mediaUploader = document.getElementById("mediaUploader");
  const mediaViews = document.getElementById("mediaViews");

  const engineFormatControls = document.getElementById("engineFormatControls");
  const browserFormatControls = document.getElementById("browserFormatControls");
  const browserDirectDownloadBtn = document.getElementById("browserDirectDownloadBtn");
  const browserThumbDownloadBtn = document.getElementById("browserThumbDownloadBtn");
  const browserOpenSourceBtn = document.getElementById("browserOpenSourceBtn");
  const browserEngineNote = document.getElementById("browserEngineNote");

  const profileChips = document.querySelectorAll("[data-profile]");
  const modeButtons = document.querySelectorAll("[data-mode]");
  const containerWrap = document.getElementById("containerWrap");
  const containerSelect = document.getElementById("containerSelect");
  const qualityHeading = document.getElementById("qualityHeading");
  const qualityGrid = document.getElementById("qualityGrid");
  const trimStartInput = document.getElementById("trimStartInput");
  const trimEndInput = document.getElementById("trimEndInput");
  const embedTagsCheck = document.getElementById("embedTagsCheck");
  const embedSubWrap = document.getElementById("embedSubWrap");
  const embedSubCheck = document.getElementById("embedSubCheck");
  const subtitlesRow = document.getElementById("subtitlesRow");
  const subtitleLangSelect = document.getElementById("subtitleLangSelect");
  const subtitleFmtSelect = document.getElementById("subtitleFmtSelect");
  const downloadSubBtn = document.getElementById("downloadSubBtn");
  const downloadBtn = document.getElementById("downloadBtn");
  const downloadBtnLabel = document.getElementById("downloadBtnLabel");
  const downloadThumbBtn = document.getElementById("downloadThumbBtn");

  const queueSection = document.getElementById("queueSection");
  const tasksList = document.getElementById("tasksList");
  const exportZipBtn = document.getElementById("exportZipBtn");
  const clearFinishedBtn = document.getElementById("clearFinishedBtn");

  const historySection = document.getElementById("historySection");
  const historyGrid = document.getElementById("historyGrid");
  const clearHistoryBtn = document.getElementById("clearHistoryBtn");

  const toastContainer = document.getElementById("toastContainer");

  function apiUrl(path) {
    if (!path.startsWith("/")) path = `/${path}`;
    return `${state.apiBase}${path}`;
  }

  function showToast(message, type = "info") {
    if (!toastContainer) return;
    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    toastContainer.appendChild(toast);
    setTimeout(() => toast.remove(), 3600);
  }

  function formatNumber(num) {
    if (typeof num !== "number" || Number.isNaN(num)) return "";
    if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M views`;
    if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K views`;
    return `${num} views`;
  }

  function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text ?? "";
    return div.innerHTML;
  }

  function looksLikeUrl(value) {
    return /^https?:\/\/\S+/i.test(value.trim());
  }

  async function apiRequest(url, options = {}) {
    const response = await fetch(url, {
      headers: { "Content-Type": "application/json" },
      ...options,
    });
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (!response.ok) {
      const detail = data && data.detail ? data.detail : `Request failed (${response.status})`;
      throw new Error(detail);
    }
    return data;
  }

  async function checkSystemHealth() {
    if (!engineStatusBtn) return;
    try {
      const health = await apiRequest(apiUrl("/api/health"));
      state.engineOnline = true;
      engineStatusBtn.textContent = `Engine Ready (${health.yt_dlp_version})`;
      engineStatusBtn.className = "status-pill status-ok";

      state.ffmpegAvailable = Boolean(health.ffmpeg && health.ffmpeg.available);
      if (ffmpegStatusPill) {
        ffmpegStatusPill.classList.remove("hidden");
        if (state.ffmpegAvailable) {
          ffmpegStatusPill.textContent = "FFmpeg Ready";
          ffmpegStatusPill.className = "status-pill status-ok";
          if (ffmpegBanner) ffmpegBanner.classList.add("hidden");
        } else {
          ffmpegStatusPill.textContent = "FFmpeg Missing";
          ffmpegStatusPill.className = "status-pill status-warn";
          if (ffmpegBanner) ffmpegBanner.classList.remove("hidden");
        }
      }
    } catch {
      state.engineOnline = false;
      if (ffmpegStatusPill) ffmpegStatusPill.classList.add("hidden");
      if (ffmpegBanner) ffmpegBanner.classList.add("hidden");

      if (isLocalServer) {
        engineStatusBtn.textContent = "Engine Offline";
        engineStatusBtn.className = "status-pill status-warn";
      } else {
        engineStatusBtn.textContent = "Browser Mode";
        engineStatusBtn.className = "status-pill status-ok";
      }
    }
  }

  // Modal controls
  if (engineStatusBtn && engineModal) {
    engineStatusBtn.addEventListener("click", () => {
      if (engineUrlInput) engineUrlInput.value = localStorage.getItem(STORAGE_ENGINE_KEY) || "";
      engineModal.classList.remove("hidden");
    });
  }
  if (closeModalBtn && engineModal) {
    closeModalBtn.addEventListener("click", () => engineModal.classList.add("hidden"));
    engineModal.addEventListener("click", (e) => {
      if (e.target === engineModal) engineModal.classList.add("hidden");
    });
  }
  if (resetEngineBtn && engineUrlInput) {
    resetEngineBtn.addEventListener("click", async () => {
      localStorage.removeItem(STORAGE_ENGINE_KEY);
      state.apiBase = resolveSavedEngine();
      engineUrlInput.value = "";
      if (engineModal) engineModal.classList.add("hidden");
      await checkSystemHealth();
      showToast("Switched to auto-detect mode", "info");
    });
  }
  if (saveEngineBtn && engineUrlInput) {
    saveEngineBtn.addEventListener("click", async () => {
      const cleaned = engineUrlInput.value.trim().replace(/\/+$/, "");
      if (cleaned) {
        localStorage.setItem(STORAGE_ENGINE_KEY, cleaned);
        state.apiBase = cleaned;
      } else {
        localStorage.removeItem(STORAGE_ENGINE_KEY);
        state.apiBase = resolveSavedEngine();
      }
      if (engineModal) engineModal.classList.add("hidden");
      await checkSystemHealth();
      if (fetchForm) await restoreExistingTasks();
      showToast(
        state.engineOnline ? "Connected to AteXGrab engine!" : "Using Browser Mode (backend unreachable)",
        state.engineOnline ? "success" : "info"
      );
    });
  }

  if (!fetchForm) {
    checkSystemHealth();
    return;
  }

  // =========================================================================
  // Persistent Download History (localStorage)
  // =========================================================================
  function loadHistory() {
    try {
      const raw = localStorage.getItem(STORAGE_HISTORY_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function saveHistoryItem(entry) {
    const list = loadHistory().filter((item) => item.url !== entry.url);
    list.unshift({ ...entry, savedAt: Date.now() });
    localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(list.slice(0, 24)));
    renderHistory();
  }

  function renderHistory() {
    if (!historySection || !historyGrid) return;
    const list = loadHistory();
    historySection.classList.toggle("hidden", list.length === 0);
    historyGrid.innerHTML = "";
    list.forEach((item) => {
      const card = document.createElement("div");
      card.className = "history-card";
      card.innerHTML = `
        <img src="${escapeHtml(item.thumbnail || (isDarkActive() ? "/logo-dark.png" : "/logo-light.png"))}" alt="" class="history-thumb" loading="lazy" />
        <div class="history-meta">
          <div class="history-title" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</div>
          <div class="history-sub">${escapeHtml(item.platform || "Web")} • ${escapeHtml(item.label || "Saved")}</div>
        </div>
        <button type="button" class="ghost-btn small-btn" data-history-url="${escapeHtml(item.url)}">Load</button>
      `;
      historyGrid.appendChild(card);
    });
  }

  if (historyGrid) {
    historyGrid.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-history-url]");
      if (!btn) return;
      const targetUrl = btn.dataset.historyUrl;
      setInputMode("single");
      urlInput.value = targetUrl;
      updateClearButton();
      inspectUrl(targetUrl);
    });
  }

  if (clearHistoryBtn) {
    clearHistoryBtn.addEventListener("click", () => {
      localStorage.removeItem(STORAGE_HISTORY_KEY);
      renderHistory();
      showToast("History cleared", "info");
    });
  }

  // =========================================================================
  // Input Mode Switching (Single Link / Search vs Playlist / Batch Links)
  // =========================================================================
  function setInputMode(nextMode) {
    state.inputMode = nextMode === "batch" ? "batch" : "single";
    const isBatch = state.inputMode === "batch";
    singleInputWrap.classList.toggle("hidden", isBatch);
    batchInput.classList.toggle("hidden", !isBatch);
    fetchBtnLabel.textContent = isBatch ? "Load Batch" : "Fetch Media";
    inputModeHint.textContent = isBatch
      ? "Paste a playlist URL or multiple links (one per line)"
      : "Paste a link or enter keywords to search YouTube";
    inputModeBtns.forEach((b) => {
      const active = b.dataset.inputMode === state.inputMode;
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", active ? "true" : "false");
    });
    showFetchError("");
  }

  inputModeBtns.forEach((btn) => {
    btn.addEventListener("click", () => setInputMode(btn.dataset.inputMode));
  });

  function setFetchLoading(isLoading) {
    fetchBtn.disabled = isLoading;
    if (fetchBtnLabel) {
      fetchBtnLabel.textContent = isLoading
        ? "Loading..."
        : state.inputMode === "batch"
        ? "Load Batch"
        : "Fetch Media";
    }
    if (fetchSpinner) fetchSpinner.classList.toggle("hidden", !isLoading);
  }

  function showFetchError(message) {
    if (!message) {
      fetchError.classList.add("hidden");
      fetchError.textContent = "";
      return;
    }
    fetchError.textContent = message;
    fetchError.classList.remove("hidden");
  }

  function updateClearButton() {
    clearBtn.classList.toggle("hidden", urlInput.value.trim().length === 0);
  }

  // =========================================================================
  // Search & Batch/Playlist Rendering
  // =========================================================================
  function renderSearchResults(query, results) {
    searchHeading.textContent = `YouTube Results for “${query}”`;
    searchGrid.innerHTML = "";
    if (!results || results.length === 0) {
      searchGrid.innerHTML = `<p style="color: var(--text-secondary); font-size: 0.9rem;">No matching videos found.</p>`;
      searchSection.classList.remove("hidden");
      return;
    }

    results.forEach((item) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "search-item";
      card.innerHTML = `
        <div class="search-thumb-wrap">
          <img src="${escapeHtml(item.thumbnail || "")}" alt="" loading="lazy" />
          <span class="thumb-badge duration-badge">${escapeHtml(item.duration_human || "--:--")}</span>
        </div>
        <div class="search-body">
          <div class="search-title">${escapeHtml(item.title)}</div>
          <div class="search-meta">${escapeHtml(item.uploader || "YouTube")}${item.view_count ? " • " + escapeHtml(formatNumber(item.view_count)) : ""}</div>
        </div>
      `;
      card.addEventListener("click", () => {
        urlInput.value = item.url;
        updateClearButton();
        searchSection.classList.add("hidden");
        inspectUrl(item.url);
      });
      searchGrid.appendChild(card);
    });
    searchSection.classList.remove("hidden");
    searchSection.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function renderBatchPicker(title, subtitle, items) {
    state.batchItems = items;
    batchTitle.textContent = title || "Batch / Playlist Queue";
    batchSubtitle.textContent = subtitle || `${items.length} item(s) ready`;
    batchList.innerHTML = "";

    items.forEach((item, idx) => {
      const row = document.createElement("label");
      row.className = "batch-row";
      row.innerHTML = `
        <input type="checkbox" checked data-batch-idx="${idx}" />
        <div class="batch-row-info">
          <div class="batch-row-title">${escapeHtml(item.title || item.url)}</div>
          <div class="batch-row-sub">${escapeHtml(item.uploader || "Link")}${item.duration_human ? " • " + escapeHtml(item.duration_human) : ""}</div>
        </div>
      `;
      batchList.appendChild(row);
    });

    batchSection.classList.remove("hidden");
    batchSection.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  if (batchSelectAllBtn) {
    batchSelectAllBtn.addEventListener("click", () => {
      batchList.querySelectorAll("input[type='checkbox']").forEach((cb) => {
        cb.checked = true;
      });
    });
  }
  if (batchSelectNoneBtn) {
    batchSelectNoneBtn.addEventListener("click", () => {
      batchList.querySelectorAll("input[type='checkbox']").forEach((cb) => {
        cb.checked = false;
      });
    });
  }
  if (closeBatchBtn) {
    closeBatchBtn.addEventListener("click", () => batchSection.classList.add("hidden"));
  }
  if (startBatchBtn) {
    startBatchBtn.addEventListener("click", async () => {
      const selected = [];
      batchList.querySelectorAll("input[type='checkbox']:checked").forEach((cb) => {
        const idx = Number(cb.dataset.batchIdx);
        if (state.batchItems[idx]) {
          selected.push({
            url: state.batchItems[idx].url,
            title: state.batchItems[idx].title,
          });
        }
      });
      if (selected.length === 0) {
        showToast("Select at least one item.", "error");
        return;
      }
      const [mode, quality, container] = (batchPresetSelect.value || "video|best|mp4").split("|");
      startBatchBtn.disabled = true;
      try {
        const res = await apiRequest(apiUrl("/api/batch"), {
          method: "POST",
          body: JSON.stringify({ items: selected, mode, quality, container }),
        });
        (res.tasks || []).forEach((t) => upsertTask(t));
        ensurePolling();
        batchSection.classList.add("hidden");
        showToast(`Queued ${selected.length} download(s)!`, "success");
      } catch (err) {
        showToast(err.message || "Batch queue failed.", "error");
      } finally {
        startBatchBtn.disabled = false;
      }
    });
  }

  // =========================================================================
  // Preview, Profiles, Subtitles & Options
  // =========================================================================
  function setMode(nextMode) {
    state.mode = nextMode === "audio" ? "audio" : "video";
    modeButtons.forEach((b) => {
      const active = b.dataset.mode === state.mode;
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", active ? "true" : "false");
    });
    renderQualityOptions();
  }

  function applyQuickProfile(profileName) {
    profileChips.forEach((c) => c.classList.toggle("active", c.dataset.profile === profileName));
    if (profileName === "mobile-1080") {
      containerSelect.value = "mp4";
      state.selectedQuality = "1080";
      setMode("video");
    } else if (profileName === "podcast-mp3") {
      state.selectedQuality = "mp3-192";
      embedTagsCheck.checked = true;
      setMode("audio");
    } else if (profileName === "studio-mp3") {
      state.selectedQuality = "mp3-320";
      embedTagsCheck.checked = true;
      setMode("audio");
    } else if (profileName === "gif-clip") {
      containerSelect.value = "gif";
      state.selectedQuality = "480";
      if (!trimStartInput.value.trim() && !trimEndInput.value.trim()) {
        trimStartInput.value = "00:00";
        trimEndInput.value = "00:06";
      }
      setMode("video");
      showToast("GIF Clip selected (default 00:00 to 00:06 — adjust trim times if desired)", "info");
    }
  }

  profileChips.forEach((chip) => {
    chip.addEventListener("click", () => applyQuickProfile(chip.dataset.profile));
  });

  function getThumbnailProxyUrl(rawUrl, filename, inline = false) {
    if (!rawUrl) return "";
    if (state.engineOnline) {
      return apiUrl(`/api/thumbnail-proxy?url=${encodeURIComponent(rawUrl)}&filename=${encodeURIComponent(filename || "thumbnail.jpg")}&inline=${inline ? "true" : "false"}`);
    }
    return `/.netlify/functions/inspect?action=download&target=${encodeURIComponent(rawUrl)}&filename=${encodeURIComponent(filename || "thumbnail.jpg")}${inline ? "&inline=1" : ""}`;
  }

  let thumbFallbackQueue = [];

  function setPreviewMedia(info) {
    thumbFallbackQueue = [];
    if (mediaVideoPlayer) {
      mediaVideoPlayer.pause();
      mediaVideoPlayer.removeAttribute("src");
      mediaVideoPlayer.classList.add("hidden");
    }

    if (info.direct_media_url && !info.is_audio_file && mediaVideoPlayer) {
      mediaThumb.classList.add("hidden");
      thumbFallback.classList.add("hidden");
      mediaVideoPlayer.src = info.direct_media_url;
      mediaVideoPlayer.poster = info.thumbnail || "";
      mediaVideoPlayer.classList.remove("hidden");
      return;
    }

    const candidates = [];
    if (info.thumbnail) candidates.push(info.thumbnail);
    if (info.thumbnail_fallback && info.thumbnail_fallback !== info.thumbnail) {
      candidates.push(info.thumbnail_fallback);
    }
    if (info.thumbnail) {
      candidates.push(getThumbnailProxyUrl(info.thumbnail, "preview.jpg", true));
    }

    if (candidates.length > 0) {
      const first = candidates.shift();
      thumbFallbackQueue = candidates;
      mediaThumb.src = first;
      mediaThumb.classList.remove("hidden");
      thumbFallback.classList.add("hidden");
    } else {
      mediaThumb.classList.add("hidden");
      thumbFallback.classList.remove("hidden");
    }
  }

  function renderEnginePreview(info) {
    state.mediaInfo = info;
    state.ffmpegAvailable = Boolean(info.ffmpeg_available);

    engineFormatControls.classList.remove("hidden");
    browserFormatControls.classList.add("hidden");

    mediaTitle.textContent = info.title || "Untitled Media";
    mediaUploader.textContent = info.uploader || "Unknown Creator";
    mediaPlatform.textContent = info.platform || "Web";
    mediaDuration.textContent = info.duration_human || "Unknown";

    const viewsText = formatNumber(info.view_count);
    mediaViews.textContent = viewsText || info.webpage_url || "";
    liveBadge.classList.toggle("hidden", !info.is_live);

    setPreviewMedia(info);

    const safeName = (info.title || "atexgrab-thumbnail").replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 60);
    if (downloadThumbBtn) {
      if (info.thumbnail) {
        downloadThumbBtn.href = getThumbnailProxyUrl(info.thumbnail, `${safeName}-thumbnail.jpg`, false);
        downloadThumbBtn.setAttribute("download", `${safeName}-thumbnail.jpg`);
        downloadThumbBtn.classList.remove("hidden");
      } else {
        downloadThumbBtn.classList.add("hidden");
      }
    }

    // Reset trim inputs cleanly for new media
    trimStartInput.value = "";
    trimEndInput.value = "";

    // Subtitles dropdown
    const subs = info.subtitles || [];
    if (subs.length > 0) {
      subtitleLangSelect.innerHTML = "";
      subs.forEach((s) => {
        const opt = document.createElement("option");
        opt.value = s.code;
        opt.textContent = `${s.name} (${s.code})${s.auto ? " [Auto]" : ""}`;
        subtitleLangSelect.appendChild(opt);
      });
      subtitlesRow.classList.remove("hidden");
      embedSubWrap.classList.toggle("hidden", !state.ffmpegAvailable);
    } else {
      subtitlesRow.classList.add("hidden");
      embedSubWrap.classList.add("hidden");
      embedSubCheck.checked = false;
    }

    renderQualityOptions();
    previewSection.classList.remove("hidden");
    previewSection.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function renderBrowserPreview(info) {
    state.mediaInfo = info;

    engineFormatControls.classList.add("hidden");
    browserFormatControls.classList.remove("hidden");

    mediaTitle.textContent = info.title || "Media Link";
    mediaUploader.textContent = info.uploader || info.platform || "Web";
    mediaPlatform.textContent = info.platform || "Web";
    mediaDuration.textContent = info.direct_media_ext ? info.direct_media_ext.toUpperCase() : "Preview";
    mediaViews.textContent = info.webpage_url || "";
    liveBadge.classList.add("hidden");

    setPreviewMedia(info);

    const safeName = (info.title || "atexgrab-media").replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 60);

    if (info.direct_media_url) {
      const ext = info.direct_media_ext || "mp4";
      browserDirectDownloadBtn.href = `/.netlify/functions/inspect?action=download&target=${encodeURIComponent(info.direct_media_url)}&filename=${encodeURIComponent(`${safeName}.${ext}`)}`;
      browserDirectDownloadBtn.setAttribute("download", `${safeName}.${ext}`);
      browserDirectDownloadBtn.textContent = info.is_audio_file ? "Download Audio" : "Download Video";
      browserDirectDownloadBtn.dataset.requiresEngine = "false";
    } else {
      browserDirectDownloadBtn.href = "#";
      browserDirectDownloadBtn.removeAttribute("download");
      browserDirectDownloadBtn.textContent = "Download Video";
      browserDirectDownloadBtn.dataset.requiresEngine = "true";
    }

    if (info.thumbnail) {
      browserThumbDownloadBtn.href = getThumbnailProxyUrl(info.thumbnail, `${safeName}-thumbnail.jpg`, false);
      browserThumbDownloadBtn.setAttribute("download", `${safeName}-thumbnail.jpg`);
      browserThumbDownloadBtn.classList.remove("hidden");
    } else {
      browserThumbDownloadBtn.classList.add("hidden");
    }

    browserOpenSourceBtn.href = info.webpage_url || "#";
    browserEngineNote.classList.toggle("hidden", !info.requires_local_engine);

    saveHistoryItem({
      url: info.webpage_url,
      title: info.title,
      platform: info.platform,
      thumbnail: info.thumbnail,
      label: info.direct_media_url ? "Direct Media" : "Browser Preview",
    });

    previewSection.classList.remove("hidden");
    previewSection.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function renderQualityOptions() {
    if (!state.mediaInfo || state.mediaInfo.mode === "browser") return;

    const isVideo = state.mode === "video";
    const options = isVideo ? state.mediaInfo.video_options : state.mediaInfo.audio_options;

    containerWrap.classList.toggle("hidden", !isVideo || !state.ffmpegAvailable);
    qualityHeading.textContent = isVideo ? "Select Video Quality" : "Select Audio Format";
    downloadBtnLabel.textContent = isVideo
      ? containerSelect.value === "gif"
        ? "Create Animated GIF"
        : "Download Video"
      : "Download Audio";

    const validIds = options.filter((o) => o.available).map((o) => o.id);
    if (!validIds.includes(state.selectedQuality)) {
      state.selectedQuality = validIds[0] || (options[0] ? options[0].id : "best");
    }

    qualityGrid.innerHTML = "";
    options.forEach((opt) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "quality-card";
      if (opt.id === state.selectedQuality) card.classList.add("selected");
      card.disabled = !opt.available;
      card.setAttribute("role", "radio");
      card.setAttribute("aria-checked", opt.id === state.selectedQuality ? "true" : "false");

      card.innerHTML = `
        <div class="q-top">
          <span class="q-label">${escapeHtml(opt.label)}</span>
          <span class="q-badge">${escapeHtml(opt.badge || "")}</span>
        </div>
        <div class="q-meta">
          <span>${escapeHtml(opt.codec || "Auto")}</span>
          <span>${escapeHtml(opt.size_human || "")}</span>
        </div>
        <div class="q-note">${escapeHtml(opt.note || "")}</div>
      `;

      card.addEventListener("click", () => {
        if (!opt.available) return;
        state.selectedQuality = opt.id;
        renderQualityOptions();
      });

      qualityGrid.appendChild(card);
    });

    downloadBtn.disabled = validIds.length === 0;
  }

  containerSelect.addEventListener("change", () => {
    renderQualityOptions();
  });

  // =========================================================================
  // API Actions
  // =========================================================================
  async function inspectUrl(url) {
    showFetchError("");
    setFetchLoading(true);
    try {
      if (state.engineOnline) {
        const info = await apiRequest(apiUrl("/api/info"), {
          method: "POST",
          body: JSON.stringify({ url }),
        });
        renderEnginePreview(info);
      } else if (!isLocalServer) {
        const info = await apiRequest("/.netlify/functions/inspect", {
          method: "POST",
          body: JSON.stringify({ url }),
        });
        renderBrowserPreview(info);
      } else {
        throw new Error("Local AteXGrab server is not responding. Restart uvicorn on http://127.0.0.1:8000.");
      }
    } catch (err) {
      showFetchError(err.message || "Could not extract media details.");
    } finally {
      setFetchLoading(false);
    }
  }

  async function searchQuery(query) {
    if (!state.engineOnline) {
      showFetchError("Keyword search requires the Local / Cloud engine. In Browser Mode, paste a direct URL.");
      return;
    }
    showFetchError("");
    setFetchLoading(true);
    try {
      const data = await apiRequest(apiUrl("/api/search"), {
        method: "POST",
        body: JSON.stringify({ query, limit: 6 }),
      });
      renderSearchResults(query, data.results || []);
    } catch (err) {
      showFetchError(err.message || "Search failed.");
    } finally {
      setFetchLoading(false);
    }
  }

  async function handleBatchSubmit() {
    if (!state.engineOnline) {
      showFetchError("Playlist & batch downloads require the Local / Cloud engine.");
      return;
    }
    const lines = batchInput.value
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => looksLikeUrl(l));

    if (lines.length === 0) {
      showFetchError("Paste a playlist URL or at least one valid http(s):// link.");
      return;
    }

    showFetchError("");
    setFetchLoading(true);
    try {
      if (lines.length === 1) {
        const playlist = await apiRequest(apiUrl("/api/playlist"), {
          method: "POST",
          body: JSON.stringify({ url: lines[0], limit: 25 }),
        });
        renderBatchPicker(
          playlist.title,
          `${playlist.uploader} • ${playlist.count} item(s)`,
          playlist.entries || []
        );
      } else {
        renderBatchPicker(
          "Custom Batch Links",
          `${lines.length} link(s) pasted`,
          lines.slice(0, 25).map((u, i) => ({
            index: i + 1,
            title: u,
            uploader: "Custom URL",
            url: u,
          }))
        );
      }
    } catch (err) {
      showFetchError(err.message || "Could not load playlist or batch links.");
    } finally {
      setFetchLoading(false);
    }
  }

  async function handleFetchSubmit(event) {
    event.preventDefault();
    if (state.inputMode === "batch") {
      await handleBatchSubmit();
      return;
    }

    const raw = urlInput.value.trim();
    if (!raw) {
      showFetchError("Please paste a valid media link first.");
      urlInput.focus();
      return;
    }

    if (looksLikeUrl(raw)) {
      searchSection.classList.add("hidden");
      await inspectUrl(raw);
    } else {
      await searchQuery(raw);
    }
  }

  async function handleStartDownload() {
    if (!state.mediaInfo || !state.engineOnline) return;

    const url = state.mediaInfo.webpage_url || urlInput.value.trim();
    const isVideo = state.mode === "video";
    let container = "mp4";

    if (isVideo) {
      container = containerSelect.value || "mp4";
    } else {
      const chosen = (state.mediaInfo.audio_options || []).find((o) => o.id === state.selectedQuality);
      container = chosen ? chosen.audio_format : "mp3";
    }

    downloadBtn.disabled = true;
    try {
      const task = await apiRequest(apiUrl("/api/download"), {
        method: "POST",
        body: JSON.stringify({
          url,
          mode: state.mode,
          quality: state.selectedQuality,
          container,
          title: state.mediaInfo.title,
          trim_start: trimStartInput.value.trim() || null,
          trim_end: trimEndInput.value.trim() || null,
          embed_metadata: embedTagsCheck.checked,
          embed_thumbnail: embedTagsCheck.checked,
          embed_subtitles: isVideo && embedSubCheck.checked,
          subtitle_lang: subtitleLangSelect.value || "en",
        }),
      });
      upsertTask(task);
      ensurePolling();
      saveHistoryItem({
        url,
        title: state.mediaInfo.title,
        platform: state.mediaInfo.platform,
        thumbnail: state.mediaInfo.thumbnail,
        label: `${state.mode.toUpperCase()} • ${container.toUpperCase()}`,
      });
      showToast("Download started!", "info");
    } catch (err) {
      showToast(err.message || "Failed to start download.", "error");
    } finally {
      downloadBtn.disabled = false;
    }
  }

  if (downloadSubBtn) {
    downloadSubBtn.addEventListener("click", async () => {
      if (!state.mediaInfo || !state.engineOnline) return;
      const url = state.mediaInfo.webpage_url || urlInput.value.trim();
      try {
        const task = await apiRequest(apiUrl("/api/download"), {
          method: "POST",
          body: JSON.stringify({
            url,
            mode: "subtitle",
            quality: "best",
            container: subtitleFmtSelect.value || "srt",
            title: `${state.mediaInfo.title} (Subtitles)`,
            subtitle_lang: subtitleLangSelect.value || "en",
          }),
        });
        upsertTask(task);
        ensurePolling();
        showToast("Downloading captions...", "info");
      } catch (err) {
        showToast(err.message || "Failed to download captions.", "error");
      }
    });
  }

  function triggerBrowserSave(downloadPath, filename) {
    const a = document.createElement("a");
    a.href = apiUrl(downloadPath);
    if (filename) a.download = filename;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function upsertTask(task) {
    state.tasks.set(task.task_id, task);

    if (
      task.status === "completed" &&
      task.download_url &&
      !state.autoTriggeredFiles.has(task.task_id)
    ) {
      state.autoTriggeredFiles.add(task.task_id);
      triggerBrowserSave(task.download_url, task.filename);
      showToast(`Ready: ${task.filename || task.title}`, "success");
    }

    renderTasks();
  }

  function renderTasks() {
    const items = Array.from(state.tasks.values()).sort((a, b) => b.created_at - a.created_at);
    queueSection.classList.toggle("hidden", items.length === 0);

    const completedTasks = items.filter((t) => t.status === "completed");
    const hasFinished = items.some((t) => ["completed", "error", "cancelled"].includes(t.status));
    clearFinishedBtn.classList.toggle("hidden", !hasFinished);
    if (exportZipBtn) {
      exportZipBtn.classList.toggle("hidden", completedTasks.length < 2);
    }

    tasksList.innerHTML = "";
    items.forEach((task) => {
      const el = document.createElement("div");
      el.className = "task-item";

      const isActive = ["queued", "downloading", "processing"].includes(task.status);
      const isComplete = task.status === "completed";
      const isError = task.status === "error" || task.status === "cancelled";

      const modeLabel = task.mode === "audio" ? "Audio" : task.mode === "subtitle" ? "Captions" : "Video";
      const qualityLabel = task.quality === "best" ? "Best" : task.quality;
      const pct = Math.min(100, Math.max(0, Number(task.progress || 0))).toFixed(1);

      let fillClass = "progress-fill";
      if (isActive) fillClass += " is-active";
      if (isComplete) fillClass += " is-complete";
      if (isError) fillClass += " is-error";

      const sizeText = isComplete
        ? task.filesize_human
        : task.total_bytes
        ? `${task.downloaded_human} / ${task.total_human}`
        : task.downloaded_bytes > 0
        ? task.downloaded_human
        : "--";

      const resolvedFileUrl = task.download_url ? apiUrl(task.download_url) : "";
      const trimBadge =
        task.trim_start !== null || task.trim_end !== null
          ? `<span class="task-pill">Trimmed</span>`
          : "";

      el.innerHTML = `
        <div class="task-top">
          <div class="task-info">
            <div class="task-title" title="${escapeHtml(task.title)}">${escapeHtml(task.title)}</div>
            <div class="task-sub">
              <span class="task-pill">${escapeHtml(modeLabel)} • ${escapeHtml(qualityLabel)} • ${escapeHtml(task.container)}</span>
              ${trimBadge}
              <span class="task-pill task-status-${escapeHtml(task.status)}">${escapeHtml(task.status)}</span>
              <span>${escapeHtml(task.stage || "")}</span>
            </div>
          </div>
          <div class="task-actions">
            ${
              isComplete && resolvedFileUrl
                ? `<a href="${escapeHtml(resolvedFileUrl)}" class="save-btn" download="${escapeHtml(task.filename || "")}">Save File</a>`
                : ""
            }
            ${
              isActive
                ? `<button type="button" class="danger-btn" data-action="cancel" data-id="${escapeHtml(task.task_id)}">Cancel</button>`
                : `<button type="button" class="ghost-btn small-btn" data-action="remove" data-id="${escapeHtml(task.task_id)}">Remove</button>`
            }
          </div>
        </div>
        <div class="progress-track">
          <div class="${fillClass}" style="width: ${isComplete ? 100 : pct}%"></div>
        </div>
        <div class="task-telemetry">
          <span>${isComplete ? "100.0%" : `${pct}%`}</span>
          <span>Size: ${escapeHtml(sizeText)}</span>
          <span>Speed: ${escapeHtml(isActive ? task.speed_human : "--")}</span>
          <span>ETA: ${escapeHtml(isActive ? task.eta_human : "--")}</span>
        </div>
        ${task.error ? `<div class="task-error-msg">${escapeHtml(task.error)}</div>` : ""}
      `;
      tasksList.appendChild(el);
    });
  }

  if (exportZipBtn) {
    exportZipBtn.addEventListener("click", async () => {
      const ids = Array.from(state.tasks.values())
        .filter((t) => t.status === "completed")
        .map((t) => t.task_id);
      if (ids.length === 0) return;

      exportZipBtn.disabled = true;
      exportZipBtn.textContent = "Building ZIP...";
      try {
        const res = await fetch(apiUrl("/api/batch-zip"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ task_ids: ids }),
        });
        if (!res.ok) throw new Error("ZIP export failed");
        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = "AteXGrab-Batch.zip";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 3000);
        showToast("ZIP archive ready!", "success");
      } catch (err) {
        showToast(err.message || "Could not export ZIP.", "error");
      } finally {
        exportZipBtn.disabled = false;
        exportZipBtn.textContent = "Download Completed ZIP";
      }
    });
  }

  async function pollActiveTasks() {
    const activeTasks = Array.from(state.tasks.values()).filter((t) =>
      ["queued", "downloading", "processing"].includes(t.status)
    );
    if (activeTasks.length === 0) {
      stopPolling();
      return;
    }
    await Promise.all(
      activeTasks.map(async (t) => {
        try {
          const updated = await apiRequest(apiUrl(`/api/progress/${t.task_id}`));
          upsertTask(updated);
        } catch {
          // Ignore transient polling error
        }
      })
    );
  }

  function ensurePolling() {
    if (state.pollTimer !== null) return;
    state.pollTimer = setInterval(pollActiveTasks, 500);
  }

  function stopPolling() {
    if (state.pollTimer !== null) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  async function restoreExistingTasks() {
    if (!state.engineOnline) return;
    try {
      const res = await apiRequest(apiUrl("/api/tasks"));
      if (res && Array.isArray(res.tasks)) {
        res.tasks.forEach((task) => {
          if (task.status === "completed") state.autoTriggeredFiles.add(task.task_id);
          state.tasks.set(task.task_id, task);
        });
        renderTasks();
        if (res.tasks.some((t) => ["queued", "downloading", "processing"].includes(t.status))) {
          ensurePolling();
        }
      }
    } catch {
      // Ignore
    }
  }

  // Event listeners
  if (browserDirectDownloadBtn) {
    browserDirectDownloadBtn.addEventListener("click", (event) => {
      if (browserDirectDownloadBtn.dataset.requiresEngine === "true") {
        event.preventDefault();
        browserEngineNote.classList.remove("hidden");
        browserEngineNote.scrollIntoView({ behavior: "smooth", block: "nearest" });
        showToast("Video muxing requires Local Setup or a Cloud Engine URL (Thumbnail download works right here!)", "info");
      }
    });
  }

  mediaThumb.addEventListener("error", () => {
    if (thumbFallbackQueue.length > 0) {
      const nextSrc = thumbFallbackQueue.shift();
      mediaThumb.src = nextSrc;
      return;
    }
    mediaThumb.classList.add("hidden");
    thumbFallback.classList.remove("hidden");
  });

  urlInput.addEventListener("input", () => {
    updateClearButton();
    showFetchError("");
  });

  clearBtn.addEventListener("click", () => {
    urlInput.value = "";
    updateClearButton();
    showFetchError("");
    urlInput.focus();
  });

  closeSearchBtn.addEventListener("click", () => {
    searchSection.classList.add("hidden");
  });

  pasteBtn.addEventListener("click", async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text && text.trim()) {
        urlInput.value = text.trim();
        updateClearButton();
        showFetchError("");
        showToast("Link pasted from clipboard", "info");
      } else {
        showToast("Clipboard is empty", "info");
      }
    } catch {
      urlInput.focus();
      showToast("Press Ctrl+V / Cmd+V to paste", "info");
    }
  });

  fetchForm.addEventListener("submit", handleFetchSubmit);
  downloadBtn.addEventListener("click", handleStartDownload);

  modeButtons.forEach((btn) => {
    btn.addEventListener("click", () => setMode(btn.dataset.mode));
  });

  tasksList.addEventListener("click", async (event) => {
    const btn = event.target.closest("button[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    const id = btn.dataset.id;
    if (!id) return;

    if (action === "cancel") {
      try {
        const updated = await apiRequest(apiUrl(`/api/cancel/${id}`), { method: "POST" });
        upsertTask(updated);
      } catch (err) {
        showToast(err.message, "error");
      }
    } else if (action === "remove") {
      try {
        await apiRequest(apiUrl(`/api/tasks/${id}`), { method: "DELETE" });
        state.tasks.delete(id);
        renderTasks();
      } catch (err) {
        showToast(err.message, "error");
      }
    }
  });

  clearFinishedBtn.addEventListener("click", async () => {
    const finished = Array.from(state.tasks.values()).filter((t) =>
      ["completed", "error", "cancelled"].includes(t.status)
    );
    await Promise.all(
      finished.map(async (t) => {
        try {
          await apiRequest(apiUrl(`/api/tasks/${t.task_id}`), { method: "DELETE" });
          state.tasks.delete(t.task_id);
        } catch {
          // Ignore individual cleanup error
        }
      })
    );
    renderTasks();
  });

  renderHistory();
  (async () => {
    await checkSystemHealth();
    await restoreExistingTasks();
  })();
})();
