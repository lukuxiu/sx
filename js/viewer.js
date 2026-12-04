/**
 * Universal Mobile PDF Reader - Study Workflow Edition (v6.0)
 * - HTTP Range chunked streaming (disableAutoFetch: true) for fast single-page open
 * - Live index context: auto-updates title, shuttle target, prev/next item, and star toggle
 * - Default swipe-lock + Fit-Page default + double-tap 160% zoom
 */

(function () {
  'use strict';

  const STAR_KEY = 'maki_starred_items';
  const PAPER_KEY_TO_CN = { math1: '数一', math2: '数二', math3: '数三' };
  const CHUNK_SIZE = 131072; // 128 KB per HTTP Range chunk
  const CHUNK_CACHE_NAME = 'maki-pdf-chunks-v1';
  const defaultPdfBytes = { lecture: 6312620, exercise: 8133716 };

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
  const hasExplicitRef = params.has('ref_page');
  let refBook = params.get('ref_book') || (currentBook === 'lecture' ? 'exercise' : 'lecture');
  let refPage = parseInt(params.get('ref_page'), 10) || 1;
  let docTitle = params.get('title') || '';

  const paperMode = params.get('mode') === 'paper';
  const paperYear = parseInt(params.get('year'), 10) || null;
  const paperKey = params.get('paper') || null;
  let paperQNum = parseInt(params.get('qnum'), 10) || null;

  let viewMode = localStorage.getItem('maki_view_mode') || 'canvas';
  let swipeLocked = localStorage.getItem('maki_swipe_locked') !== 'false';

  const pdfDocs = { lecture: null, exercise: null };
  const pdfTransports = { lecture: null, exercise: null };
  const pdfPaths = { lecture: 'pdf/lecture.pdf', exercise: 'pdf/exercise.pdf' };
  const bookNames = { lecture: '大串讲', exercise: '真题精解' };

  let currentPdfDoc = null;
  let totalPages = 1;
  let fitMode = 'page'; // 'page' | 'width'
  let currentScale = 1.0;
  let isRendering = false;
  let pageRenderingQueue = null;
  let slowWarningTimer = null;
  let toastTimer = null;

  // Live Index Context
  const data = window.MAKI_MATH_DATA || null;
  let allQuestions = [];
  let allLectures = [];
  let paperPlaylist = [];
  let currentPlaylistIdx = -1;
  let currentStarKey = '';
  let currentContextSubtitle = '';

  // DOM Elements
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
  const btnViewerStar = document.getElementById('btn-viewer-star');
  const zoomGroup = document.getElementById('zoom-group');
  const toastEl = document.getElementById('viewer-toast');

  const shuttleCapsule = document.getElementById('shuttle-capsule');
  const capsuleText = document.getElementById('capsule-text');
  const btnPrevItem = document.getElementById('btn-prev-item');
  const btnNextItem = document.getElementById('btn-next-item');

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

  // Build sorted index tables from shared math_data.js
  function initIndexData() {
    if (!data) return;
    if (Array.isArray(data.questions)) {
      allQuestions = [...data.questions].sort((a, b) => a.doc2_page - b.doc2_page);
    }
    if (Array.isArray(data.lectures)) {
      allLectures = [...data.lectures].sort((a, b) => a.doc1_page - b.doc1_page);
    }
    if (paperMode && paperYear && paperKey && allQuestions.length > 0) {
      paperPlaylist = [];
      allQuestions.forEach(q => {
        const ref = (q.refs || []).find(r => r.year === paperYear && r.paper === paperKey);
        if (ref) paperPlaylist.push({ q, num: ref.num });
      });
      paperPlaylist.sort((a, b) => a.num - b.num);
      if (paperQNum !== null) {
        currentPlaylistIdx = paperPlaylist.findIndex(item => item.num === paperQNum);
      }
    }
  }

  // Local Star Storage (shared with index app.js)
  function getStarredSet() {
    try {
      const raw = localStorage.getItem(STAR_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(arr) ? arr : []);
    } catch (e) {
      return new Set();
    }
  }

  function updateStarButtonUI() {
    if (!btnViewerStar) return;
    if (!currentStarKey) {
      btnViewerStar.style.display = 'none';
      return;
    }
    btnViewerStar.style.display = 'inline-flex';
    const starred = getStarredSet().has(currentStarKey);
    btnViewerStar.classList.toggle('starred', starred);
    btnViewerStar.textContent = starred ? '★' : '☆';
  }

  function toggleCurrentStar() {
    if (!currentStarKey) return;
    const set = getStarredSet();
    let active;
    if (set.has(currentStarKey)) {
      set.delete(currentStarKey);
      active = false;
    } else {
      set.add(currentStarKey);
      active = true;
    }
    try {
      localStorage.setItem(STAR_KEY, JSON.stringify([...set]));
    } catch (e) {}
    updateStarButtonUI();
    showToast(active ? '已标星待复盘' : '已取消标星');
  }

  // Binary / linear search for the last item with page <= targetPage
  function findActiveQuestion(pageNum) {
    if (allQuestions.length === 0) return { item: null, idx: -1 };
    let idx = 0;
    for (let i = 0; i < allQuestions.length; i++) {
      if (allQuestions[i].doc2_page <= pageNum) idx = i;
      else break;
    }
    return { item: allQuestions[idx], idx };
  }

  function findActiveLecture(pageNum) {
    if (allLectures.length === 0) return { item: null, idx: -1 };
    let idx = 0;
    for (let i = 0; i < allLectures.length; i++) {
      if (allLectures[i].doc1_page <= pageNum) idx = i;
      else break;
    }
    return { item: allLectures[idx], idx };
  }

  function replaceUrlState() {
    let url = `viewer.html?book=${currentBook}&page=${currentPage}&ref_book=${refBook}&ref_page=${refPage}&title=${encodeURIComponent(docTitle)}`;
    if (paperMode && paperYear && paperKey) {
      url += `&mode=paper&year=${paperYear}&paper=${paperKey}`;
      if (paperQNum !== null) url += `&qnum=${paperQNum}`;
    }
    try {
      window.history.replaceState({}, '', url);
    } catch (e) {}
  }

  // Sync topbar title, subtopic subtitle, shuttle target, star button, and prev/next item buttons
  function syncContextForPage(pageNum, isInitialLoad) {
    currentContextSubtitle = '';

    if (currentBook === 'exercise') {
      const { item: curQ, idx: qIdx } = findActiveQuestion(pageNum);
      if (curQ) {
        currentStarKey = 'q:' + curQ.code;

        if (paperPlaylist.length > 0) {
          const curItem = currentPlaylistIdx >= 0 ? paperPlaylist[currentPlaylistIdx] : null;
          if (!curItem || curItem.q.code !== curQ.code) {
            currentPlaylistIdx = paperPlaylist.findIndex(x => x.q.code === curQ.code);
          }
          if (currentPlaylistIdx >= 0) {
            paperQNum = paperPlaylist[currentPlaylistIdx].num;
            docTitle = `${paperYear}${PAPER_KEY_TO_CN[paperKey]}(${paperQNum}) ${curQ.title}`;
          } else {
            docTitle = `题${curQ.code} ${curQ.title}`;
          }
        } else if (!isInitialLoad || !docTitle) {
          docTitle = `题${curQ.code} ${curQ.title}`;
        }

        if (!isInitialLoad || !hasExplicitRef) {
          refBook = 'lecture';
          refPage = curQ.doc1_page || 1;
        }

        if (btnPrevItem && btnNextItem) {
          btnPrevItem.textContent = '‹ 上题';
          btnNextItem.textContent = '下题 ›';
          if (paperPlaylist.length > 0 && currentPlaylistIdx >= 0) {
            btnPrevItem.disabled = currentPlaylistIdx <= 0;
            btnNextItem.disabled = currentPlaylistIdx >= paperPlaylist.length - 1;
          } else {
            btnPrevItem.disabled = qIdx <= 0;
            btnNextItem.disabled = qIdx < 0 || qIdx >= allQuestions.length - 1;
          }
        }
      }
    } else {
      const { item: curLec, idx: lecIdx } = findActiveLecture(pageNum);
      if (curLec) {
        currentStarKey = 'l:' + curLec.id;

        // Find current subtopic / toc heading inside this lecture
        let curSub = null;
        if (Array.isArray(curLec.subtopics) && curLec.subtopics.length > 0) {
          curLec.subtopics.forEach(s => {
            if (s.doc1_page <= pageNum) curSub = s;
          });
        }
        let tocLabel = '';
        if (Array.isArray(curLec.doc1_toc) && curLec.doc1_toc.length > 0) {
          curLec.doc1_toc.forEach(([t, p]) => {
            if (p <= pageNum) tocLabel = t;
          });
        }
        currentContextSubtitle = tocLabel || (curSub ? curSub.title : '');

        if (!isInitialLoad || !docTitle) {
          docTitle = `${curLec.code} ${curLec.title}`;
        }
        if (!isInitialLoad || !hasExplicitRef) {
          refBook = 'exercise';
          refPage = (curSub && curSub.doc2_page) || curLec.doc2_page || 1;
        }

        if (btnPrevItem && btnNextItem) {
          btnPrevItem.textContent = '‹ 上讲';
          btnNextItem.textContent = '下讲 ›';
          btnPrevItem.disabled = lecIdx <= 0;
          btnNextItem.disabled = lecIdx < 0 || lecIdx >= allLectures.length - 1;
        }
      }
    }

    updateStarButtonUI();
    updateHeader();
    updateShuttleCapsule();
    replaceUrlState();
  }

  function stepItem(delta) {
    if (currentBook === 'exercise') {
      if (paperPlaylist.length > 0 && currentPlaylistIdx >= 0) {
        const nextIdx = currentPlaylistIdx + delta;
        if (nextIdx < 0 || nextIdx >= paperPlaylist.length) return;
        currentPlaylistIdx = nextIdx;
        paperQNum = paperPlaylist[nextIdx].num;
        goToPage(paperPlaylist[nextIdx].q.doc2_page);
        return;
      }
      const { idx } = findActiveQuestion(currentPage);
      if (idx < 0) return;
      // Skip questions sharing exact same page if moving forward/backward when possible
      let nextIdx = idx + delta;
      while (nextIdx >= 0 && nextIdx < allQuestions.length && allQuestions[nextIdx].doc2_page === currentPage) {
        nextIdx += delta;
      }
      if (nextIdx < 0 || nextIdx >= allQuestions.length) return;
      goToPage(allQuestions[nextIdx].doc2_page);
    } else {
      const { idx } = findActiveLecture(currentPage);
      if (idx < 0) return;
      const nextIdx = idx + delta;
      if (nextIdx < 0 || nextIdx >= allLectures.length) return;
      goToPage(allLectures[nextIdx].doc1_page);
    }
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
    initIndexData();
    bindEvents();
    checkInAppBrowser();
    updateModeDisplay();
    updateSwipeLockUI();
    updateZoomLabel();
    syncContextForPage(currentPage, true);

    if (viewMode === 'native') {
      renderNativeMode(true);
    } else {
      await loadDocument(currentBook, currentPage, true);
    }
  }

  function getKnownPdfBytes(bookKey) {
    if (data && data.summary) {
      if (bookKey === 'lecture' && data.summary.doc1_bytes) return data.summary.doc1_bytes;
      if (bookKey === 'exercise' && data.summary.doc2_bytes) return data.summary.doc2_bytes;
    }
    return defaultPdfBytes[bookKey] || 0;
  }

  function formatBytesCompact(bytes) {
    if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(2)}MB`;
    return `${Math.max(1, Math.round(bytes / 1024))}KB`;
  }

  function createRangeTransport(url, length, onStatsUpdate, onFatalMismatch) {
    if (!window.pdfjsLib || !pdfjsLib.PDFDataRangeTransport) return null;

    class CachedRangeTransport extends pdfjsLib.PDFDataRangeTransport {
      constructor(targetUrl, totalLen, statsCb, fatalCb) {
        super(totalLen, null);
        this.absUrl = new URL(targetUrl, window.location.href).href;
        this.onStatsUpdate = statsCb;
        this.onFatalMismatch = fatalCb;
        this.netBytes = 0;
        this.cacheBytes = 0;
        this.netReqs = 0;
        this.cacheReqs = 0;
        this._aborted = false;
        this._controllers = new Set();
        this._fullBuffer = null;
        this._fullBufferPromise = null;
      }

      getStats() {
        return {
          netBytes: this.netBytes,
          cacheBytes: this.cacheBytes,
          netReqs: this.netReqs,
          cacheReqs: this.cacheReqs
        };
      }

      async _openCache() {
        try {
          if (window.caches && typeof window.caches.open === 'function') {
            return await window.caches.open(CHUNK_CACHE_NAME);
          }
        } catch (e) {}
        return null;
      }

      _triggerFatal(err) {
        if (this._aborted) return;
        this.abort();
        if (this.onFatalMismatch) this.onFatalMismatch(err);
      }

      requestDataRange(begin, end) {
        this._handleRange(begin, end).catch(err => {
          if (!this._aborted && (!err || err.name !== 'AbortError')) {
            this._triggerFatal(err);
          }
        });
      }

      async _handleRange(begin, end) {
        if (this._aborted) return;
        const clampedEnd = Math.min(end, this.length);
        if (clampedEnd <= begin) return;

        if (this._fullBuffer) {
          this.onDataRange(begin, new Uint8Array(this._fullBuffer.subarray(begin, clampedEnd)));
          return;
        }
        if (this._fullBufferPromise) {
          const full = await this._fullBufferPromise;
          if (!this._aborted) {
            this.onDataRange(begin, new Uint8Array(full.subarray(begin, clampedEnd)));
          }
          return;
        }

        const cacheKey = `${this.absUrl}?len=${this.length}&r=${begin}-${clampedEnd}`;
        const cache = await this._openCache();
        if (cache) {
          try {
            const cachedResp = await cache.match(cacheKey);
            if (cachedResp) {
              const buf = await cachedResp.arrayBuffer();
              if (this._aborted) return;
              this.cacheBytes += buf.byteLength;
              this.cacheReqs++;
              this.onDataRange(begin, new Uint8Array(buf));
              if (this.onStatsUpdate) this.onStatsUpdate(this.getStats());
              return;
            }
          } catch (e) {}
        }

        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        if (ctrl) this._controllers.add(ctrl);

        try {
          const resp = await fetch(this.absUrl, {
            headers: { Range: `bytes=${begin}-${clampedEnd - 1}` },
            signal: ctrl ? ctrl.signal : undefined
          });
          if (this._aborted) return;

          if (resp.status === 206) {
            const cr = resp.headers.get('Content-Range') || '';
            const totalMatch = cr.match(/\/(\d+)$/);
            if (totalMatch && parseInt(totalMatch[1], 10) !== this.length) {
              if (window.caches) {
                window.caches.delete(CHUNK_CACHE_NAME).catch(() => {});
              }
              this._triggerFatal(new Error('PDF length mismatch'));
              return;
            }

            const buf = await resp.arrayBuffer();
            if (this._aborted) return;

            if (cache && buf.byteLength === (clampedEnd - begin)) {
              const copyForCache = buf.slice(0);
              cache.put(cacheKey, new Response(copyForCache, {
                status: 200,
                headers: { 'Content-Type': 'application/octet-stream' }
              })).catch(() => {});
            }

            this.netBytes += buf.byteLength;
            this.netReqs++;
            this.onDataRange(begin, new Uint8Array(buf));
            if (this.onStatsUpdate) this.onStatsUpdate(this.getStats());
            return;
          }

          if (resp.status === 200) {
            if (!this._fullBufferPromise) {
              this._fullBufferPromise = resp.arrayBuffer().then(ab => {
                this._fullBuffer = new Uint8Array(ab);
                this.netBytes += ab.byteLength;
                this.netReqs++;
                return this._fullBuffer;
              });
            } else if (resp.body && typeof resp.body.cancel === 'function') {
              resp.body.cancel().catch(() => {});
            }
            const full = await this._fullBufferPromise;
            if (this._aborted) return;
            this.onDataRange(begin, new Uint8Array(full.subarray(begin, clampedEnd)));
            if (this.onStatsUpdate) this.onStatsUpdate(this.getStats());
            return;
          }

          throw new Error(`Unexpected HTTP status ${resp.status}`);
        } finally {
          if (ctrl) this._controllers.delete(ctrl);
        }
      }

      abort() {
        this._aborted = true;
        this._controllers.forEach(ctrl => {
          try { ctrl.abort(); } catch (e) {}
        });
        this._controllers.clear();
      }
    }

    return new CachedRangeTransport(url, length, onStatsUpdate, onFatalMismatch);
  }

  async function loadDocument(bookKey, targetPage, isInitialLoad = false) {
    showLoading(true, '正在按需加载当前页...');
    if (progressBar) progressBar.style.width = '10%';
    if (loadingHint) loadingHint.textContent = '仅拉取当前页与共享字体分片，自动本地缓存';
    startSlowTimer();

    const knownBytes = getKnownPdfBytes(bookKey);
    const isFreshLoad = !pdfDocs[bookKey];
    let activeTransport = pdfTransports[bookKey];

    try {
      if (!window.pdfjsLib) {
        throw new Error('PDF.js 未正确加载');
      }

      if (!pdfDocs[bookKey]) {
        const canUseCustomRange =
          (location.protocol === 'http:' || location.protocol === 'https:') &&
          typeof window.fetch === 'function' &&
          Boolean(pdfjsLib.PDFDataRangeTransport) &&
          knownBytes > CHUNK_SIZE * 2;

        if (canUseCustomRange) {
          let loadingTask = null;
          try {
            let fatalErr = null;
            const transport = createRangeTransport(
              pdfPaths[bookKey],
              knownBytes,
              (stats) => {
                const loadedTotal = stats.netBytes + stats.cacheBytes;
                const pct = Math.min(95, Math.max(12, Math.round((loadedTotal / 1600000) * 100)));
                if (progressBar) progressBar.style.width = pct + '%';
                if (loadingText) {
                  if (stats.netBytes === 0 && stats.cacheBytes > 0) {
                    loadingText.textContent = `命中本地缓存 ${formatBytesCompact(stats.cacheBytes)}...`;
                  } else {
                    loadingText.textContent = `按需加载中 · 网络 ${formatBytesCompact(stats.netBytes)} / 整本 ${(knownBytes / 1048576).toFixed(1)}MB`;
                  }
                }
              },
              (err) => {
                fatalErr = err;
                if (loadingTask) loadingTask.destroy().catch(() => {});
              }
            );

            loadingTask = pdfjsLib.getDocument({
              range: transport,
              length: knownBytes,
              rangeChunkSize: CHUNK_SIZE,
              disableRange: false,
              disableStream: true,
              disableAutoFetch: true,
              cMapPacked: true
            });

            const doc = await loadingTask.promise;
            if (fatalErr) throw fatalErr;
            pdfDocs[bookKey] = doc;
            pdfTransports[bookKey] = transport;
            activeTransport = transport;
          } catch (rangeErr) {
            console.warn('CachedRangeTransport failed, falling back to URL Range:', rangeErr);
            pdfDocs[bookKey] = null;
            pdfTransports[bookKey] = null;
          }
        }

        if (!pdfDocs[bookKey]) {
          const fallbackTask = pdfjsLib.getDocument({
            url: pdfPaths[bookKey],
            cMapPacked: true,
            disableRange: false,
            disableStream: true,
            disableAutoFetch: true,
            rangeChunkSize: CHUNK_SIZE
          });

          fallbackTask.onProgress = function (progress) {
            if (progress.total > 0) {
              const percent = Math.min(100, Math.round((progress.loaded / progress.total) * 100));
              if (loadingText) loadingText.textContent = `缓冲中 ${percent}% (${formatBytesCompact(progress.loaded)}/${formatBytesCompact(progress.total)})`;
              if (progressBar) progressBar.style.width = percent + '%';
            } else if (progress.loaded > 0) {
              if (loadingText) loadingText.textContent = `已缓冲 ${formatBytesCompact(progress.loaded)}...`;
            }
          };

          pdfDocs[bookKey] = await fallbackTask.promise;
        }
      }

      currentPdfDoc = pdfDocs[bookKey];
      totalPages = currentPdfDoc.numPages;

      totalPagesEl.textContent = `/ ${totalPages}`;
      currentPage = Math.max(1, Math.min(targetPage, totalPages));
      syncContextForPage(currentPage, isInitialLoad);
      clearSlowTimer();
      recordVisit();
      await renderPage(currentPage, true);

      if (isFreshLoad && activeTransport) {
        const stats = activeTransport.getStats();
        if (stats.netBytes === 0 && stats.cacheBytes > 0) {
          showToast('本地缓存秒开');
        } else if (stats.netBytes > 0 && stats.netBytes < knownBytes * 0.5) {
          showToast(`按需加载 ${formatBytesCompact(stats.netBytes)}（免下整本 ${(knownBytes / 1048576).toFixed(1)}MB）`);
        }
      }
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

    let pageFetchHintTimer = null;
    if (loadingOverlay && loadingOverlay.style.display === 'none') {
      pageFetchHintTimer = setTimeout(() => {
        if (isRendering) {
          showLoading(true, `正在按需加载第 ${pageNum} 页...`);
          if (progressBar) progressBar.style.width = '65%';
          if (loadingHint) loadingHint.textContent = '仅拉取当前页分片，稍候片刻';
        }
      }, 180);
    }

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
      const subSuffix = currentContextSubtitle ? ` · ${currentContextSubtitle}` : '';
      pageInfoEl.textContent = `第 ${pageNum} / ${totalPages} 页${subSuffix}`;

      if (btnNativeOpen) {
        btnNativeOpen.href = `${pdfPaths[currentBook]}#page=${pageNum}`;
      }

      if (resetScroll && viewportContainer) {
        viewportContainer.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      }
    } catch (e) {
      console.error('Render error:', e);
    } finally {
      clearTimeout(pageFetchHintTimer);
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

  function renderNativeMode(preserveRef = false) {
    showLoading(false);
    if (canvasStage) canvasStage.style.display = 'none';
    if (zoomGroup) zoomGroup.style.display = 'none';
    if (nativeFrame) {
      nativeFrame.style.display = 'block';
      nativeFrame.src = `${pdfPaths[currentBook]}#page=${currentPage}`;
    }

    totalPages = currentBook === 'lecture' ? (data && data.summary ? data.summary.doc1_total_pages : 1105) : (data && data.summary ? data.summary.doc2_total_pages : 1524);
    totalPagesEl.textContent = `/ ${totalPages}`;
    pageInput.value = currentPage;
    syncContextForPage(currentPage, preserveRef);
    recordVisit();

    const subSuffix = currentContextSubtitle ? ` · ${currentContextSubtitle}` : '';
    pageInfoEl.textContent = `第 ${currentPage} 页 · 原生${subSuffix}`;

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
      loadDocument(currentBook, currentPage, false);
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
      capsuleText.textContent = `跳转真题 P${refPage}`;
    } else {
      capsuleText.textContent = `跳转讲义 P${refPage}`;
    }
  }

  async function switchShuttle() {
    const newBook = refBook;
    const newPage = refPage;
    refBook = currentBook;
    refPage = currentPage;
    currentBook = newBook;
    currentPage = newPage;
    docTitle = '';

    replaceUrlState();

    if (viewMode === 'native') {
      renderNativeMode(true);
    } else {
      currentScale = 1.0;
      updateZoomLabel();
      await loadDocument(currentBook, currentPage, true);
    }
  }

  function goToPage(pageNum) {
    const target = Math.max(1, Math.min(pageNum, totalPages));
    if (target === currentPage && viewMode === 'canvas') return;
    currentPage = target;
    syncContextForPage(currentPage, false);
    if (viewMode === 'native') {
      renderNativeMode(false);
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
    if (btnViewerStar) btnViewerStar.addEventListener('click', toggleCurrentStar);
    if (btnPrevItem) btnPrevItem.addEventListener('click', () => stepItem(-1));
    if (btnNextItem) btnNextItem.addEventListener('click', () => stepItem(1));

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
