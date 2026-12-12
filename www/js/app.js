import * as pdfjsLib from "./vendor/pdf.min.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc = "./js/vendor/pdf.worker.min.mjs";

// --- STATE ---
const state = {
  theme: localStorage.getItem("nl_theme") || "black",
  accent: localStorage.getItem("nl_accent") || "#38bdf8",
  highlight: localStorage.getItem("nl_highlight") || "#facc15",
  docKey: null,
  docType: null, // 'pdf' | 'docx' | 'doc' | 'xls'
  pdfDoc: null,
  workbook: null,
  currentPage: 1,
  totalPages: 1,
  swapPage: null,
  zoom: 1.0,
  zoomLocked: false,
  invertPdf: true,
  scrollMode: false, // false = single page, true = continuous scroll
  barVisible: true,
  modalMode: "goto" // 'goto' | 'setSwap'
};

// --- DOM ELEMENTS ---
const el = (id) => document.getElementById(id);

// --- INITIALIZATION ---
function init() {
  applyAppearance();
  renderRecentList();
  bindEvents();

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  // Hide emblem splash screen smoothly
  setTimeout(() => {
    const splash = el("splashScreen");
    splash.classList.add("opacity-0", "pointer-events-none");
    setTimeout(() => splash.remove(), 350);
  }, 600);
}

// --- THEME, ACCENT & HIGHLIGHT ---
function applyAppearance() {
  document.documentElement.setAttribute("data-theme", state.theme);
  document.documentElement.style.setProperty("--accent", state.accent);
  document.documentElement.style.setProperty("--highlight", state.highlight);

  el("accentPicker").value = state.accent;
  el("highlightPicker").value = state.highlight;

  document.querySelectorAll(".theme-btn").forEach((btn) => {
    const active = btn.dataset.themeChoice === state.theme;
    btn.style.borderColor = active ? state.accent : "";
    btn.style.boxShadow = active ? `0 0 0 1px ${state.accent}` : "";
  });

  // Auto-apply PDF inversion in black/dark themes if enabled
  const pdfWrapper = el("pdfCanvasWrapper");
  if (state.invertPdf && (state.theme === "black" || state.theme === "dark")) {
    pdfWrapper.classList.add("pdf-inverted");
  } else {
    pdfWrapper.classList.remove("pdf-inverted");
  }
  updateToggleButtonStates();
}

function updateToggleButtonStates() {
  el("zoomLockBtn").style.color = state.zoomLocked ? state.accent : "";
  el("zoomLockBtn").style.borderColor = state.zoomLocked ? state.accent : "";

  const invertActive = state.invertPdf && (state.theme === "black" || state.theme === "dark");
  el("invertPdfBtn").style.color = invertActive ? state.accent : "";
  el("invertPdfBtn").style.borderColor = invertActive ? state.accent : "";

  el("scrollModeBtn").style.color = state.scrollMode ? state.accent : "";
  el("scrollModeBtn").style.borderColor = state.scrollMode ? state.accent : "";
}

// --- DOCUMENT PERSISTENCE ---
function getDocMetaMap() {
  try {
    return JSON.parse(localStorage.getItem("nl_docs_meta") || "{}");
  } catch {
    return {};
  }
}

function saveDocMeta() {
  if (!state.docKey) return;
  const map = getDocMetaMap();
  map[state.docKey] = {
    name: el("viewerTitle").textContent,
    type: state.docType,
    currentPage: state.currentPage,
    totalPages: state.totalPages,
    swapPage: state.swapPage,
    zoom: state.zoom,
    updatedAt: Date.now()
  };
  localStorage.setItem("nl_docs_meta", JSON.stringify(map));
  renderRecentList();
}

function renderRecentList() {
  const list = el("recentList");
  const map = getDocMetaMap();
  const entries = Object.entries(map).sort((a, b) => b[1].updatedAt - a[1].updatedAt);

  if (entries.length === 0) {
    list.innerHTML = `<div class="text-xs text-muted bg-surface border border-border rounded-xl p-4 text-center">No recent documents yet. Tap above to open a file.</div>`;
    return;
  }

  list.innerHTML = entries
    .map(
      ([key, item]) => `
      <div class="flex items-center justify-between bg-surface border border-border rounded-xl p-3">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-9 h-9 rounded-lg bg-surface2 text-accent flex items-center justify-center shrink-0 border border-border">
            <svg class="w-4 h-4"><use href="#icon-file"/></svg>
          </div>
          <div class="min-w-0">
            <div class="text-sm font-medium text-text truncate">${escapeHtml(item.name)}</div>
            <div class="text-[11px] text-muted font-mono">
              Page ${item.currentPage}/${item.totalPages} ${item.swapPage ? `&bull; Swap: p.${item.swapPage}` : ""}
            </div>
          </div>
        </div>
        <button data-del-doc="${escapeHtml(key)}" class="p-1.5 text-muted hover:text-red-400" title="Remove record">
          <svg class="w-4 h-4"><use href="#icon-trash"/></svg>
        </button>
      </div>`
    )
    .join("");

  list.querySelectorAll("[data-del-doc]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const m = getDocMetaMap();
      delete m[btn.dataset.delDoc];
      localStorage.setItem("nl_docs_meta", JSON.stringify(m));
      renderRecentList();
    });
  });
}

