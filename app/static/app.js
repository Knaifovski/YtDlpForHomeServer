(() => {
  "use strict";

  // ---------------------------------------------------------------------
  // Constants and tiny helpers
  // ---------------------------------------------------------------------
  const THEME_KEY = "ytdlp.theme";
  const DEFAULT_THEME = "macos";
  const POLL_INTERVAL_MS = 1000;
  const HISTORY_PAGE = 50;

  const THEMES = [
    {
      id: "macos",
      name: "macOS · Светлая",
      hint: "Светлая, полупрозрачные панели",
      swatches: ["#f7f8fc", "#ffffff", "#0a7cff", "#6e5cf6"],
    },
    {
      id: "macos-dark",
      name: "macOS · Тёмная",
      hint: "Графит и мягкое свечение",
      swatches: ["#0b0b10", "#2e2e38", "#3b9dff", "#bf5af2"],
    },
    {
      id: "mint",
      name: "Мята",
      hint: "Свежая зелёно-бирюзовая",
      swatches: ["#e6f6ef", "#ffffff", "#128f66", "#0e9599"],
    },
    {
      id: "sunset",
      name: "Закат",
      hint: "Тёплый персик и лаванда",
      swatches: ["#fff0e6", "#ffd9c2", "#f05d58", "#7c5cff"],
    },
    {
      id: "pixel",
      name: "Пиксель (ретро)",
      hint: "8-битная игра: пиксели и неон",
      swatches: ["#0f0e24", "#1b1a3a", "#7bf1a8", "#ffe66d"],
    },
  ];

  const STATUS_LABELS = {
    queued: "В очереди",
    downloading: "Скачивается",
    processing: "Обрабатывается",
    done: "Готово",
    error: "Ошибка",
    cancelled: "Отменено",
  };
  const ACTIVE_STATUSES = new Set(["queued", "downloading", "processing"]);
  const CANCELABLE_STATUSES = new Set(["queued", "downloading", "processing"]);
  const RETRYABLE_STATUSES = new Set(["error", "cancelled"]);

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  function esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, (ch) => {
      switch (ch) {
        case "&":
          return "&amp;";
        case "<":
          return "&lt;";
        case ">":
          return "&gt;";
        case '"':
          return "&quot;";
        case "'":
          return "&#39;";
        default:
          return ch;
      }
    });
  }

  function icon(name, extraClass = "") {
    const cls = extraClass ? `icon ${extraClass}` : "icon";
    return `<svg class="${cls}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
  }

  function formatPath(relPath) {
    if (!relPath) return "Хранилище";
    return "Хранилище / " + relPath.split("/").join(" / ");
  }

  function plural(n, one, few, many) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
    return many;
  }

  function formatBytesPerSecond(speed) {
    if (typeof speed !== "number" || !Number.isFinite(speed) || speed <= 0) return null;
    const units = ["Б/с", "КБ/с", "МБ/с", "ГБ/с"];
    let value = speed;
    let index = 0;
    while (value >= 1024 && index < units.length - 1) {
      value /= 1024;
      index += 1;
    }
    return `${value.toLocaleString("ru-RU", { maximumFractionDigits: 1 })} ${units[index]}`;
  }

  function formatEta(eta) {
    if (typeof eta !== "number" || !Number.isFinite(eta) || eta < 0) return null;
    const total = Math.round(eta);
    if (total < 60) return `${total} с`;
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    if (minutes < 60) return `${minutes} мин ${String(seconds).padStart(2, "0")} с`;
    const hours = Math.floor(minutes / 60);
    return `${hours} ч ${String(minutes % 60).padStart(2, "0")} мин`;
  }

  function formatDateTime(iso) {
    if (!iso) return "";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleString("ru-RU", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  class ApiError extends Error {
    constructor(message, status = 0) {
      super(message);
      this.name = "ApiError";
      this.status = status;
    }
  }

  async function api(path, options = {}) {
    const method = options.method || "GET";
    const fetchOptions = {
      method,
      headers: { Accept: "application/json", ...(options.headers || {}) },
    };
    if (options.body !== undefined) {
      fetchOptions.headers["Content-Type"] = "application/json";
      fetchOptions.body = JSON.stringify(options.body);
    }
    let response;
    try {
      response = await fetch(path, fetchOptions);
    } catch {
      throw new ApiError("Не удалось связаться с сервером. Проверьте, что приложение запущено.");
    }
    let data = null;
    const contentType = response.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      try {
        data = await response.json();
      } catch {
        data = null;
      }
    }
    if (!response.ok) {
      let message = `Ошибка сервера (${response.status}).`;
      if (data && typeof data.detail === "string") {
        message = data.detail;
      } else if (data && Array.isArray(data.detail)) {
        const parts = data.detail.map((item) => item && item.msg).filter(Boolean);
        if (parts.length) message = parts.join("; ");
      }
      throw new ApiError(message, response.status);
    }
    return data;
  }

  // ---------------------------------------------------------------------
  // Element references
  // ---------------------------------------------------------------------
  const els = {
    appShell: $("#appShell"),
    themeTrigger: $("#themeTrigger"),
    themeTriggerDot: $("#themeTriggerDot"),
    themeTriggerName: $("#themeTriggerName"),
    themeMenu: $("#themeMenu"),
    urlInput: $("#urlInput"),
    urlError: $("#urlError"),
    modeToggle: $("#modeToggle"),
    resolutionField: $("#resolutionField"),
    resolutionSelect: $("#resolutionSelect"),
    formatHint: $("#formatHint"),
    locationsGrid: $("#locationsGrid"),
    locationsError: $("#locationsError"),
    editToggle: $("#editToggle"),
    newLocationBtn: $("#newLocationBtn"),
    activeWrap: $("#activeWrap"),
    activeList: $("#activeList"),
    historyList: $("#historyList"),
    historyEmpty: $("#historyEmpty"),
    loadMoreBtn: $("#loadMoreBtn"),
    historyCount: $("#historyCount"),
    queueError: $("#queueError"),
    downloadsSummary: $("#downloadsSummary"),
    activityBadge: $("#activityBadge"),
    locationModal: $("#locationModal"),
    locationForm: $("#locationForm"),
    locationModalTitle: $("#locationModalTitle"),
    locationName: $("#locationName"),
    locationPathDisplay: $("#locationPathDisplay"),
    browseBtn: $("#browseBtn"),
    locationError: $("#locationError"),
    deleteLocationBtn: $("#deleteLocationBtn"),
    cancelLocationBtn: $("#cancelLocationBtn"),
    saveLocationBtn: $("#saveLocationBtn"),
    locationCloseBtn: $("#locationCloseBtn"),
    browseModal: $("#browseModal"),
    browseCloseBtn: $("#browseCloseBtn"),
    browseBreadcrumbs: $("#browseBreadcrumbs"),
    browseUpBtn: $("#browseUpBtn"),
    browseStatus: $("#browseStatus"),
    browseList: $("#browseList"),
    browseError: $("#browseError"),
    mkdirForm: $("#mkdirForm"),
    mkdirInput: $("#mkdirInput"),
    mkdirBtn: $("#mkdirBtn"),
    mkdirError: $("#mkdirError"),
    browseHint: $("#browseHint"),
    browseCancelBtn: $("#browseCancelBtn"),
    browseSelectBtn: $("#browseSelectBtn"),
    confirmModal: $("#confirmModal"),
    confirmTitle: $("#confirmTitle"),
    confirmText: $("#confirmText"),
    confirmCancelBtn: $("#confirmCancelBtn"),
    confirmDeleteBtn: $("#confirmDeleteBtn"),
    toast: $("#toast"),
  };

  // ---------------------------------------------------------------------
  // Application state
  // ---------------------------------------------------------------------
  const state = {
    theme: DEFAULT_THEME,
    themeMenuOpen: false,
    mode: "video",
    resolution: "max",
    locations: [],
    locationsLoaded: false,
    locationsError: null,
    editing: false,
    locationModal: { mode: "create", id: null, selectedPath: null, saving: false },
    browse: { path: "", data: null, loading: false, error: null, requestId: 0, parent: null },
    pendingDelete: null,
    deleting: false,
    active: [],
    finished: [],
    finishedTotal: 0,
    historyExtended: false,
    jobsLoaded: false,
    jobsError: null,
    pollTimer: null,
    pollBusy: false,
    loadMoreBusy: false,
    urlSubmitting: false,
    toastTimer: null,
  };

  // ---------------------------------------------------------------------
  // Toast and inline errors
  // ---------------------------------------------------------------------
  function showToast(message, kind = "info") {
    window.clearTimeout(state.toastTimer);
    els.toast.textContent = message;
    els.toast.className = "toast" + (kind === "error" ? " is-error" : kind === "success" ? " is-success" : "");
    els.toast.hidden = false;
    state.toastTimer = window.setTimeout(() => {
      els.toast.hidden = true;
    }, kind === "error" ? 5200 : 3400);
  }

  function setError(element, message) {
    if (!element) return;
    element.textContent = message || "";
    element.hidden = !message;
  }

  // ---------------------------------------------------------------------
  // Theme picker
  // ---------------------------------------------------------------------
  function getStoredTheme() {
    try {
      const saved = window.localStorage.getItem(THEME_KEY);
      if (saved && THEMES.some((theme) => theme.id === saved)) return saved;
    } catch {
      /* localStorage may be blocked */
    }
    return DEFAULT_THEME;
  }

  function buildThemeMenu() {
    els.themeMenu.innerHTML = THEMES.map(
      (theme) => `
        <button type="button" class="theme-option" role="option" aria-selected="false" tabindex="-1" data-theme="${esc(theme.id)}">
          <span class="theme-option-swatches" aria-hidden="true">${theme.swatches
            .map((color) => `<span class="swatch" style="background:${esc(color)}"></span>`)
            .join("")}</span>
          <span class="theme-option-text">
            <span class="theme-option-name">${esc(theme.name)}</span>
            <span class="theme-option-hint">${esc(theme.hint)}</span>
          </span>
          ${icon("check", "theme-option-check")}
        </button>`
    ).join("");
  }

  function applyTheme(themeId, { persist = true } = {}) {
    const theme = THEMES.find((item) => item.id === themeId) || THEMES[0];
    state.theme = theme.id;
    document.documentElement.setAttribute("data-theme", theme.id);
    if (persist) {
      try {
        window.localStorage.setItem(THEME_KEY, theme.id);
      } catch {
        /* ignore */
      }
    }
    els.themeTriggerName.textContent = theme.name;
    const stops = theme.swatches;
    els.themeTriggerDot.style.background = `conic-gradient(from 210deg, ${stops[0]} 0 25%, ${stops[1]} 0 50%, ${stops[2]} 0 75%, ${stops[3]} 0)`;
    $$(".theme-option", els.themeMenu).forEach((option) => {
      option.setAttribute("aria-selected", String(option.dataset.theme === theme.id));
    });
  }

  function themeOptions() {
    return $$(".theme-option", els.themeMenu);
  }

  function openThemeMenu() {
    state.themeMenuOpen = true;
    els.themeMenu.hidden = false;
    els.themeTrigger.setAttribute("aria-expanded", "true");
    const options = themeOptions();
    const selected = options.find((option) => option.getAttribute("aria-selected") === "true") || options[0];
    if (selected) selected.focus();
  }

  function closeThemeMenu({ focusTrigger = false } = {}) {
    if (!state.themeMenuOpen) return;
    state.themeMenuOpen = false;
    els.themeMenu.hidden = true;
    els.themeTrigger.setAttribute("aria-expanded", "false");
    if (focusTrigger) els.themeTrigger.focus();
  }

  function initTheme() {
    buildThemeMenu();
    applyTheme(getStoredTheme(), { persist: false });
  }

  // ---------------------------------------------------------------------
  // Modal stack: focus trap, Escape, backdrop, focus restore
  // ---------------------------------------------------------------------
  const modalStack = [];

  function getFocusable(root) {
    const selector = [
      "a[href]",
      "button:not([disabled])",
      "input:not([disabled])",
      "select:not([disabled])",
      "textarea:not([disabled])",
      '[tabindex]:not([tabindex="-1"])',
    ].join(",");
    return $$(selector, root).filter(
      (element) => !element.closest("[hidden]") && element.getClientRects().length > 0
    );
  }

  function openModal(backdrop, initialFocus = null) {
    if (modalStack.some((entry) => entry.backdrop === backdrop)) return;
    closeThemeMenu();
    const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    backdrop.hidden = false;
    const dialog = $("[data-modal-dialog]", backdrop);
    if (dialog && !dialog.hasAttribute("tabindex")) dialog.setAttribute("tabindex", "-1");
    modalStack.push({ backdrop, prevFocus });
    document.body.classList.add("modal-open");
    if (els.appShell) els.appShell.inert = true;
    const focusable = getFocusable(backdrop);
    const target =
      initialFocus && focusable.includes(initialFocus)
        ? initialFocus
        : focusable[0] || dialog;
    if (target) {
      try {
        target.focus({ preventScroll: true });
      } catch {
        target.focus();
      }
    }
  }

  function closeModal(backdrop) {
    const index = modalStack.findIndex((entry) => entry.backdrop === backdrop);
    if (index === -1) return;
    const [entry] = modalStack.splice(index, 1);
    backdrop.hidden = true;
    if (!modalStack.length) {
      document.body.classList.remove("modal-open");
      if (els.appShell) els.appShell.inert = false;
    }
    if (entry.prevFocus && document.contains(entry.prevFocus)) {
      try {
        entry.prevFocus.focus({ preventScroll: true });
      } catch {
        /* ignore */
      }
    }
  }

  function topModal() {
    return modalStack.length ? modalStack[modalStack.length - 1] : null;
  }

  function tryCloseModal(backdrop) {
    if (backdrop === els.locationModal && state.locationModal.saving) return;
    if (backdrop === els.confirmModal) state.pendingDelete = null;
    if (backdrop === els.browseModal) state.browse.requestId += 1;
    closeModal(backdrop);
  }

  document.addEventListener("keydown", (event) => {
    const top = topModal();
    if (!top) return;
    if (event.key === "Escape") {
      event.preventDefault();
      tryCloseModal(top.backdrop);
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = getFocusable(top.backdrop);
    if (!focusable.length) {
      event.preventDefault();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || !top.backdrop.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || !top.backdrop.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  });

  for (const backdrop of [els.locationModal, els.browseModal, els.confirmModal]) {
    backdrop.addEventListener("mousedown", (event) => {
      if (event.target === backdrop) tryCloseModal(backdrop);
    });
  }

  // ---------------------------------------------------------------------
  // Format and resolution controls
  // ---------------------------------------------------------------------
  function setMode(mode, { focus = false } = {}) {
    if (mode !== "video" && mode !== "audio") return;
    state.mode = mode;
    $$(".segment", els.modeToggle).forEach((button) => {
      const active = button.dataset.mode === mode;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-checked", String(active));
      button.tabIndex = active ? 0 : -1;
      if (active && focus) button.focus();
    });
    els.resolutionField.hidden = mode === "audio";
    els.formatHint.textContent =
      mode === "audio"
        ? "Извлечём звук в MP3 192 кбит/с — разрешение для аудио не используется."
        : "Берём максимально доступное качество; при равном разрешении — H.264/AAC в MP4.";
  }

  function validateUrlClient(raw) {
    const value = raw.trim();
    if (!value) return "Вставьте ссылку.";
    if (/\s/.test(value)) return "Ссылка не должна содержать пробелы.";
    let parsed;
    try {
      parsed = new URL(value);
    } catch {
      return "Некорректная ссылка. Нужна ссылка, начинающаяся с http:// или https://.";
    }
    if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname) {
      return "Ссылка должна начинаться с http:// или https://.";
    }
    return null;
  }

  // ---------------------------------------------------------------------
  // Locations
  // ---------------------------------------------------------------------
  function renderLocations() {
    setError(els.locationsError, state.locationsError);
    els.editToggle.hidden = !state.locations.length;
    els.editToggle.setAttribute("aria-pressed", String(state.editing));
    els.editToggle.classList.toggle("is-active", state.editing);
    els.editToggle.innerHTML = `${icon("pencil")}<span>${state.editing ? "Готово" : "Редактировать"}</span>`;
    els.locationsGrid.classList.toggle("is-editing", state.editing);

    if (!state.locationsLoaded) {
      els.locationsGrid.innerHTML = `<p class="loading-note">Загружаем локации…</p>`;
      return;
    }
    if (!state.locations.length) {
      els.locationsGrid.innerHTML = state.locationsError
        ? ""
        : `<div class="empty-state"><strong>Пока нет локаций</strong>Создайте первую кнопку: выберите название и папку на сервере через «Обзор».</div>`;
      return;
    }
    els.locationsGrid.innerHTML = state.locations
      .map((loc) => {
        const name = esc(loc.name);
        const path = esc(formatPath(loc.rel_path));
        const actionLabel = state.editing ? "Редактировать локацию" : "Скачать в локацию";
        const editButton = state.editing
          ? `<button type="button" class="location-edit-btn" data-edit-location="${loc.id}" aria-label="Редактировать локацию ${name}" title="Редактировать">${icon("pencil")}</button>`
          : "";
        return `
          <div class="location-item">
            <button type="button" class="location-btn" data-location-id="${loc.id}" aria-label="${actionLabel} ${name}">
              <span class="loc-icon" aria-hidden="true">${icon("folder")}</span>
              <span class="loc-text">
                <span class="loc-name">${name}</span>
                <span class="loc-path">${path}</span>
              </span>
            </button>
            ${editButton}
          </div>`;
      })
      .join("");
  }

  async function loadLocations() {
    if (!state.locationsLoaded) renderLocations();
    try {
      const data = await api("/api/locations");
      state.locations = Array.isArray(data) ? data : [];
      state.locationsLoaded = true;
      state.locationsError = null;
      if (!state.locations.length) state.editing = false;
    } catch (error) {
      state.locationsError = error.message || "Не удалось загрузить локации.";
      state.locationsLoaded = true;
      if (!state.locations.length) state.editing = false;
    } finally {
      renderLocations();
    }
  }

  function findLocation(id) {
    return state.locations.find((loc) => loc.id === Number(id)) || null;
  }

  async function handleDownloadClick(location, button) {
    if (state.urlSubmitting) return;
    const validation = validateUrlClient(els.urlInput.value);
    if (validation) {
      setError(els.urlError, validation);
      els.urlInput.focus();
      return;
    }
    setError(els.urlError, null);
    const url = els.urlInput.value.trim();
    const mode = state.mode;
    const maxHeight =
      mode === "video" && state.resolution !== "max" ? Number(state.resolution) : null;
    state.urlSubmitting = true;
    button.disabled = true;
    try {
      await api("/api/downloads", {
        method: "POST",
        body: { url, mode, location_id: location.id, max_height: maxHeight },
      });
      els.urlInput.value = "";
      els.urlInput.focus();
      showToast(`Добавлено в очередь: «${location.name}»`, "success");
      await refreshJobs();
    } catch (error) {
      if (error instanceof ApiError && error.status === 422) {
        setError(els.urlError, error.message);
        els.urlInput.focus();
      } else {
        showToast(error.message || "Не удалось поставить загрузку в очередь.", "error");
      }
    } finally {
      state.urlSubmitting = false;
      button.disabled = false;
    }
  }

  // ---------------------------------------------------------------------
  // Location modal
  // ---------------------------------------------------------------------
  function updateLocationPathDisplay() {
    const selected = state.locationModal.selectedPath;
    if (selected === null) {
      els.locationPathDisplay.textContent = "Папка не выбрана";
      els.locationPathDisplay.classList.add("is-empty");
      els.locationPathDisplay.classList.remove("is-selected");
    } else {
      els.locationPathDisplay.textContent = formatPath(selected);
      els.locationPathDisplay.classList.remove("is-empty");
      els.locationPathDisplay.classList.add("is-selected");
    }
  }

  function setLocationBusy(busy) {
    els.saveLocationBtn.disabled = busy;
    els.cancelLocationBtn.disabled = busy;
    els.deleteLocationBtn.disabled = busy;
    els.browseBtn.disabled = busy;
    els.locationCloseBtn.disabled = busy;
    els.locationName.disabled = busy;
    els.saveLocationBtn.textContent = busy ? "Сохраняем…" : "Сохранить";
  }

  function openLocationModal(mode, location = null) {
    state.locationModal = {
      mode,
      id: location ? location.id : null,
      selectedPath: location ? location.rel_path : null,
      saving: false,
    };
    els.locationModalTitle.textContent = mode === "edit" ? "Редактировать локацию" : "Новая локация";
    els.locationName.value = location ? location.name : "";
    els.deleteLocationBtn.hidden = mode !== "edit";
    setError(els.locationError, null);
    setLocationBusy(false);
    updateLocationPathDisplay();
    openModal(els.locationModal, els.locationName);
    if (mode === "edit") els.locationName.select();
  }

  function focusLocationButton(locationId) {
    if (locationId === null || locationId === undefined) {
      els.newLocationBtn.focus();
      return;
    }
    const button = $(`[data-location-id="${locationId}"]`, els.locationsGrid);
    if (button) button.focus();
    else els.newLocationBtn.focus();
  }

  async function saveLocation() {
    if (state.locationModal.saving) return;
    setError(els.locationError, null);
    const name = els.locationName.value.trim();
    if (!name) {
      setError(els.locationError, "Введите название кнопки.");
      els.locationName.focus();
      return;
    }
    if (name.length > 60) {
      setError(els.locationError, "Название не должно превышать 60 символов.");
      els.locationName.focus();
      return;
    }
    if (state.locationModal.selectedPath === null) {
      setError(els.locationError, "Выберите папку назначения через «Обзор».");
      els.browseBtn.focus();
      return;
    }
    const isEdit = state.locationModal.mode === "edit";
    const locationId = state.locationModal.id;
    state.locationModal.saving = true;
    setLocationBusy(true);
    try {
      const payload = { name, rel_path: state.locationModal.selectedPath };
      let saved;
      if (isEdit) {
        saved = await api(`/api/locations/${locationId}`, { method: "PUT", body: payload });
        showToast("Локация обновлена.", "success");
      } else {
        saved = await api("/api/locations", { method: "POST", body: payload });
        showToast(`Локация «${name}» создана.`, "success");
      }
      state.locationModal.saving = false;
      setLocationBusy(false);
      closeModal(els.locationModal);
      await loadLocations();
      focusLocationButton(saved ? saved.id : locationId);
    } catch (error) {
      state.locationModal.saving = false;
      setLocationBusy(false);
      setError(els.locationError, error.message || "Не удалось сохранить локацию.");
    }
  }

  function openDeleteConfirm() {
    const location = findLocation(state.locationModal.id);
    if (!location) {
      setError(els.locationError, "Локация не найдена — возможно, она уже удалена.");
      return;
    }
    state.pendingDelete = location;
    els.confirmText.textContent = `Локация «${location.name}» будет удалена.`;
    els.confirmDeleteBtn.disabled = false;
    els.confirmDeleteBtn.textContent = "Удалить";
    openModal(els.confirmModal, els.confirmCancelBtn);
  }

  async function confirmDelete() {
    const location = state.pendingDelete;
    if (!location || state.deleting) return;
    state.deleting = true;
    els.confirmDeleteBtn.disabled = true;
    els.confirmDeleteBtn.textContent = "Удаляем…";
    try {
      await api(`/api/locations/${location.id}`, { method: "DELETE" });
      state.deleting = false;
      state.pendingDelete = null;
      closeModal(els.confirmModal);
      closeModal(els.locationModal);
      showToast(`Локация «${location.name}» удалена.`, "success");
      await loadLocations();
    } catch (error) {
      state.deleting = false;
      els.confirmDeleteBtn.disabled = false;
      els.confirmDeleteBtn.textContent = "Удалить";
      state.pendingDelete = null;
      closeModal(els.confirmModal);
      setError(els.locationError, error.message || "Не удалось удалить локацию.");
    }
  }

  // ---------------------------------------------------------------------
  // Folder browser
  // ---------------------------------------------------------------------
  function openBrowser(startPath) {
    state.browse = {
      path: startPath || "",
      data: null,
      loading: true,
      error: null,
      requestId: 0,
      parent: null,
    };
    els.mkdirInput.value = "";
    setError(els.browseError, null);
    setError(els.mkdirError, null);
    openModal(els.browseModal, els.browseCloseBtn);
    renderBrowser();
    loadBrowse(state.browse.path, { focusAfter: true });
  }

  async function loadBrowse(path, { focusAfter = false } = {}) {
    const requestId = ++state.browse.requestId;
    state.browse.loading = true;
    state.browse.error = null;
    setError(els.browseError, null);
    setError(els.mkdirError, null);
    renderBrowser();
    try {
      const data = await api(`/api/fs?path=${encodeURIComponent(path)}`);
      if (requestId !== state.browse.requestId) return;
      state.browse.data = data;
      state.browse.path = data.path;
      state.browse.parent = data.parent;
      state.browse.loading = false;
      state.browse.error = null;
    } catch (error) {
      if (requestId !== state.browse.requestId) return;
      state.browse.loading = false;
      state.browse.error = error.message || "Не удалось открыть папку.";
      state.browse.data = null;
      state.browse.parent = null;
    }
    renderBrowser();
    if (focusAfter) focusBrowseAfterLoad();
  }

  function focusBrowseAfterLoad() {
    if (state.browse.loading) return;
    const firstEntry = $(".browse-entry", els.browseList);
    if (firstEntry) {
      firstEntry.focus();
    } else if (!els.browseSelectBtn.disabled) {
      els.browseSelectBtn.focus();
    } else if (!els.browseUpBtn.disabled) {
      els.browseUpBtn.focus();
    }
  }

  function renderBrowser() {
    const data = state.browse.data;
    const loading = state.browse.loading;
    const error = state.browse.error;

    if (loading) {
      els.browseList.innerHTML = `<div class="browse-loading"><span class="spinner" aria-hidden="true"></span><span>Загружаем папку…</span></div>`;
    } else if (error || !data) {
      els.browseList.innerHTML = `<div class="browse-empty">Не удалось открыть папку.<br><button type="button" class="btn btn-small" data-browse-root style="margin-top:10px">Перейти в корень</button></div>`;
    } else if (!data.dirs.length) {
      els.browseList.innerHTML = `<div class="browse-empty">Подпапок нет. Можно выбрать эту папку.</div>`;
    } else {
      els.browseList.innerHTML = data.dirs
        .map(
          (dir) => `
            <button type="button" class="browse-entry" data-browse-path="${esc(dir.path)}">
              ${icon("folder")}<span class="browse-entry-name">${esc(dir.name)}</span>
            </button>`
        )
        .join("");
    }

    if (data) {
      els.browseBreadcrumbs.innerHTML = data.breadcrumbs
        .map((crumb, index) => {
          const isLast = index === data.breadcrumbs.length - 1;
          const separator = index > 0 ? `<span class="crumb-sep" aria-hidden="true">/</span>` : "";
          if (isLast) {
            return `${separator}<span class="crumb is-current" aria-current="page">${esc(crumb.name)}</span>`;
          }
          return `${separator}<button type="button" class="crumb" data-browse-path="${esc(crumb.path)}">${esc(crumb.name)}</button>`;
        })
        .join("");
    } else {
      els.browseBreadcrumbs.innerHTML = `<span class="crumb is-current">Хранилище</span>`;
    }

    els.browseUpBtn.disabled = loading || !data || data.parent === null || data.parent === undefined;

    if (loading) {
      els.browseStatus.textContent = "Загрузка…";
      els.browseStatus.className = "browse-status";
    } else if (error || !data) {
      els.browseStatus.textContent = "";
      els.browseStatus.className = "browse-status";
    } else if (data.writable) {
      els.browseStatus.textContent = "Сюда можно сохранять файлы";
      els.browseStatus.className = "browse-status is-ok";
    } else {
      els.browseStatus.textContent = "Запись в эту папку недоступна";
      els.browseStatus.className = "browse-status is-bad";
    }

    setError(els.browseError, error);
    els.browseSelectBtn.disabled = loading || !data || !data.writable;
    els.browseSelectBtn.title = data && !data.writable ? "В эту папку нельзя записывать файлы" : "";
    const mkdirDisabled = loading || !data || !data.writable;
    els.mkdirInput.disabled = mkdirDisabled;
    els.mkdirBtn.disabled = mkdirDisabled;
    els.browseHint.textContent =
      data && !data.writable && !loading
        ? "В этой папке нельзя создавать файлы — выберите другую или поднимитесь выше."
        : "Можно выбрать текущую папку или создать в ней подпапку.";
  }

  async function submitMkdir(event) {
    event.preventDefault();
    setError(els.mkdirError, null);
    const name = els.mkdirInput.value.trim();
    if (!name) {
      setError(els.mkdirError, "Введите имя новой папки.");
      els.mkdirInput.focus();
      return;
    }
    const data = state.browse.data;
    if (!data || !data.writable || state.browse.loading) {
      setError(els.mkdirError, "В текущую папку нельзя добавлять подпапки.");
      return;
    }
    els.mkdirBtn.disabled = true;
    els.mkdirInput.disabled = true;
    try {
      const created = await api("/api/fs/mkdir", {
        method: "POST",
        body: { path: state.browse.path, name },
      });
      state.browse.requestId += 1;
      state.browse.data = created;
      state.browse.path = created.path;
      state.browse.parent = created.parent;
      state.browse.loading = false;
      state.browse.error = null;
      els.mkdirInput.value = "";
      renderBrowser();
      focusBrowseAfterLoad();
    } catch (error) {
      setError(els.mkdirError, error.message || "Не удалось создать папку.");
      els.mkdirBtn.disabled = !(state.browse.data && state.browse.data.writable);
      els.mkdirInput.disabled = !(state.browse.data && state.browse.data.writable);
      els.mkdirInput.focus();
    }
  }

  function selectCurrentFolder() {
    const data = state.browse.data;
    if (!data || !data.writable) return;
    state.locationModal.selectedPath = data.path;
    updateLocationPathDisplay();
    setError(els.locationError, null);
    closeModal(els.browseModal);
  }

  // ---------------------------------------------------------------------
  // Jobs
  // ---------------------------------------------------------------------
  function resolutionLabel(job) {
    if (job.mode === "audio") return "Аудио · MP3";
    return job.max_height ? `Видео · до ${job.max_height}p` : "Видео · максимальное";
  }

  function buildProgressHtml(job) {
    if (job.status === "downloading") {
      const hasPercent = typeof job.progress === "number" && Number.isFinite(job.progress);
      const percent = hasPercent ? Math.max(0, Math.min(100, job.progress)) : null;
      const speed = formatBytesPerSecond(job.speed);
      const eta = formatEta(job.eta);
      const details = [speed ? `${speed}` : null, eta ? `осталось ${eta}` : null]
        .filter(Boolean)
        .join(" · ");
      const aria = percent !== null
        ? `role="progressbar" aria-label="Прогресс загрузки" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(percent)}"`
        : `role="progressbar" aria-label="Прогресс загрузки" aria-valuetext="Размер неизвестен"`;
      return `
        <div class="job-progress" ${aria}>
          <div class="progress-track">
            <div class="progress-fill${percent === null ? " is-indeterminate" : ""}"${percent !== null ? ` style="width:${percent.toFixed(1)}%"` : ""}></div>
          </div>
          <div class="progress-meta">
            <span>${percent !== null ? `${Math.round(percent)}%` : "Скачивается…"}</span>
            <span>${esc(details)}</span>
          </div>
        </div>`;
    }
    if (job.status === "processing") {
      return `
        <div class="job-progress" role="progressbar" aria-label="Обработка загрузки" aria-valuetext="Обработка">
          <div class="progress-track"><div class="progress-fill is-indeterminate"></div></div>
          <div class="progress-meta"><span>Обработка…</span><span>склейка или конвертация</span></div>
        </div>`;
    }
    return "";
  }

  function jobCard(job, { inHistory = false } = {}) {
    const status = job.status;
    const title = job.title || job.url;
    const feedIcon = job.mode === "audio" ? "audio" : "video";
    const active = ACTIVE_STATUSES.has(status);
    const destinationPath = job.rel_path ? ` · ${formatPath(job.rel_path)}` : "";
    const actionButtons = [];
    if (!inHistory && CANCELABLE_STATUSES.has(status)) {
      actionButtons.push(
        `<button type="button" class="btn btn-ghost btn-small" data-job-action="cancel" data-job-id="${job.id}">${icon("close")}<span>Отменить</span></button>`
      );
    }
    if (inHistory && RETRYABLE_STATUSES.has(status)) {
      actionButtons.push(
        `<button type="button" class="btn btn-ghost btn-small" data-job-action="retry" data-job-id="${job.id}">${icon("retry")}<span>Повторить</span></button>`
      );
    }

    let resultHtml = "";
    if (status === "done") {
      if (job.output_file) {
        resultHtml += `<p class="job-result"><span class="job-result-label">Файл:</span><span class="job-result-path">${esc(job.output_file)}</span></p>`;
      }
      if (job.already_existed) {
        resultHtml += `<p class="job-note">Файл уже существовал, не перезаписан.</p>`;
      }
    }

    const errorHtml =
      status === "error"
        ? `<p class="job-error">${esc(job.error || "Загрузка завершилась с ошибкой.")}</p>`
        : "";

    const finishedChip =
      inHistory && job.finished_at
        ? `<span class="chip">${esc(formatDateTime(job.finished_at))}</span>`
        : "";

    return `
      <article class="job job--${esc(status)}" data-job-id="${job.id}">
        <div class="job-main">
          <span class="job-icon" aria-hidden="true">${icon(feedIcon)}</span>
          <div class="job-body">
            <div class="job-top">
              <h3 class="job-title" title="${esc(title)}">${esc(title)}</h3>
              <span class="badge badge--${esc(status)}">${esc(STATUS_LABELS[status] || status)}</span>
            </div>
            ${job.title ? `<p class="job-url" title="${esc(job.url)}">${esc(job.url)}</p>` : ""}
            <div class="job-meta">
              <span class="chip">${esc(resolutionLabel(job))}</span>
              <span class="chip">${icon("folder")}${esc(job.location_name)}${esc(destinationPath)}</span>
              ${finishedChip}
            </div>
            ${buildProgressHtml(job)}
            ${resultHtml}
            ${errorHtml}
          </div>
          ${actionButtons.length ? `<div class="job-actions">${actionButtons.join("")}</div>` : ""}
        </div>
      </article>`;
  }

  function dedupeSortFinished(jobs) {
    const byId = new Map();
    for (const job of jobs) byId.set(job.id, job);
    return Array.from(byId.values()).sort((a, b) => {
      const left = a.finished_at || "";
      const right = b.finished_at || "";
      if (left !== right) return right.localeCompare(left);
      return b.id - a.id;
    });
  }

  function renderJobs() {
    setError(els.queueError, state.jobsError);
    els.activeWrap.hidden = state.active.length === 0;
    els.activityBadge.hidden = state.active.length === 0;
    els.loadMoreBtn.hidden = true;
    els.historyEmpty.hidden = true;
    els.historyCount.textContent = "";

    if (!state.jobsLoaded) {
      els.activeList.innerHTML = "";
      els.historyList.innerHTML = `<p class="loading-note">Загружаем историю…</p>`;
      els.downloadsSummary.textContent = "Очередь и история";
      return;
    }

    els.activeList.innerHTML = state.active.map((job) => jobCard(job, { inHistory: false })).join("");
    els.historyList.innerHTML = state.finished.map((job) => jobCard(job, { inHistory: true })).join("");
    els.downloadsSummary.textContent = state.active.length
      ? `Активных задач: ${state.active.length}`
      : "Очередь и история";

    if (state.finishedTotal > 0) {
      els.historyCount.textContent = `${state.finishedTotal} ${plural(
        state.finishedTotal,
        "запись",
        "записи",
        "записей"
      )}`;
    }
    const showEmpty = state.finished.length === 0 && !state.jobsError;
    els.historyEmpty.hidden = !showEmpty;
    const hasMore = state.finished.length < state.finishedTotal;
    els.loadMoreBtn.hidden = !hasMore;
    els.loadMoreBtn.disabled = state.loadMoreBusy;
    els.loadMoreBtn.textContent = state.loadMoreBusy ? "Загружаем…" : "Показать ещё";
  }

  function updatePolling() {
    const shouldPoll = state.jobsLoaded && state.active.length > 0;
    if (shouldPoll && !state.pollTimer) {
      state.pollTimer = window.setInterval(() => {
        if (document.hidden) return;
        refreshJobs({ fromPoll: true });
      }, POLL_INTERVAL_MS);
    } else if (!shouldPoll && state.pollTimer) {
      window.clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  async function refreshJobs({ resetHistory = false, fromPoll = false } = {}) {
    if (fromPoll && state.pollBusy) return;
    state.pollBusy = true;
    try {
      const data = await api(`/api/downloads?limit=${HISTORY_PAGE}&offset=0`);
      state.jobsError = null;
      state.jobsLoaded = true;
      state.active = Array.isArray(data.active) ? data.active : [];
      state.finishedTotal = Number(data.finished_total) || 0;
      const firstPage = Array.isArray(data.finished) ? data.finished : [];
      if (resetHistory || !state.historyExtended) {
        state.finished = firstPage;
        if (resetHistory) state.historyExtended = false;
      } else {
        state.finished = dedupeSortFinished([...firstPage, ...state.finished]);
      }
    } catch (error) {
      state.jobsError = error.message || "Не удалось получить список загрузок.";
      state.jobsLoaded = true;
      if (!state.active.length && !state.finished.length) {
        state.finishedTotal = 0;
      }
    } finally {
      state.pollBusy = false;
      updatePolling();
      renderJobs();
    }
  }

  async function loadMoreHistory() {
    if (state.loadMoreBusy) return;
    state.loadMoreBusy = true;
    renderJobs();
    try {
      const data = await api(
        `/api/downloads?limit=${HISTORY_PAGE}&offset=${state.finished.length}`
      );
      state.historyExtended = true;
      state.jobsError = null;
      state.finishedTotal = Number(data.finished_total) || state.finishedTotal;
      state.finished = dedupeSortFinished([
        ...state.finished,
        ...(Array.isArray(data.finished) ? data.finished : []),
      ]);
    } catch (error) {
      state.jobsError = error.message || "Не удалось загрузить историю.";
    } finally {
      state.loadMoreBusy = false;
      renderJobs();
    }
  }

  async function handleJobAction(button) {
    const action = button.dataset.jobAction;
    const jobId = Number(button.dataset.jobId);
    if (!action || !jobId) return;
    button.disabled = true;
    try {
      if (action === "cancel") {
        await api(`/api/downloads/${jobId}/cancel`, { method: "POST" });
        showToast("Задача отменяется…", "info");
      } else if (action === "retry") {
        await api(`/api/downloads/${jobId}/retry`, { method: "POST" });
        showToast("Задача снова в очереди.", "success");
      }
      await refreshJobs();
    } catch (error) {
      showToast(error.message || "Не удалось выполнить действие.", "error");
      button.disabled = false;
      await refreshJobs();
    }
  }

  // ---------------------------------------------------------------------
  // Event bindings
  // ---------------------------------------------------------------------
  function bindEvents() {
    // Theme picker
    els.themeTrigger.addEventListener("click", (event) => {
      event.stopPropagation();
      if (state.themeMenuOpen) closeThemeMenu({ focusTrigger: true });
      else openThemeMenu();
    });
    els.themeMenu.addEventListener("click", (event) => {
      const option = event.target.closest(".theme-option");
      if (!option) return;
      applyTheme(option.dataset.theme, { persist: true });
      closeThemeMenu({ focusTrigger: true });
    });
    els.themeMenu.addEventListener("keydown", (event) => {
      const options = themeOptions();
      const index = options.indexOf(document.activeElement);
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        event.stopPropagation();
        const delta = event.key === "ArrowDown" ? 1 : -1;
        const next = (index + delta + options.length) % options.length;
        options[next].focus();
      } else if (event.key === "Home" || event.key === "End") {
        event.preventDefault();
        event.stopPropagation();
        options[event.key === "Home" ? 0 : options.length - 1].focus();
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeThemeMenu({ focusTrigger: true });
      } else if (event.key === "Tab") {
        closeThemeMenu();
      }
    });
    document.addEventListener("click", (event) => {
      if (state.themeMenuOpen && !event.target.closest(".theme-picker")) {
        closeThemeMenu();
      }
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && state.themeMenuOpen && !topModal()) {
        closeThemeMenu({ focusTrigger: true });
      }
    });

    // URL input
    els.urlInput.addEventListener("input", () => {
      if (!els.urlError.hidden) setError(els.urlError, null);
    });

    // Format and resolution
    els.modeToggle.addEventListener("click", (event) => {
      const button = event.target.closest(".segment");
      if (button) setMode(button.dataset.mode);
    });
    els.modeToggle.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
      event.preventDefault();
      const next = state.mode === "video" ? "audio" : "video";
      setMode(next, { focus: true });
    });
    els.resolutionSelect.addEventListener("change", () => {
      state.resolution = els.resolutionSelect.value;
    });

    // Locations
    els.locationsGrid.addEventListener("click", (event) => {
      const editButton = event.target.closest("[data-edit-location]");
      if (editButton) {
        const location = findLocation(editButton.dataset.editLocation);
        if (location) openLocationModal("edit", location);
        return;
      }
      const locationButton = event.target.closest("[data-location-id]");
      if (!locationButton) return;
      const location = findLocation(locationButton.dataset.locationId);
      if (!location) return;
      if (state.editing) openLocationModal("edit", location);
      else handleDownloadClick(location, locationButton);
    });
    els.editToggle.addEventListener("click", () => {
      state.editing = !state.editing;
      renderLocations();
      const target = state.editing && state.locations.length
        ? $(`[data-location-id="${state.locations[0].id}"]`, els.locationsGrid)
        : els.editToggle;
      if (target) target.focus();
    });
    els.newLocationBtn.addEventListener("click", () => openLocationModal("create", null));

    // Location modal
    els.locationForm.addEventListener("submit", (event) => {
      event.preventDefault();
      saveLocation();
    });
    els.locationCloseBtn.addEventListener("click", () => tryCloseModal(els.locationModal));
    els.cancelLocationBtn.addEventListener("click", () => tryCloseModal(els.locationModal));
    els.browseBtn.addEventListener("click", () => openBrowser(state.locationModal.selectedPath ?? ""));
    els.deleteLocationBtn.addEventListener("click", openDeleteConfirm);
    els.locationName.addEventListener("input", () => {
      if (!els.locationError.hidden) setError(els.locationError, null);
    });

    // Folder browser
    els.browseCloseBtn.addEventListener("click", () => tryCloseModal(els.browseModal));
    els.browseCancelBtn.addEventListener("click", () => tryCloseModal(els.browseModal));
    els.browseUpBtn.addEventListener("click", () => {
      const parent = state.browse.parent;
      if (parent === null || parent === undefined || state.browse.loading) return;
      loadBrowse(parent, { focusAfter: true });
    });
    els.browseBreadcrumbs.addEventListener("click", (event) => {
      const crumb = event.target.closest("[data-browse-path]");
      if (crumb) loadBrowse(crumb.dataset.browsePath, { focusAfter: true });
    });
    els.browseList.addEventListener("click", (event) => {
      const entry = event.target.closest("[data-browse-path]");
      if (entry) {
        loadBrowse(entry.dataset.browsePath, { focusAfter: true });
        return;
      }
      if (event.target.closest("[data-browse-root]")) {
        loadBrowse("", { focusAfter: true });
      }
    });
    els.mkdirForm.addEventListener("submit", submitMkdir);
    els.mkdirInput.addEventListener("input", () => {
      if (!els.mkdirError.hidden) setError(els.mkdirError, null);
    });
    els.browseSelectBtn.addEventListener("click", selectCurrentFolder);

    // Confirm modal
    els.confirmCancelBtn.addEventListener("click", () => {
      state.pendingDelete = null;
      closeModal(els.confirmModal);
    });
    els.confirmDeleteBtn.addEventListener("click", confirmDelete);

    // Jobs
    els.activeList.addEventListener("click", (event) => {
      const button = event.target.closest("[data-job-action]");
      if (button) handleJobAction(button);
    });
    els.historyList.addEventListener("click", (event) => {
      const button = event.target.closest("[data-job-action]");
      if (button) handleJobAction(button);
    });
    els.loadMoreBtn.addEventListener("click", loadMoreHistory);
  }

  // ---------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------
  function init() {
    initTheme();
    bindEvents();
    setMode("video");
    state.resolution = els.resolutionSelect.value || "max";
    renderLocations();
    renderJobs();
    loadLocations();
    refreshJobs({ resetHistory: true });
  }

  init();
})();
