import * as pdfjsLib from "./vendor/pdf.min.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc = "./js/vendor/pdf.worker.min.mjs";

// --- STATE ---
const state = {
  theme: localStorage.getItem("nl_theme") || "black",
  accent: localStorage.getItem("nl_accent") || "#38bdf8",
  highlight: localStorage.getItem("nl_highlight") || "#facc15",
  invertPdf: localStorage.getItem("nl_invert_pdf") === "true", // Default: false (normal colors)
  scrollMode: localStorage.getItem("nl_scroll_mode") === "continuous", // Default: false (single page)
  docKey: null,
  docType: null, // 'pdf' | 'docx' | 'doc' | 'xls'
  pdfDoc: null,
  workbook: null,
  currentPage: 1,
  totalPages: 1,
  swapPage: null,
  zoom: 1.0,
  baseWidth: 0,
  zoomLocked: false,
  barVisible: true,
  modalMode: "goto",
  pageObserver: null
};

const el = (id) => document.getElementById(id);

// --- INITIALIZATION ---
function init() {
  applyAppearance();
  renderRecentList();
  bindEvents();

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  setTimeout(() => {
    const splash = el("splashScreen");
    splash.classList.add("opacity-0", "pointer-events-none");
    setTimeout(() => splash.remove(), 350);
  }, 600);
}

// --- THEME, ACCENT, HIGHLIGHT & READING SETTINGS ---
function applyAppearance() {
  document.documentElement.setAttribute("data-theme", state.theme);
  document.documentElement.style.setProperty("--accent", state.accent);
  document.documentElement.style.setProperty("--highlight", state.highlight);

  el("accentPicker").value = state.accent;
  el("highlightPicker").value = state.highlight;

  // Highlight active Theme button
  document.querySelectorAll(".theme-btn").forEach((btn) => {
    const active = btn.dataset.themeChoice === state.theme;
    btn.style.borderColor = active ? state.accent : "";
    btn.style.boxShadow = active ? `0 0 0 1px ${state.accent}` : "";
  });

  // Highlight active Scroll Mode button in Settings
  document.querySelectorAll(".scroll-mode-btn").forEach((btn) => {
    const isCont = btn.dataset.scrollChoice === "continuous";
    const active = isCont === state.scrollMode;
    btn.style.borderColor = active ? state.accent : "";
    btn.style.boxShadow = active ? `0 0 0 1px ${state.accent}` : "";
  });

  // Highlight active PDF Invert button in Settings
  document.querySelectorAll(".invert-mode-btn").forEach((btn) => {
    const isInv = btn.dataset.invertChoice === "inverted";
    const active = isInv === state.invertPdf;
    btn.style.borderColor = active ? state.accent : "";
    btn.style.boxShadow = active ? `0 0 0 1px ${state.accent}` : "";
  });

  // Apply PDF inversion ONLY when explicitly enabled
  const pdfWrapper = el("pdfCanvasWrapper");
  if (state.invertPdf) {
    pdfWrapper.classList.add("pdf-inverted");
  } else {
    pdfWrapper.classList.remove("pdf-inverted");
  }

  updateToggleButtonStates();
}