// --- FILE LOADING ---
async function handleFileSelect(file) {
  if (!file) return;
  const ext = file.name.split(".").pop().toLowerCase();
  state.docKey = `${file.name}_${file.size}`;
  el("viewerTitle").textContent = file.name;

  const saved = getDocMetaMap()[state.docKey];
  state.currentPage = saved?.currentPage || 1;
  state.swapPage = saved?.swapPage || null;
  state.zoom = saved?.zoom || 1.0;

  // Reset wrappers
  el("pdfCanvasWrapper").innerHTML = "";
  el("richDocWrapper").innerHTML = "";
  el("pdfCanvasWrapper").classList.add("hidden");
  el("richDocWrapper").classList.add("hidden");
  el("sheetTabsBar").classList.add("hidden");

  const buffer = await file.arrayBuffer();

  if (ext === "pdf") {
    state.docType = "pdf";
    el("pdfCanvasWrapper").classList.remove("hidden");
    el("pageNavGroup").classList.remove("hidden");
    await loadPdf(buffer);
  } else if (ext === "docx") {
    state.docType = "docx";
    el("richDocWrapper").classList.remove("hidden");
    el("pageNavGroup").classList.add("hidden");
    await loadDocx(buffer);
  } else if (ext === "doc") {
    state.docType = "doc";
    el("richDocWrapper").classList.remove("hidden");
    el("pageNavGroup").classList.add("hidden");
    loadLegacyDoc(buffer);
  } else if (["xls", "xlsx", "csv"].includes(ext)) {
    state.docType = "xls";
    el("richDocWrapper").classList.remove("hidden");
    el("pageNavGroup").classList.add("hidden");
    loadSpreadsheet(buffer);
  } else {
    alert("Unsupported file format.");
    return;
  }

  openViewer();
}

// --- PDF RENDERER ---
async function loadPdf(arrayBuffer) {
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  state.pdfDoc = await loadingTask.promise;
  state.totalPages = state.pdfDoc.numPages;
  if (state.currentPage > state.totalPages) state.currentPage = 1;

  updatePageControls();
  applyZoom();
  await renderPdfView();
}

async function renderPdfView() {
  if (!state.pdfDoc) return;
  const wrapper = el("pdfCanvasWrapper");
  wrapper.innerHTML = "";

  if (state.scrollMode) {
    // Render all pages sequentially for continuous scroll
    for (let p = 1; p <= state.totalPages; p++) {
      await appendPdfPageCanvas(wrapper, p);
    }
    const targetCanvas = wrapper.querySelector(`[data-page="${state.currentPage}"]`);
    if (targetCanvas) targetCanvas.scrollIntoView({ behavior: "instant" });
  } else {
    // Single-page focused view (fast & crisp)
    await appendPdfPageCanvas(wrapper, state.currentPage);
    el("viewerStage").scrollTop = 0;
  }
  saveDocMeta();
}

async function appendPdfPageCanvas(container, pageNum) {
  const page = await state.pdfDoc.getPage(pageNum);
  const stageWidth = Math.min(window.innerWidth - 16, 950);
  const unscaledViewport = page.getViewport({ scale: 1 });
  const baseScale = stageWidth / unscaledViewport.width;
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const viewport = page.getViewport({ scale: baseScale * dpr });

  const canvas = document.createElement("canvas");
  canvas.dataset.page = pageNum;
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  canvas.style.width = `${viewport.width / dpr}px`;
  canvas.style.height = `${viewport.height / dpr}px`;
  canvas.className = "shadow-md bg-white";

  container.appendChild(canvas);
  const ctx = canvas.getContext("2d");
  await page.render({ canvasContext: ctx, viewport }).promise;
}

// --- DOCX / DOC / XLS RENDERERS ---
async function loadDocx(arrayBuffer) {
  const result = await window.mammoth.convertToHtml({ arrayBuffer });
  const wrapper = el("richDocWrapper");
  wrapper.innerHTML = `<article class="doc-prose">${result.value}</article>`;
  applyZoom();
}

