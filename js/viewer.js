/**
 * Universal Mobile PDF Reader - Minimalist Anti-Misoperation Edition (v5.0)
 * - Default swipe-lock prevents accidental page turns while scrolling/holding
 * - Strict horizontal gesture guard when swipe mode is manually enabled
 * - Real zoomable & scrollable Canvas stage + double-tap quick zoom
 */

(function () {
  'use strict';

  if (window.pdfjsLib) {
    try {
      const workerUrl = new URL('lib/pdfjs/pdf.worker.min.js', window.location.href).href;
      pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
    } catch (e) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdfjs/pdf.worker.js';
    }
  }

  const params = new URLSearchParams(window.location.search);
  let currentBook = params.get('book') || 'lecture';
  let currentPage = parseInt(params.get('page'), 10) || 1;
  let refBook = params.get('ref_book') || (currentBook === 'lecture' ? 'exercise' : 'lecture');
  let refPage = parseInt(params.get('ref_page'), 10) || 1;
  let docTitle = params.get('title') || '';

  let viewMode = localStorage.getItem('maki_view_mode') || 'canvas';
  let swipeLocked = localStorage.getItem('maki_swipe_locked') !== 'false';

  const pdfDocs = { lecture: null, exercise: null };
  const pdfPaths = { lecture: 'pdf/lecture.pdf', exercise: 'pdf/exercise.pdf' };
  const bookNames = { lecture: '大串讲', exercise: '真题精解' };

  let currentPdfDoc = null;
  let totalPages = 1;
  let fitMode = 'page'; // 'page' (整页完整适配) | 'width' (适应屏宽)
  let currentScale = 1.0;
  let isRendering = false;
  let pageRenderingQueue = null;
  let slowWarningTimer = null;
  let toastTimer = null;

  const viewportContainer = document.getElementById('canvas-viewport');
  const canvasStage = document.getElementById('canvas-stage');
  const canvas = document.getElementById('pdf-canvas');
  const ctx = canvas ? canvas.getContext('2d') : null;
  const nativeFrame = document.getElementById('native-frame');
  const docTitleEl = document.getElementById('doc-title');
  const pageInfoEl = document.getElementById('page-info');
  const pageInput = document.getElementById('page-input');
  const totalPagesEl = document.getElementById('total-pages');
  const loadingOverlay = document.getElementById('loading-overlay');
  const loadingText = document.getElementById('loading-text');
  const progressBar = document.getElementById('progress-bar');
  const loadingHint = document.getElementById('loading-hint');
  const btnSlowFallback = document.getElementById('btn-slow-fallback');
  const btnModeToggle = document.getElementById('btn-mode-toggle');
  const btnSwipeLock = document.getElementById('btn-swipe-lock');
  const lockLabel = document.getElementById('lock-label');
  const zoomGroup = document.getElementById('zoom-group');
  const toastEl = document.getElementById('viewer-toast');

  const shuttleCapsule = document.getElementById('shuttle-capsule');
  const capsuleText = document.getElementById('capsule-text');

  const btnPrev = document.getElementById('btn-prev');
  const btnNext = document.getElementById('btn-next');
  const btnZoomIn = document.getElementById('btn-zoom-in');
  const btnZoomOut = document.getElementById('btn-zoom-out');
  const btnZoomFit = document.getElementById('btn-zoom-fit');
  const btnNativeOpen = document.getElementById('btn-native-open');

  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.remove('show');
    }, 1800);
  }

  function checkInAppBrowser() {
    const ua = navigator.userAgent.toLowerCase();
    const isWeChat = ua.includes('micromessenger');
    const isQQ = ua.includes('qq/') && !ua.includes('mqqbrowser');
    if (isWeChat || isQQ) {
      if (loadingHint) {
        loadingHint.innerHTML = '微信/QQ内大文件受限，建议右上角【···】→【在浏览器打开】';
        loadingHint.style.color = '#fbbf24';
      }
    }
  }

  function updateSwipeLockUI() {
    if (!btnSwipeLock) return;
    if (swipeLocked) {
      btnSwipeLock.classList.add('active');
      if (lockLabel) lockLabel.textContent = '防误触';
    } else {
      btnSwipeLock.classList.remove('active');
      if (lockLabel) lockLabel.textContent = '滑屏';
    }
  }

  function updateZoomLabel() {
    if (btnZoomFit) {
      if (Math.abs(currentScale - 1.0) < 0.02) {
        btnZoomFit.textContent = fitMode === 'page' ? '整页' : '适宽';
      } else {
        btnZoomFit.textContent = `${Math.round(currentScale * 100)}%`;
      }
    }
  }

  async function init() {
    bindEvents();
    checkInAppBrowser();
    updateModeDisplay();
    updateSwipeLockUI();
    updateZoomLabel();

    if (viewMode === 'native') {
      renderNativeMode();
    } else {
      await loadDocument(currentBook, currentPage);
    }
  }

  async function loadDocument(bookKey, targetPage) {
    showLoading(true, '正在加载原书...');
    startSlowTimer();

    try {
      if (!window.pdfjsLib) {
        throw new Error('PDF.js 未正确加载');
      }

      if (!pdfDocs[bookKey]) {
        const loadingTask = pdfjsLib.getDocument({
          url: pdfPaths[bookKey],
          cMapPacked: true
        });

        loadingTask.onProgress = function (progress) {
          if (progress.total > 0) {
            const percent = Math.min(100, Math.round((progress.loaded / progress.total) * 100));
            const loadedMb = (progress.loaded / 1024 / 1024).toFixed(1);
            const totalMb = (progress.total / 1024 / 1024).toFixed(1);
            if (loadingText) loadingText.textContent = `加载进度 ${percent}% (${loadedMb}/${totalMb}MB)`;
            if (progressBar) progressBar.style.width = percent + '%';
          } else if (progress.loaded > 0) {
            const loadedMb = (progress.loaded / 1024 / 1024).toFixed(1);
            if (loadingText) loadingText.textContent = `已缓冲 ${loadedMb}MB...`;
          }
        };

        pdfDocs[bookKey] = await loadingTask.promise;
      }

      currentPdfDoc = pdfDocs[bookKey];
      totalPages = currentPdfDoc.numPages;

      totalPagesEl.textContent = `/ ${totalPages}`;
      updateHeader();
      updateShuttleCapsule();

      currentPage = Math.max(1, Math.min(targetPage, totalPages));
      clearSlowTimer();
      recordVisit();
      await renderPage(currentPage, true);
    } catch (err) {
      console.error('PDF load error:', err);
      clearSlowTimer();
      showLoading(true, '在线渲染受限或网络缓慢');
      if (btnSlowFallback) {
        btnSlowFallback.style.display = 'inline-block';
        btnSlowFallback.textContent = '切换手机原生模式打开';
      }
      if (loadingHint) {
        loadingHint.innerHTML = '部分手机浏览器拦截在线渲染，可点上方按钮或用 Chrome/Safari 打开';
        loadingHint.style.color = '#f87171';
      }
    } finally {
      if (currentPdfDoc) {
        showLoading(false);
      }
    }
  }

  async function renderPage(pageNum, resetScroll = false) {
    if (isRendering) {
      pageRenderingQueue = { pageNum, resetScroll };
      return;
    }
    isRendering = true;

    try {
      const page = await currentPdfDoc.getPage(pageNum);
      const availW = Math.max(240, (viewportContainer ? viewportContainer.clientWidth : window.innerWidth) - 16);
      const availH = Math.max(240, (viewportContainer ? viewportContainer.clientHeight : window.innerHeight) - 16);
      const unscaled = page.getViewport({ scale: 1.0 });
      const fitPageScale = Math.min(availW / unscaled.width, availH / unscaled.height);
      const fitWidthScale = availW / unscaled.width;
      const baseScale = fitMode === 'width' ? fitWidthScale : fitPageScale;
      const cssScale = baseScale * currentScale;

      const outputScale = Math.min(window.devicePixelRatio || 1, 2.5);
      const viewport = page.getViewport({ scale: cssScale * outputScale });

      const cssWidth = Math.floor(viewport.width / outputScale);
      const cssHeight = Math.floor(viewport.height / outputScale);

      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = cssWidth + 'px';
      canvas.style.height = cssHeight + 'px';

      if (canvasStage) {
        canvasStage.classList.toggle('overflow-x', cssWidth > availW + 1);
        canvasStage.classList.toggle('overflow-y', cssHeight > availH + 1);
      }

      updateZoomLabel();

      await page.render({
        canvasContext: ctx,
        viewport: viewport
      }).promise;

      pageInput.value = pageNum;
      pageInfoEl.textContent = `第 ${pageNum} / ${totalPages} 页`;

      if (btnNativeOpen) {
        btnNativeOpen.href = `${pdfPaths[currentBook]}#page=${pageNum}`;
      }

      if (resetScroll && viewportContainer) {
        viewportContainer.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      }
    } catch (e) {
      console.error('Render error:', e);
    } finally {
      isRendering = false;
      showLoading(false);

      if (pageRenderingQueue !== null) {
        const next = pageRenderingQueue;
        pageRenderingQueue = null;
        renderPage(next.pageNum, next.resetScroll);
      }
    }
  }

  function recordVisit() {
    try {
      const key = 'maki_math_recent_history';
      let history = JSON.parse(localStorage.getItem(key) || '[]');
      const title = docTitle || bookNames[currentBook];
      const currentUrl = window.location.href;
      history = history.filter(h => h.title !== title && h.url !== currentUrl);
      history.unshift({
        type: currentBook,
        title: title.slice(0, 30),
        page: currentPage,
        url: currentUrl
      });
      if (history.length > 8) history = history.slice(0, 8);
      localStorage.setItem(key, JSON.stringify(history));
    } catch (e) {}
  }

  function renderNativeMode() {
    showLoading(false);
    if (canvasStage) canvasStage.style.display = 'none';
    if (zoomGroup) zoomGroup.style.display = 'none';
    if (nativeFrame) {
      nativeFrame.style.display = 'block';
      nativeFrame.src = `${pdfPaths[currentBook]}#page=${currentPage}`;
    }
    recordVisit();

    totalPages = currentBook === 'lecture' ? 1105 : 1524;
    totalPagesEl.textContent = `/ ${totalPages}`;
    pageInput.value = currentPage;
    pageInfoEl.textContent = `第 ${currentPage} 页 · 原生`;

    updateHeader();
    updateShuttleCapsule();

    if (btnNativeOpen) {
      btnNativeOpen.href = `${pdfPaths[currentBook]}#page=${currentPage}`;
    }
  }

  function toggleViewMode() {
    if (viewMode === 'canvas') {
      viewMode = 'native';
      localStorage.setItem('maki_view_mode', 'native');
      updateModeDisplay();
      renderNativeMode();
      showToast('已切换原生模式');
    } else {
      viewMode = 'canvas';
      localStorage.setItem('maki_view_mode', 'canvas');
      updateModeDisplay();
      if (nativeFrame) nativeFrame.style.display = 'none';
      if (canvasStage) canvasStage.style.display = 'flex';
      if (zoomGroup) zoomGroup.style.display = 'flex';
      loadDocument(currentBook, currentPage);
      showToast('已切换高清模式');
    }
  }

  function updateModeDisplay() {
    if (btnModeToggle) {
      btnModeToggle.textContent = viewMode === 'native' ? '高清' : '原生';
    }
  }

  function startSlowTimer() {
    clearSlowTimer();
    slowWarningTimer = setTimeout(() => {
      if (btnSlowFallback) {
        btnSlowFallback.style.display = 'inline-block';
        btnSlowFallback.textContent = `改用原生模式打开 P${currentPage}`;
      }
      if (loadingHint) {
        loadingHint.textContent = '网络较慢时可点上方按钮用系统原生引擎打开';
      }
    }, 3500);
  }

  function clearSlowTimer() {
    if (slowWarningTimer) {
      clearTimeout(slowWarningTimer);
      slowWarningTimer = null;
    }
  }

  function showLoading(show, text) {
    if (loadingOverlay) {
      loadingOverlay.style.display = show ? 'flex' : 'none';
      if (text && loadingText) loadingText.textContent = text;
    }
  }

  function updateHeader() {
    const bookLabel = bookNames[currentBook];
    docTitleEl.textContent = docTitle ? `${docTitle} · ${bookLabel}` : bookLabel;
  }

  function updateShuttleCapsule() {
    if (!shuttleCapsule) return;
    if (currentBook === 'lecture') {
      capsuleText.textContent = `跳转对应真题 P${refPage}`;
    } else {
      capsuleText.textContent = `跳转对应讲义 P${refPage}`;
    }
  }

  async function switchShuttle() {
    const newBook = refBook;
    const newPage = refPage;
    refBook = currentBook;
    refPage = currentPage;
    currentBook = newBook;
    currentPage = newPage;

    const newUrl = `viewer.html?book=${currentBook}&page=${currentPage}&ref_book=${refBook}&ref_page=${refPage}&title=${encodeURIComponent(docTitle)}`;
    window.history.replaceState({}, '', newUrl);

    if (viewMode === 'native') {
      renderNativeMode();
    } else {
      currentScale = 1.0;
      updateZoomLabel();
      await loadDocument(currentBook, currentPage);
    }
  }

  function goToPage(pageNum) {
    const target = Math.max(1, Math.min(pageNum, totalPages));
    if (target === currentPage && viewMode === 'canvas') return;
    currentPage = target;
    if (viewMode === 'native') {
      renderNativeMode();
    } else {
      renderPage(currentPage, true);
    }
  }

  function setScale(nextScale) {
    if (viewMode === 'native') return;
    currentScale = Math.max(0.8, Math.min(2.6, Math.round(nextScale * 100) / 100));
    updateZoomLabel();
    renderPage(currentPage, false);
  }

  function bindEvents() {
    if (shuttleCapsule) shuttleCapsule.addEventListener('click', switchShuttle);
    if (btnModeToggle) btnModeToggle.addEventListener('click', toggleViewMode);

    if (btnSwipeLock) {
      btnSwipeLock.addEventListener('click', () => {
        swipeLocked = !swipeLocked;
        localStorage.setItem('maki_swipe_locked', String(swipeLocked));
        updateSwipeLockUI();
        showToast(swipeLocked ? '已锁定：滑动不会误翻页' : '已开启严格横滑翻页');
      });
    }

    if (btnSlowFallback) {
      btnSlowFallback.addEventListener('click', (e) => {
        e.preventDefault();
        toggleViewMode();
      });
    }

    if (btnPrev) btnPrev.addEventListener('click', () => goToPage(currentPage - 1));
    if (btnNext) btnNext.addEventListener('click', () => goToPage(currentPage + 1));

    if (pageInput) {
      pageInput.addEventListener('change', (e) => {
        const val = parseInt(e.target.value, 10);
        if (!isNaN(val)) goToPage(val);
      });
      pageInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          const val = parseInt(e.target.value, 10);
          if (!isNaN(val)) {
            goToPage(val);
            pageInput.blur();
          }
        }
      });
    }

    if (btnZoomIn) btnZoomIn.addEventListener('click', () => setScale(currentScale + 0.25));
    if (btnZoomOut) btnZoomOut.addEventListener('click', () => setScale(currentScale - 0.25));
    if (btnZoomFit) {
      btnZoomFit.addEventListener('click', () => {
        if (viewMode === 'native') return;
        if (Math.abs(currentScale - 1.0) >= 0.02) {
          setScale(1.0);
          showToast(fitMode === 'page' ? '已恢复整页完整显示' : '已恢复适应屏幕宽度');
        } else {
          fitMode = fitMode === 'page' ? 'width' : 'page';
          updateZoomLabel();
          renderPage(currentPage, true);
          showToast(fitMode === 'page' ? '已切换整页完整显示' : '已切换适应屏幕宽度');
        }
      });
    }

    document.addEventListener('keydown', (e) => {
      if (document.activeElement === pageInput) return;
      if (e.key === 'ArrowLeft') goToPage(currentPage - 1);
      else if (e.key === 'ArrowRight') goToPage(currentPage + 1);
    });

    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (viewMode === 'canvas' && currentPdfDoc) {
          renderPage(currentPage, false);
        }
      }, 220);
    });

    // Strict Anti-Misoperation Touch Gestures + Double-Tap Quick Zoom
    if (canvas) {
      let startX = 0;
      let startY = 0;
      let startTime = 0;
      let isSingleTouch = false;
      let lastTapTime = 0;

      canvas.addEventListener('touchstart', (e) => {
        if (e.touches.length === 1) {
          isSingleTouch = true;
          startX = e.touches[0].clientX;
          startY = e.touches[0].clientY;
          startTime = Date.now();
        } else {
          isSingleTouch = false;
        }
      }, { passive: true });

      canvas.addEventListener('touchend', (e) => {
        if (!isSingleTouch || e.changedTouches.length !== 1) return;
        const endX = e.changedTouches[0].clientX;
        const endY = e.changedTouches[0].clientY;
        const dx = endX - startX;
        const dy = endY - startY;
        const dt = Date.now() - startTime;

        if (Math.abs(dx) < 14 && Math.abs(dy) < 14 && dt < 260) {
          const now = Date.now();
          if (now - lastTapTime < 300) {
            lastTapTime = 0;
            if (currentScale > 1.05 || fitMode === 'width') {
              fitMode = 'page';
              setScale(1.0);
              showToast('已还原整页显示');
            } else {
              setScale(1.6);
              showToast('已放大至 160%');
            }
            return;
          }
          lastTapTime = now;
          return;
        }

        if (swipeLocked) return;
        if (fitMode !== 'page' || currentScale > 1.05) return;
        if (dt > 450) return;
        if (Math.abs(dx) > 95 && Math.abs(dx) > Math.abs(dy) * 2.2) {
          if (dx < 0) goToPage(currentPage + 1);
          else goToPage(currentPage - 1);
        }
      }, { passive: true });
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
