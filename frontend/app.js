(() => {
  "use strict";

  const isLocalServer =
    window.location.hostname === "127.0.0.1" ||
    window.location.hostname === "localhost";

  const STORAGE_THEME_KEY = "atexgrab_theme";
  const STORAGE_ENGINE_KEY = "atexgrab_engine_url";

  function resolveInitialApiBase() {
    const saved = localStorage.getItem(STORAGE_ENGINE_KEY);
    if (saved !== null) return saved.replace(/\/+$/, "");
    return isLocalServer ? "" : "http://127.0.0.1:8000";
  }

  const state = {
    apiBase: resolveInitialApiBase(),
    mediaInfo: null,
    mode: "video",
    selectedQuality: "best",
    tasks: new Map(),
    autoTriggeredFiles: new Set(),
    pollTimer: null,
    ffmpegAvailable: true,
    engineOnline: false,
  };

  // Theme initialization (runs across all pages: index, guide, license)
  const themeSelect = document.getElementById("themeSelect");
  const savedTheme = localStorage.getItem(STORAGE_THEME_KEY) || "apple-obsidian";
  document.documentElement.setAttribute("data-theme", savedTheme);
  if (themeSelect) {
    themeSelect.value = savedTheme;
    themeSelect.addEventListener("change", () => {
      const next = themeSelect.value;
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem(STORAGE_THEME_KEY, next);
    });
  }

  // DOM references (safe for subpages that only share navbar/theme/status)
  const engineStatusBtn = document.getElementById("engineStatusBtn");
  const ffmpegStatusPill = document.getElementById("ffmpegStatusPill");
  const ffmpegBanner = document.getElementById("ffmpegBanner");
  const remoteNotice = document.getElementById("remoteNotice");
  const remoteEngineLabel = document.getElementById("remoteEngineLabel");
  const retryEngineBtn = document.getElementById("retryEngineBtn");

  const engineModal = document.getElementById("engineModal");
  const closeModalBtn = document.getElementById("closeModalBtn");
  const engineUrlInput = document.getElementById("engineUrlInput");
  const resetEngineBtn = document.getElementById("resetEngineBtn");
  const saveEngineBtn = document.getElementById("saveEngineBtn");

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

  async function apiRequest(path, options = {}) {
    const response = await fetch(apiUrl(path), {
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
    if (!engineStatusBtn || !ffmpegStatusPill) return;
    try {
      const health = await apiRequest("/api/health");
      state.engineOnline = true;
      engineStatusBtn.textContent = `yt-dlp ${health.yt_dlp_version}`;
      engineStatusBtn.className = "status-pill status-ok";
      if (remoteNotice) remoteNotice.classList.add("hidden");

      state.ffmpegAvailable = Boolean(health.ffmpeg && health.ffmpeg.available);
      if (state.ffmpegAvailable) {
        ffmpegStatusPill.textContent = "FFmpeg Ready";
        ffmpegStatusPill.className = "status-pill status-ok";
        if (ffmpegBanner) ffmpegBanner.classList.add("hidden");
      } else {
        ffmpegStatusPill.textContent = "FFmpeg Missing";
        ffmpegStatusPill.className = "status-pill status-warn";
        if (ffmpegBanner) ffmpegBanner.classList.remove("hidden");
      }
    } catch {
      state.engineOnline = false;
      engineStatusBtn.textContent = isLocalServer ? "Engine Offline" : "Connect Engine";
      engineStatusBtn.className = isLocalServer ? "status-pill status-err" : "status-pill status-warn";
      ffmpegStatusPill.textContent = "Standby";
      ffmpegStatusPill.className = "status-pill status-neutral";
      if (ffmpegBanner) ffmpegBanner.classList.add("hidden");
      if (remoteNotice) {
        if (remoteEngineLabel) remoteEngineLabel.textContent = state.apiBase || "http://127.0.0.1:8000";
        remoteNotice.classList.remove("hidden");
      }
    }
  }

  // Modal controls
  if (engineStatusBtn && engineModal) {
    engineStatusBtn.addEventListener("click", () => {
      if (engineUrlInput) engineUrlInput.value = state.apiBase || (isLocalServer ? "" : "http://127.0.0.1:8000");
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
    resetEngineBtn.addEventListener("click", () => {
      localStorage.removeItem(STORAGE_ENGINE_KEY);
      state.apiBase = resolveInitialApiBase();
      engineUrlInput.value = state.apiBase;
      checkSystemHealth();
      restoreExistingTasks();
      if (engineModal) engineModal.classList.add("hidden");
      showToast("Reset backend URL to default", "info");
    });
  }
  if (saveEngineBtn && engineUrlInput) {
    saveEngineBtn.addEventListener("click", async () => {
      const cleaned = engineUrlInput.value.trim().replace(/\/+$/, "");
      localStorage.setItem(STORAGE_ENGINE_KEY, cleaned);
      state.apiBase = cleaned;
      if (engineModal) engineModal.classList.add("hidden");
      await checkSystemHealth();
      await restoreExistingTasks();
      showToast(state.engineOnline ? "Connected to AteXGrab Engine!" : "Could not reach that backend URL", state.engineOnline ? "success" : "error");
    });
  }
  if (retryEngineBtn) {
    retryEngineBtn.addEventListener("click", async () => {
      await checkSystemHealth();
      if (state.engineOnline) {
        await restoreExistingTasks();
        showToast("Connected to local AteXGrab Engine!", "success");
      } else {
        showToast("Local server still unreachable on " + (state.apiBase || "same origin"), "error");
      }
    });
  }

  // Stop here on static Guide / License subpages
  if (!fetchForm) {
    checkSystemHealth();
    return;
  }

  function setFetchLoading(isLoading) {
    fetchBtn.disabled = isLoading;
    if (fetchBtnLabel) fetchBtnLabel.textContent = isLoading ? "Loading..." : "Fetch Media";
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

  function renderPreview(info) {
    state.mediaInfo = info;
    state.ffmpegAvailable = Boolean(info.ffmpeg_available);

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

  function renderQualityOptions() {
    if (!state.mediaInfo) return;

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
      const info = await apiRequest("/api/info", {
        method: "POST",
        body: JSON.stringify({ url }),
      });
      renderPreview(info);
    } catch (err) {
      showFetchError(err.message || "Could not extract media details.");
    } finally {
      setFetchLoading(false);
    }
  }

  async function searchQuery(query) {
    showFetchError("");
    setFetchLoading(true);
    try {
      const data = await apiRequest("/api/search", {
        method: "POST",
        body: JSON.stringify({ query, limit: 6 }),
      });
      renderSearchResults(query, data.results || []);
    } catch (err) {
      showFetchError(err.message || "Search failed. Make sure the AteXGrab backend is running.");
    } finally {
      setFetchLoading(false);
    }
  }

  async function handleFetchSubmit(event) {
    event.preventDefault();
    const raw = urlInput.value.trim();
    if (!raw) {
      showFetchError("Please paste a media URL or enter search keywords.");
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
    if (!state.mediaInfo) return;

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
      const task = await apiRequest("/api/download", {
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
          const updated = await apiRequest(`/api/progress/${t.task_id}`);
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
    try {
      const res = await apiRequest("/api/tasks");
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
      // Offline or not started yet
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
        const updated = await apiRequest(`/api/cancel/${id}`, { method: "POST" });
        upsertTask(updated);
      } catch (err) {
        showToast(err.message, "error");
      }
    } else if (action === "remove") {
      try {
        await apiRequest(`/api/tasks/${id}`, { method: "DELETE" });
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
          await apiRequest(`/api/tasks/${t.task_id}`, { method: "DELETE" });
          state.tasks.delete(t.task_id);
        } catch {
          // Ignore individual cleanup error
        }
      })
    );
    renderTasks();
  });

  checkSystemHealth();
  restoreExistingTasks();
})();