function loadLegacyDoc(arrayBuffer) {
  // Best-effort readable ASCII/UTF-8 text extraction for legacy binary .doc
  const bytes = new Uint8Array(arrayBuffer);
  let text = "";
  for (let i = 0; i < bytes.length; i++) {
    const c = bytes[i];
    if ((c >= 32 && c <= 126) || c === 10 || c === 13 || c === 9) {
      text += String.fromCharCode(c);
    }
  }
  const cleaned = text.replace(/[^\x20-\x7E\r\n\t]+/g, " ").replace(/\n{3,}/g, "\n\n");
  el("richDocWrapper").innerHTML = `
    <div class="doc-prose">
      <div class="p-3 mb-4 rounded-xl bg-surface2 border border-border text-xs text-muted">
        Legacy binary <strong>.doc</strong> detected. Showing extracted text (save as <strong>.docx</strong> or <strong>.pdf</strong> for full layout).
      </div>
      <pre class="whitespace-pre-wrap font-sans text-sm">${escapeHtml(cleaned)}</pre>
    </div>`;
  applyZoom();
}

function loadSpreadsheet(arrayBuffer) {
  state.workbook = window.XLSX.read(arrayBuffer, { type: "array" });
  const tabsBar = el("sheetTabsBar");
  tabsBar.innerHTML = "";
  tabsBar.classList.remove("hidden");

  state.workbook.SheetNames.forEach((name, idx) => {
    const btn = document.createElement("button");
    btn.textContent = name;
    btn.className = "px-3 py-1 rounded-lg text-xs font-medium border border-border bg-surface2 text-text shrink-0";
    btn.addEventListener("click", () => renderSheet(name, btn));
    tabsBar.appendChild(btn);
    if (idx === 0) renderSheet(name, btn);
  });
  applyZoom();
}

function renderSheet(sheetName, activeBtn) {
  el("sheetTabsBar").querySelectorAll("button").forEach((b) => {
    b.style.borderColor = "";
    b.style.color = "";
  });
  activeBtn.style.borderColor = state.accent;
  activeBtn.style.color = state.accent;

  const sheet = state.workbook.Sheets[sheetName];
  const html = window.XLSX.utils.sheet_to_html(sheet, { editable: false });
  el("richDocWrapper").innerHTML = `<div class="p-3 overflow-x-auto">${html.replace("<table", '<table class="xls-table"')}</div>`;
}

// --- PAGE NAVIGATION & DUAL-PAGE SWAP ---
function updatePageControls() {
  el("currPageNum").textContent = state.currentPage;
  el("totalPageNum").textContent = state.totalPages;
  el("swapTargetLabel").textContent = state.swapPage ? `⇄ ${state.swapPage}` : "Set Target";
}

async function goToPage(target) {
  const page = Math.max(1, Math.min(state.totalPages, Number(target) || 1));
  if (page === state.currentPage) return;
  state.currentPage = page;

  if (!state.zoomLocked) {
    state.zoom = 1.0;
    applyZoom();
  }

  updatePageControls();
  if (state.scrollMode) {
    const targetCanvas = el("pdfCanvasWrapper").querySelector(`[data-page="${page}"]`);
    if (targetCanvas) targetCanvas.scrollIntoView({ behavior: "smooth" });
    saveDocMeta();
  } else {
    await renderPdfView();
  }
}

async function handleSwapPages() {
  if (!state.swapPage) {
    openPageModal("setSwap");
    return;
  }
  const previousPage = state.currentPage;
  const destinationPage = state.swapPage;
  state.swapPage = previousPage; // Swap places!
  await goToPage(destinationPage);
  updatePageControls();
  saveDocMeta();
}

// --- ZOOM & PINCH-TO-ZOOM ---
function applyZoom() {
  state.zoom = Math.max(0.5, Math.min(4.0, Number(state.zoom.toFixed(2))));
  el("zoomContainer").style.transform = `scale(${state.zoom})`;
  el("zoomResetBtn").textContent = `${Math.round(state.zoom * 100)}%`;
  saveDocMeta();
}

function setupPinchZoom() {
  const stage = el("viewerStage");
  let initialDist = 0;
  let initialZoom = 1;

  stage.addEventListener("touchstart", (e) => {
    if (e.touches.length === 2) {
      initialDist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      initialZoom = state.zoom;
    }
  }, { passive: true });

  stage.addEventListener("touchmove", (e) => {
    if (e.touches.length === 2 && initialDist > 0) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      state.zoom = initialZoom * (dist / initialDist);
      applyZoom();
    }
  }, { passive: true });
}