function updateToggleButtonStates() {
  el("zoomLockBtn").style.color = state.zoomLocked ? state.accent : "";
  el("zoomLockBtn").style.borderColor = state.zoomLocked ? state.accent : "";

  el("invertPdfBtn").style.color = state.invertPdf ? state.accent : "";
  el("invertPdfBtn").style.borderColor = state.invertPdf ? state.accent : "";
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

  if (state.pageObserver) {
    state.pageObserver.disconnect();
    state.pageObserver = null;
  }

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

// --- PDF RENDERER (SINGLE PAGE & LAZY CONTINUOUS SCROLL) ---
async function loadPdf(arrayBuffer) {
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  state.pdfDoc = await loadingTask.promise;
  state.totalPages = state.pdfDoc.numPages;
  if (state.currentPage > state.totalPages) state.currentPage = 1;

  updatePageControls();
  await renderPdfView();
  applyZoom();
}

async function renderPdfView() {
  if (!state.pdfDoc) return;
  const wrapper = el("pdfCanvasWrapper");
  wrapper.innerHTML = "";

  if (state.pageObserver) {
    state.pageObserver.disconnect();
    state.pageObserver = null;
  }

  const firstPage = await state.pdfDoc.getPage(1);
  const unscaled = firstPage.getViewport({ scale: 1 });
  const stageWidth = Math.min(window.innerWidth - 16, 950);
  state.baseWidth = stageWidth;
  const aspect = unscaled.height / unscaled.width;
  const estHeight = Math.round(stageWidth * aspect);

  if (state.scrollMode) {
    // Build lightweight page slots for all pages and lazy-render as user scrolls
    for (let p = 1; p <= state.totalPages; p++) {
      const slot = document.createElement("div");
      slot.dataset.page = p;
      slot.dataset.rendered = "false";
      slot.style.width = `${stageWidth}px`;
      slot.style.minHeight = `${estHeight}px`;
      slot.className = "pdf-page-slot relative flex items-center justify-center bg-surface2/40 shadow-md";
      slot.innerHTML = `<span class="text-xs font-mono text-muted">Page ${p}</span>`;
      wrapper.appendChild(slot);
    }

    state.pageObserver = new IntersectionObserver(
      (entries) => {
        let bestVisiblePage = null;
        let maxRatio = 0;

        for (const entry of entries) {
          const slot = entry.target;
          const pNum = Number(slot.dataset.page);
          if (entry.isIntersecting) {
            if (slot.dataset.rendered === "false") {
              slot.dataset.rendered = "pending";
              renderPdfIntoSlot(slot, pNum);
            }
            if (entry.intersectionRatio > maxRatio) {
              maxRatio = entry.intersectionRatio;
              bestVisiblePage = pNum;
            }
          }
        }

        if (bestVisiblePage && bestVisiblePage !== state.currentPage) {
          state.currentPage = bestVisiblePage;
          updatePageControls();
          saveDocMeta();
        }
      },
      {
        root: el("viewerStage"),
        rootMargin: "300px 0px",
        threshold: [0.1, 0.5, 0.8]
      }
    );

    wrapper.querySelectorAll(".pdf-page-slot").forEach((slot) => state.pageObserver.observe(slot));

    const targetSlot = wrapper.querySelector(`[data-page="${state.currentPage}"]`);
    if (targetSlot) {
      targetSlot.scrollIntoView({ behavior: "instant" });
    }
  } else {
    // Single-page focused view
    const slot = document.createElement("div");
    slot.dataset.page = state.currentPage;
    slot.className = "pdf-page-slot flex items-center justify-center shadow-md";
    wrapper.appendChild(slot);
    await renderPdfIntoSlot(slot, state.currentPage);
    el("viewerStage").scrollTop = 0;
    el("viewerStage").scrollLeft = 0;
  }

  saveDocMeta();
}

async function renderPdfIntoSlot(slot, pageNum) {
  if (!state.pdfDoc) return;
  const page = await state.pdfDoc.getPage(pageNum);
  const stageWidth = Math.min(window.innerWidth - 16, 950);
  const unscaledViewport = page.getViewport({ scale: 1 });
  const baseScale = stageWidth / unscaledViewport.width;
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const viewport = page.getViewport({ scale: baseScale * dpr });

  const canvas = document.createElement("canvas");
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  canvas.style.width = "100%";
  canvas.style.height = "auto";
  canvas.className = "block bg-white";

  slot.style.width = `${viewport.width / dpr}px`;
  slot.style.minHeight = "auto";
  slot.innerHTML = "";
  slot.appendChild(canvas);
  slot.dataset.rendered = "true";

  const ctx = canvas.getContext("2d");
  await page.render({ canvasContext: ctx, viewport }).promise;
}

// --- DOCX / DOC / XLS RENDERERS ---
async function loadDocx(arrayBuffer) {
  const result = await window.mammoth.convertToHtml({ arrayBuffer });
  const wrapper = el("richDocWrapper");
  wrapper.innerHTML = `<article class="doc-prose">${result.value}</article>`;
  state.baseWidth = Math.min(window.innerWidth, 820);
  applyZoom();
}

function loadLegacyDoc(arrayBuffer) {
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
  state.baseWidth = Math.min(window.innerWidth, 820);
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
  state.baseWidth = window.innerWidth;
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
  el("swapTargetLabel").textContent = state.swapPage ? `⇄ ${state.swapPage}` : "Set";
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
    const targetSlot = el("pdfCanvasWrapper").querySelector(`[data-page="${page}"]`);
    if (targetSlot) {
      targetSlot.scrollIntoView({ behavior: "smooth" });
    }
    saveDocMeta();
  } else {
    await renderPdfView();
    applyZoom();
  }
}

async function handleSwapPages() {
  if (!state.swapPage) {
    openPageModal("setSwap");
    return;
  }
  const previousPage = state.currentPage;
  const destinationPage = state.swapPage;
  state.swapPage = previousPage;
  await goToPage(destinationPage);
  updatePageControls();
  saveDocMeta();
}

// --- TRUE FOCAL-POINT ZOOM & PINCH-TO-ZOOM ---
function applyZoom(focalClientX = null, focalClientY = null) {
  const stage = el("viewerStage");
  const container = el("zoomContainer");
  const prevZoom = Number(container.dataset.zoom || 1);
  const newZoom = Math.max(0.5, Math.min(4.0, Number(state.zoom.toFixed(3))));
  state.zoom = newZoom;

  const rect = stage.getBoundingClientRect();
  const focusX = focalClientX !== null ? focalClientX - rect.left : rect.width / 2;
  const focusY = focalClientY !== null ? focalClientY - rect.top : rect.height / 2;

  // Content coordinates under the focal point before resizing
  const contentX = stage.scrollLeft + focusX;
  const contentY = stage.scrollTop + focusY;

  // Resize actual layout width so scrolling reaches all edges naturally
  const baseW = state.baseWidth || Math.min(window.innerWidth - 16, 950);
  if (newZoom === 1) {
    container.style.width = "100%";
  } else {
    container.style.width = `${Math.round(baseW * newZoom + 16)}px`;
  }

  // Scale PDF page slots cleanly
  el("pdfCanvasWrapper").querySelectorAll(".pdf-page-slot").forEach((slot) => {
    slot.style.width = `${Math.round(baseW * newZoom)}px`;
  });

  if (state.docType !== "pdf") {
    el("richDocWrapper").style.zoom = newZoom;
  }

  container.dataset.zoom = newZoom;

  // Keep the pinched/focused point pinned under the user's fingers
  const ratio = newZoom / prevZoom;
  stage.scrollLeft = Math.max(0, contentX * ratio - focusX);
  stage.scrollTop = Math.max(0, contentY * ratio - focusY);

  el("zoomResetBtn").textContent = `${Math.round(newZoom * 100)}%`;
  saveDocMeta();
}

