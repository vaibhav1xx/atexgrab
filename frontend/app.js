(() => {
  "use strict";

  const isLocalServer =
    window.location.hostname === "127.0.0.1" ||
    window.location.hostname === "localhost";

  const STORAGE_ENGINE_KEY = "atexgrab_engine_url";

  function resolveSavedEngine() {
    const saved = localStorage.getItem(STORAGE_ENGINE_KEY);
    if (saved) return saved.replace(/\/+$/, "");
    return isLocalServer ? "" : "http://127.0.0.1:8000";
  }

  const state = {
    apiBase: resolveSavedEngine(),
    engineOnline: false,
    ffmpegAvailable: true,
    mediaInfo: null,
    mode: "video",
    selectedQuality: "best",
    tasks: new Map(),
    autoTriggeredFiles: new Set(),
    pollTimer: null,
  };

  // DOM references
  const engineStatusBtn = document.getElementById("engineStatusBtn");
  const ffmpegStatusPill = document.getElementById("ffmpegStatusPill");
  const ffmpegBanner = document.getElementById("ffmpegBanner");

  const engineModal = document.getElementById("engineModal");
  const closeModalBtn = document.getElementById("closeModalBtn");
  const engineUrlInput = document.getElementById("engineUrlInput");
  const resetEngineBtn = document.getElementById("resetEngineBtn");
  const saveEngineBtn = document.getElementById("saveEngineBtn");

  // Guide 2-part tab logic (on guide.html)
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
    if (window.location.hash === "#local") {
      setActiveGuideTab("local");
    } else {
      setActiveGuideTab("browser");
    }
    window.addEventListener("hashchange", () => {
      setActiveGuideTab(window.location.hash === "#local" ? "local" : "browser");
    });
  }

  // Downloader DOM references (on index.html)
  const fetchForm = document.getElementById("fetchForm");
  const urlInput = document.getElementById("urlInput");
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

  const previewSection = document.getElementById("previewSection");
  const mediaThumb = document.getElementById("mediaThumb");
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

  const segButtons = document.querySelectorAll(".seg-btn");
  const containerWrap = document.getElementById("containerWrap");
  const containerSelect = document.getElementById("containerSelect");
  const qualityHeading = document.getElementById("qualityHeading");
  const qualityGrid = document.getElementById("qualityGrid");
  const downloadBtn = document.getElementById("downloadBtn");
  const downloadBtnLabel = document.getElementById("downloadBtnLabel");

  const queueSection = document.getElementById("queueSection");
  const tasksList = document.getElementById("tasksList");
  const clearFinishedBtn = document.getElementById("clearFinishedBtn");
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
      if (engineUrlInput) {
        engineUrlInput.value = localStorage.getItem(STORAGE_ENGINE_KEY) || "";
      }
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

  function setFetchLoading(isLoading) {
    fetchBtn.disabled = isLoading;
    if (fetchBtnLabel) fetchBtnLabel.textContent = isLoading ? "Fetching..." : "Fetch Media";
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

  function renderSearchResults(query, results) {
    searchHeading.textContent = `YouTube Results for “${query}”`;
    searchGrid.innerHTML = "";

    if (!results || results.length === 0) {
      searchGrid.innerHTML = `<p style="color: var(--text-secondary); font-size: 0.9rem;">No matching videos found. Try another query or paste a direct URL.</p>`;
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

    if (info.thumbnail) {
      mediaThumb.src = info.thumbnail;
      mediaThumb.classList.remove("hidden");
      thumbFallback.classList.add("hidden");
    } else {
      mediaThumb.classList.add("hidden");
      thumbFallback.classList.remove("hidden");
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

    if (info.thumbnail) {
      mediaThumb.src = info.thumbnail;
      mediaThumb.classList.remove("hidden");
      thumbFallback.classList.add("hidden");
    } else {
      mediaThumb.classList.add("hidden");
      thumbFallback.classList.remove("hidden");
    }

    const safeName = (info.title || "atexgrab-media").replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 60);

    if (info.direct_media_url) {
      const ext = info.direct_media_ext || "mp4";
      browserDirectDownloadBtn.href = `/.netlify/functions/inspect?action=download&target=${encodeURIComponent(info.direct_media_url)}&filename=${encodeURIComponent(`${safeName}.${ext}`)}`;
      browserDirectDownloadBtn.classList.remove("hidden");
    } else {
      browserDirectDownloadBtn.classList.add("hidden");
    }

    if (info.thumbnail) {
      browserThumbDownloadBtn.href = `/.netlify/functions/inspect?action=download&target=${encodeURIComponent(info.thumbnail)}&filename=${encodeURIComponent(`${safeName}-thumbnail.jpg`)}`;
      browserThumbDownloadBtn.classList.remove("hidden");
    } else {
      browserThumbDownloadBtn.classList.add("hidden");
    }

    browserOpenSourceBtn.href = info.webpage_url || "#";
    browserEngineNote.classList.toggle("hidden", !info.requires_local_engine);

    previewSection.classList.remove("hidden");
    previewSection.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function renderQualityOptions() {
    if (!state.mediaInfo || state.mediaInfo.mode === "browser") return;

    const isVideo = state.mode === "video";
    const options = isVideo ? state.mediaInfo.video_options : state.mediaInfo.audio_options;

    containerWrap.classList.toggle("hidden", !isVideo || !state.ffmpegAvailable);
    qualityHeading.textContent = isVideo ? "Select Video Quality" : "Select Audio Format";
    downloadBtnLabel.textContent = isVideo ? "Download Video" : "Download Audio";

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
      showFetchError("Keyword search requires the Local Setup engine. In Browser Mode, please paste a direct URL.");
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

  async function handleFetchSubmit(event) {
    event.preventDefault();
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
        }),
      });
      upsertTask(task);
      ensurePolling();
      showToast("Download started!", "info");
    } catch (err) {
      showToast(err.message || "Failed to start download.", "error");
    } finally {
      downloadBtn.disabled = false;
    }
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

    const hasFinished = items.some((t) => ["completed", "error", "cancelled"].includes(t.status));
    clearFinishedBtn.classList.toggle("hidden", !hasFinished);

    tasksList.innerHTML = "";
    items.forEach((task) => {
      const el = document.createElement("div");
      el.className = "task-item";

      const isActive = ["queued", "downloading", "processing"].includes(task.status);
      const isComplete = task.status === "completed";
      const isError = task.status === "error" || task.status === "cancelled";

      const modeLabel = task.mode === "audio" ? "Audio" : "Video";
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

      el.innerHTML = `
        <div class="task-top">
          <div class="task-info">
            <div class="task-title" title="${escapeHtml(task.title)}">${escapeHtml(task.title)}</div>
            <div class="task-sub">
              <span class="task-pill">${escapeHtml(modeLabel)} • ${escapeHtml(qualityLabel)} • ${escapeHtml(task.container)}</span>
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
  mediaThumb.addEventListener("error", () => {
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

  segButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.mode;
      if (mode === state.mode) return;
      state.mode = mode;
      segButtons.forEach((b) => {
        const active = b.dataset.mode === mode;
        b.classList.toggle("active", active);
        b.setAttribute("aria-selected", active ? "true" : "false");
      });
      renderQualityOptions();
    });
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

  (async () => {
    await checkSystemHealth();
    await restoreExistingTasks();
  })();
})();