// --- VIEWER & MODALS ---
function openViewer() {
  el("homeView").classList.add("hidden");
  el("viewerView").classList.remove("hidden");
  state.barVisible = true;
  el("viewerTopBar").classList.remove("-translate-y-full");
}

function closeViewer() {
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  }
  el("viewerView").classList.add("hidden");
  el("homeView").classList.remove("hidden");
}

function openPageModal(mode) {
  state.modalMode = mode;
  el("pageModalTitle").textContent =
    mode === "setSwap"
      ? `Set Swap Target Page (1 - ${state.totalPages})`
      : `Jump to Page (1 - ${state.totalPages})`;
  el("pageModalInput").value = mode === "setSwap" ? state.swapPage || "" : state.currentPage;
  el("pageModalInput").max = state.totalPages;
  el("pageModal").classList.remove("hidden");
  el("pageModalInput").focus();
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

// --- EVENT BINDINGS ---
function bindEvents() {
  el("fileInput").addEventListener("change", (e) => handleFileSelect(e.target.files[0]));
  el("closeViewerBtn").addEventListener("click", closeViewer);

  // Page Navigation & Swap
  el("prevPageBtn").addEventListener("click", () => goToPage(state.currentPage - 1));
  el("nextPageBtn").addEventListener("click", () => goToPage(state.currentPage + 1));
  el("currentPageBtn").addEventListener("click", () => openPageModal("goto"));
  el("swapPageBtn").addEventListener("click", handleSwapPages);
  el("editSwapTargetBtn").addEventListener("click", () => openPageModal("setSwap"));

  // Page Modal
  el("pageModalCancel").addEventListener("click", () => el("pageModal").classList.add("hidden"));
  el("pageModalConfirm").addEventListener("click", async () => {
    const val = Math.max(1, Math.min(state.totalPages, Number(el("pageModalInput").value) || 1));
    el("pageModal").classList.add("hidden");
    if (state.modalMode === "setSwap") {
      state.swapPage = val;
      updatePageControls();
      saveDocMeta();
    } else {
      await goToPage(val);
    }
  });

  // Zoom & Toggles
  el("zoomInBtn").addEventListener("click", () => { state.zoom += 0.25; applyZoom(); });
  el("zoomOutBtn").addEventListener("click", () => { state.zoom -= 0.25; applyZoom(); });
  el("zoomResetBtn").addEventListener("click", () => { state.zoom = 1.0; applyZoom(); });
  el("zoomLockBtn").addEventListener("click", () => {
    state.zoomLocked = !state.zoomLocked;
    updateToggleButtonStates();
  });
  el("invertPdfBtn").addEventListener("click", () => {
    state.invertPdf = !state.invertPdf;
    applyAppearance();
  });
  el("scrollModeBtn").addEventListener("click", async () => {
    state.scrollMode = !state.scrollMode;
    updateToggleButtonStates();
    await renderPdfView();
  });
  el("fullscreenBtn").addEventListener("click", () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  });

  // Tap document stage to auto-hide/show slim top bar
  let tapStart = 0;
  el("viewerStage").addEventListener("pointerdown", () => { tapStart = Date.now(); });
  el("viewerStage").addEventListener("pointerup", (e) => {
    if (Date.now() - tapStart < 220 && e.target.closest("#viewerStage")) {
      state.barVisible = !state.barVisible;
      el("viewerTopBar").classList.toggle("-translate-y-full", !state.barVisible);
    }
  });

  setupPinchZoom();

  // Settings Modal
  el("openSettingsBtn").addEventListener("click", () => el("settingsModal").classList.remove("hidden"));
  el("closeSettingsBtn").addEventListener("click", () => el("settingsModal").classList.add("hidden"));

  document.querySelectorAll(".theme-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.theme = btn.dataset.themeChoice;
      localStorage.setItem("nl_theme", state.theme);
      applyAppearance();
    });
  });

  el("accentPicker").addEventListener("input", (e) => {
    state.accent = e.target.value;
    localStorage.setItem("nl_accent", state.accent);
    applyAppearance();
  });
  document.querySelectorAll(".accent-preset").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.accent = btn.dataset.accent;
      localStorage.setItem("nl_accent", state.accent);
      applyAppearance();
    });
  });

  el("highlightPicker").addEventListener("input", (e) => {
    state.highlight = e.target.value;
    localStorage.setItem("nl_highlight", state.highlight);
    applyAppearance();
  });
  document.querySelectorAll(".highlight-preset").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.highlight = btn.dataset.highlight;
      localStorage.setItem("nl_highlight", state.highlight);
      applyAppearance();
    });
  });

  el("clearHistoryBtn").addEventListener("click", () => {
    localStorage.removeItem("nl_docs_meta");
    renderRecentList();
  });
}

init();