function setupGestures() {
  const stage = el("viewerStage");
  let initialDist = 0;
  let initialZoom = 1;
  let isPinching = false;

  // Single-finger swipe tracking for Single Page mode
  let touchStartX = 0;
  let touchStartY = 0;
  let touchStartTime = 0;

  stage.addEventListener("touchstart", (e) => {
    if (e.touches.length === 2) {
      isPinching = true;
      initialDist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      initialZoom = state.zoom;
    } else if (e.touches.length === 1) {
      isPinching = false;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
      touchStartTime = Date.now();
    }
  }, { passive: true });

  stage.addEventListener("touchmove", (e) => {
    if (e.touches.length === 2 && initialDist > 0) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
      const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;

      state.zoom = initialZoom * (dist / initialDist);
      applyZoom(midX, midY);
    }
  }, { passive: true });

  stage.addEventListener("touchend", (e) => {
    if (isPinching) {
      if (e.touches.length === 0) isPinching = false;
      return;
    }

    if (e.changedTouches.length === 1) {
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      const dt = Date.now() - touchStartTime;

      // Horizontal swipe to turn pages in Single Page mode when not zoomed in
      if (
        state.docType === "pdf" &&
        !state.scrollMode &&
        state.zoom <= 1.05 &&
        dt < 350 &&
        Math.abs(dx) > 65 &&
        Math.abs(dx) > Math.abs(dy) * 1.5
      ) {
        if (dx < 0) {
          goToPage(state.currentPage + 1);
        } else {
          goToPage(state.currentPage - 1);
        }
        return;
      }

      // Quick tap toggles top bar visibility
      if (dt < 220 && Math.abs(dx) < 12 && Math.abs(dy) < 12) {
        state.barVisible = !state.barVisible;
        el("viewerTopBar").classList.toggle("-translate-y-full", !state.barVisible);
      }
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

  // Zoom & Top Bar Toggles
  el("zoomInBtn").addEventListener("click", () => { state.zoom += 0.25; applyZoom(); });
  el("zoomOutBtn").addEventListener("click", () => { state.zoom -= 0.25; applyZoom(); });
  el("zoomResetBtn").addEventListener("click", () => { state.zoom = 1.0; applyZoom(); });
  el("zoomLockBtn").addEventListener("click", () => {
    state.zoomLocked = !state.zoomLocked;
    updateToggleButtonStates();
  });
  el("invertPdfBtn").addEventListener("click", () => {
    state.invertPdf = !state.invertPdf;
    localStorage.setItem("nl_invert_pdf", String(state.invertPdf));
    applyAppearance();
  });

  el("fullscreenBtn").addEventListener("click", () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  });

  setupGestures();

  // Settings Modal (openable from Home OR directly inside Viewer)
  el("openSettingsBtn").addEventListener("click", () => el("settingsModal").classList.remove("hidden"));
  el("viewerSettingsBtn").addEventListener("click", () => el("settingsModal").classList.remove("hidden"));
  el("closeSettingsBtn").addEventListener("click", () => el("settingsModal").classList.add("hidden"));

  // Theme Selection
  document.querySelectorAll(".theme-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.theme = btn.dataset.themeChoice;
      localStorage.setItem("nl_theme", state.theme);
      applyAppearance();
    });
  });

  // Reading Mode Selection (Single Page vs Continuous Scroll)
  document.querySelectorAll(".scroll-mode-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const wantContinuous = btn.dataset.scrollChoice === "continuous";
      if (wantContinuous === state.scrollMode) return;
      state.scrollMode = wantContinuous;
      localStorage.setItem("nl_scroll_mode", wantContinuous ? "continuous" : "single");
      applyAppearance();
      if (state.docType === "pdf" && state.pdfDoc) {
        await renderPdfView();
        applyZoom();
      }
    });
  });

  // PDF Invert Selection in Settings (Normal vs Inverted)
  document.querySelectorAll(".invert-mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.invertPdf = btn.dataset.invertChoice === "inverted";
      localStorage.setItem("nl_invert_pdf", String(state.invertPdf));
      applyAppearance();
    });
  });

  // Accent & Highlight Pickers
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
