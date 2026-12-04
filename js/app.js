/**
 * Maki Math · 考研数学资料搜索引擎 (v5.0 Minimalist Edition)
 * 学科章节分块导航 × 真题三元组精准检索引擎
 */

(function () {
  'use strict';

  const PAPER_CN_TO_KEY = {
    '数一': 'math1', '数1': 'math1', '数学一': 'math1',
    '数二': 'math2', '数2': 'math2', '数学二': 'math2',
    '数三': 'math3', '数3': 'math3', '数学三': 'math3'
  };

  const PAPER_KEY_TO_CN = {
    math1: '数一',
    math2: '数二',
    math3: '数三'
  };

  // Safe Pinyin Acronym Map
  const PINYIN_MAP = {
    hn: ['海涅'], haine: ['海涅'],
    tl: ['泰勒'], taile: ['泰勒'], tailuo: ['泰勒'],
    lbd: ['洛必达'], luobida: ['洛必达'],
    zdz: ['最值'],
    jz: ['极值', '矩阵'],
    wxs: ['无穷小'], djwxs: ['等价无穷小'],
    dy: ['导数'], wf: ['微分'],
    zzdl: ['中值定理'], le: ['罗尔'], lagr: ['拉格朗日'], kx: ['柯西'],
    bdjf: ['不定积分'], djf: ['定积分'],
    erjf: ['二重积分'], sanjf: ['三重积分'],
    qxjf: ['曲线积分'], qmjf: ['曲面积分'],
    gs: ['高斯'], stks: ['斯托克斯'],
    wfx: ['微分方程'], wffc: ['微分方程'],
    js: ['级数'], mjs: ['幂级数'], fly: ['傅里叶'],
    hls: ['行列式'], xl: ['向量'], xxz: ['线性方程组'],
    tz: ['特征值'], tzz: ['特征值'],
    xs: ['相似'], sst: ['实对称'], ecx: ['二次型'], zd: ['正定'],
    gl: ['概率'], sz: ['数字特征'], sztz: ['数字特征'],
    cs: ['参数估计'], csgj: ['参数估计'], zdlr: ['最大似然']
  };

  const SUN_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>';
  const MOON_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';

  // Global App State
  const state = {
    activeSubject: 'all',     // 'all' | 'gaoshu' | 'xiandai' | 'gailv' | 'guide'
    activeSection: 'all',     // 'all' | section.id
    viewPerspective: 'all',   // 'all' | 'lecture' | 'exercise'
    examFilter: 'all',        // 'all' | 'math1' | 'math2' | 'math3'
    tagFilter: 'all',         // 'all' | 'top_diff' | 'key' | 'zero' | 'math1_only'
    searchQuery: '',
    data: window.MAKI_MATH_DATA || null,
    expandedLectures: new Set(),
    collapsedLectures: new Set()
  };

  // DOM Elements
  const searchInput = document.getElementById('search-input');
  const searchClear = document.getElementById('search-clear');
  const themeToggle = document.getElementById('theme-toggle');
  const quickLocatorToggle = document.getElementById('quick-locator-toggle');
  const examLocatorBar = document.getElementById('exam-locator-bar');
  const locYear = document.getElementById('loc-year');
  const locPaper = document.getElementById('loc-paper');
  const locNum = document.getElementById('loc-num');
  const locGo = document.getElementById('loc-go');

  const subjectTabsEl = document.getElementById('subject-tabs');
  const sectionBlocksArea = document.getElementById('section-blocks-area');

  const viewChips = document.querySelectorAll('.chip-view');
  const examSelect = document.getElementById('exam-select');
  const examChips = document.querySelectorAll('.chip-exam');
  const filterToggleBtn = document.getElementById('filter-toggle-btn');
  const filterDot = document.getElementById('filter-dot');
  const tagFilterDrawer = document.getElementById('tag-filter-drawer');
  const tagChips = document.querySelectorAll('.chip-tag');
  const hotTags = document.querySelectorAll('.hot-tag');
  const contentArea = document.getElementById('content-area');
  const searchResultsArea = document.getElementById('search-results');
  const statusBanner = document.getElementById('status-banner');
  const recentSection = document.getElementById('recent-section');
  const recentFlow = document.getElementById('recent-flow');
  const recentClearBtn = document.getElementById('recent-clear');

  // Utilities
  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function highlightText(text, terms) {
    let safe = escapeHtml(text);
    if (!terms || terms.length === 0) return safe;
    const unique = [...new Set(terms.filter(t => t && t.length >= 1))].sort((a, b) => b.length - a.length);
    if (unique.length === 0) return safe;
    const escapedTerms = unique.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    try {
      const re = new RegExp(`(${escapedTerms.join('|')})`, 'gi');
      safe = safe.replace(re, '<mark class="search-hl">$1</mark>');
    } catch (e) {}
    return safe;
  }

  // 1. Recent History Management
  const RECENT_KEY = 'maki_math_recent_history';

  function getRecentHistory() {
    try {
      const raw = localStorage.getItem(RECENT_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  }

  function addRecentHistory(item) {
    let history = getRecentHistory();
    history = history.filter(h => h.url !== item.url && h.title !== item.title);
    history.unshift(item);
    if (history.length > 8) history = history.slice(0, 8);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(history));
    } catch (e) {}
    renderRecentSection();
  }

  function clearRecentHistory() {
    try {
      localStorage.removeItem(RECENT_KEY);
    } catch (e) {}
    renderRecentSection();
  }

  function renderRecentSection() {
    if (!recentSection || !recentFlow) return;
    const history = getRecentHistory();
    if (history.length === 0) {
      recentSection.style.display = 'none';
      return;
    }
    recentSection.style.display = 'flex';
    recentFlow.innerHTML = history.map(h => `
      <a class="recent-chip" href="${h.url}" title="${escapeHtml(h.title)}">
        <span>${h.type === 'lecture' ? '讲义' : '真题'}</span>
        <span>${escapeHtml(h.title)}</span>
        <span style="color:var(--text-muted);font-size:10px;">P${h.page}</span>
      </a>
    `).join('');
  }

  // 2. In-App Browser Notice (Only inside WeChat/QQ)
  function checkInAppBrowser() {
    const ua = navigator.userAgent.toLowerCase();
    const isWeChat = ua.includes('micromessenger');
    const isQQ = ua.includes('qq/') && !ua.includes('mqqbrowser');
    if (isWeChat || isQQ) {
      if (statusBanner) {
        statusBanner.style.display = 'block';
        statusBanner.textContent = '微信/QQ 内大文件在线解析受限，如遇白屏请点击右上角【···】选择【在浏览器打开】。';
      }
    }
  }

  // 3. Theme Management
  function initTheme() {
    const saved = localStorage.getItem('maki_theme');
    if (saved === 'dark' || (!saved && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
      document.body.classList.add('dark-theme');
      document.body.classList.remove('light-theme');
      updateThemeIcon(true);
    } else {
      document.body.classList.remove('dark-theme');
      document.body.classList.add('light-theme');
      updateThemeIcon(false);
    }
  }

  function toggleTheme() {
    const isDark = document.body.classList.toggle('dark-theme');
    document.body.classList.toggle('light-theme', !isDark);
    localStorage.setItem('maki_theme', isDark ? 'dark' : 'light');
    updateThemeIcon(isDark);
  }

  function updateThemeIcon(isDark) {
    if (themeToggle) themeToggle.innerHTML = isDark ? SUN_SVG : MOON_SVG;
  }

  // 4. Structured Precision Query Parser (零串题核心解析器)
  function parseQuery(rawInput) {
    const raw = (rawInput || '').trim();
    let rest = raw.toLowerCase();

    let year = null;
    let paper = null;    // 'math1' | 'math2' | 'math3'
    let qNum = null;     // integer question number in exam paper (1..26)
    let lecNum = null;   // L10 / 第10讲
    let dotCode = null;  // 5.5 / 3.2

    rest = rest.replace(/[（\(]/g, ' (').replace(/[）\)]/g, ') ');
    rest = rest.replace(/[・·,，、]/g, ' ');

    // 4.1 Lecture code: L10 / 第10讲
    const mLec = rest.match(/(?:^|\s)(?:l(\d{1,2})|第(\d{1,2})讲)(?=\s|$|[^\d])/i);
    if (mLec) {
      lecNum = parseInt(mLec[1] || mLec[2], 10);
      rest = rest.replace(mLec[0], ' ');
    }

    // 4.2 Dot code: 题5.5 / 5.5 / 40.2
    const mDot = rest.match(/(?:^|\s)题?\s*(\d{1,2}\.\d{1,2})(?=\s|$)/);
    if (mDot) {
      dotCode = mDot[1];
      rest = rest.replace(mDot[0], ' ');
    }

    // 4.3 Year (4-digit or 2-digit before 年/数)
    const mYear4 = rest.match(/(19\d{2}|20[0-2]\d)\s*年?/);
    if (mYear4) {
      year = parseInt(mYear4[1], 10);
      rest = rest.replace(mYear4[0], ' ');
    } else {
      const mYear2 = rest.match(/(?:^|\s)([012]\d)\s*年?(?=\s*数[一二三123])/);
      if (mYear2) {
        year = 2000 + parseInt(mYear2[1], 10);
        rest = rest.replace(mYear2[0], ' ');
      }
    }

    // 4.4 Paper: 数学一/数一/数1
    const mPaper = rest.match(/数学?[一二三123]/);
    if (mPaper) {
      paper = PAPER_CN_TO_KEY[mPaper[0]] || null;
      rest = rest.replace(mPaper[0], ' ');
    }

    // 4.5 Exam question number
    const mExplicitNum = rest.match(/(?:第|选|选择题|填|填空题|解|解答题|大题|题)\s*\(?(\d{1,2})\)?\s*题?/);
    if (mExplicitNum) {
      qNum = parseInt(mExplicitNum[1], 10);
      rest = rest.replace(mExplicitNum[0], ' ');
    } else if (year !== null || paper !== null) {
      const mBareNum = rest.match(/(?:^|\s)\(?(\d{1,2})\)?(?=\s|$)/);
      if (mBareNum) {
        qNum = parseInt(mBareNum[1], 10);
        rest = rest.replace(mBareNum[0], ' ');
      }
    }

    rest = rest.replace(/[\(\)（）\s]+/g, ' ').trim();
    const rawTokens = rest ? rest.split(/\s+/).filter(Boolean) : [];

    const keywordGroups = rawTokens.map(tok => {
      if (/^[a-z]+$/.test(tok) && PINYIN_MAP[tok]) {
        return [tok, ...PINYIN_MAP[tok]];
      }
      return [tok];
    });

    const highlightTerms = [];
    keywordGroups.forEach(g => g.forEach(t => { if (t.length >= 1) highlightTerms.push(t); }));
    if (year) highlightTerms.push(String(year));
    if (paper) highlightTerms.push(PAPER_KEY_TO_CN[paper]);
    if (dotCode) highlightTerms.push(dotCode);

    return {
      raw,
      year,
      paper,
      qNum,
      lecNum,
      dotCode,
      keywordGroups,
      highlightTerms,
      hasExamStructured: year !== null || paper !== null || qNum !== null
    };
  }

  function matchesKeywordGroups(blobLower, keywordGroups) {
    if (!keywordGroups || keywordGroups.length === 0) return true;
    return keywordGroups.every(group => group.some(term => blobLower.includes(term)));
  }

  // 5. Render Primary Underline Subject Tabs (No Emojis)
  function renderSubjectTabs() {
    if (!subjectTabsEl || !state.data || !state.data.subjects) return;
    const subjects = state.data.subjects;
    const totalLectures = state.data.lectures.length;
    const totalQuestions = state.data.questions.length;

    let html = `
      <button type="button" class="subject-tab ${state.activeSubject === 'all' ? 'active' : ''}" data-subject="all">
        <span>全部</span>
        <span class="subject-tab-count">${state.viewPerspective === 'exercise' ? totalQuestions : totalLectures}</span>
      </button>
    `;

    subjects.forEach(subj => {
      const isMath2Muted = state.examFilter === 'math2' && subj.id === 'gailv';
      const countText = state.viewPerspective === 'exercise' ? subj.question_count : subj.lecture_count;

      html += `
        <button type="button" class="subject-tab ${state.activeSubject === subj.id ? 'active' : ''} ${isMath2Muted ? 'math2-muted' : ''}" data-subject="${subj.id}">
          <span>${escapeHtml(subj.name)}</span>
          <span class="subject-tab-count">${countText}</span>
        </button>
      `;
    });

    subjectTabsEl.innerHTML = html;

    subjectTabsEl.querySelectorAll('.subject-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        state.activeSubject = btn.dataset.subject;
        state.activeSection = 'all';
        state.expandedLectures.clear();
        state.collapsedLectures.clear();
        renderSubjectTabs();
        handleSearchOrFilter();
      });
    });
  }

  // 6. Render Secondary Section Blocks Grid
  function renderSectionBlocks() {
    if (!sectionBlocksArea || !state.data || !state.data.subjects) return;
    if (state.searchQuery) {
      sectionBlocksArea.style.display = 'none';
      return;
    }

    sectionBlocksArea.style.display = 'block';
    const subjects = state.data.subjects;
    const lectureMap = getLectureMap();

    const targetSubjects = state.activeSubject === 'all'
      ? subjects
      : subjects.filter(s => s.id === state.activeSubject);

    const blocks = [];
    targetSubjects.forEach(subj => {
      subj.sections.forEach(sec => {
        const secLecs = sec.lecture_ids.map(id => lectureMap[id]).filter(Boolean);
        const filteredLecs = secLecs.filter(l => matchFilters(l));
        const qCount = filteredLecs.reduce((sum, l) => sum + getFilteredQuestionsForLecture(l).length, 0);
        const allMath2Skip = secLecs.length > 0 && secLecs.every(l => l.is_math2_skip);
        blocks.push({
          subj,
          sec,
          lecCount: filteredLecs.length,
          qCount,
          allMath2Skip
        });
      });
    });

    const activeSubjectObj = subjects.find(s => s.id === state.activeSubject);
    const headerTitle = activeSubjectObj
      ? `${activeSubjectObj.name} · 章节分块`
      : '章节分块';

    let html = `
      <div class="section-blocks-header">
        <div class="section-blocks-title">${escapeHtml(headerTitle)}</div>
        ${state.activeSection !== 'all' ? `<button type="button" class="btn-section-reset" id="btn-section-reset">显示全部章节</button>` : ''}
      </div>
      <div class="section-blocks-grid">
    `;

    blocks.forEach(({ subj, sec, lecCount, qCount, allMath2Skip }) => {
      if (state.viewPerspective === 'exercise' && qCount === 0) return;
      const isActive = state.activeSection === sec.id;
      const isMath2SkipBlock = state.examFilter === 'math2' && allMath2Skip;
      const firstId = sec.lecture_ids[0];
      const lastId = sec.lecture_ids[sec.lecture_ids.length - 1];
      const rangeLabel = firstId === lastId
        ? `L${String(firstId).padStart(2, '0')}`
        : `L${String(firstId).padStart(2, '0')}–${String(lastId).padStart(2, '0')}`;

      html += `
        <button type="button" class="section-block-card ${isActive ? 'active' : ''} ${isMath2SkipBlock ? 'math2-skip-block' : ''}" data-section="${sec.id}">
          <div class="block-top-meta">
            <span>${escapeHtml(subj.short)}</span>
            <span>${rangeLabel}</span>
          </div>
          <div class="block-title">${escapeHtml(sec.title)}</div>
          <div class="block-stats">
            <span>${lecCount} 讲</span>
            ${qCount > 0 ? `<span>· ${qCount} 题</span>` : `<span>· 导学</span>`}
            ${isMath2SkipBlock ? `<span>· 数二略</span>` : ''}
          </div>
        </button>
      `;
    });

    html += `</div>`;
    sectionBlocksArea.innerHTML = html;

    sectionBlocksArea.querySelectorAll('.section-block-card').forEach(card => {
      card.addEventListener('click', () => {
        const secId = card.dataset.section;
        state.activeSection = (state.activeSection === secId) ? 'all' : secId;
        state.expandedLectures.clear();
        state.collapsedLectures.clear();
        renderSectionBlocks();
        renderContent();
      });
    });

    const resetBtn = document.getElementById('btn-section-reset');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        state.activeSection = 'all';
        renderSectionBlocks();
        renderContent();
      });
    }
  }

  let _lectureMapCache = null;
  function getLectureMap() {
    if (_lectureMapCache) return _lectureMapCache;
    _lectureMapCache = {};
    if (state.data && state.data.lectures) {
      state.data.lectures.forEach(l => { _lectureMapCache[l.id] = l; });
    }
    return _lectureMapCache;
  }

  function getFilteredQuestionsForLecture(lec) {
    const qs = lec.questions || [];
    if (state.examFilter === 'all') return qs;
    return qs.filter(q => Array.isArray(q.papers) && q.papers.includes(state.examFilter));
  }

  // 7. Filter Dot State & Status Banner (Keep UI clean: no noisy banners on normal filter clicks)
  function updateFilterIndicator() {
    const hasTag = state.tagFilter !== 'all';
    if (filterDot) filterDot.classList.toggle('visible', hasTag);
    if (filterToggleBtn) filterToggleBtn.classList.toggle('has-active', hasTag);
  }

  function updateStatusBanner() {
    // Only kept for In-App Browser warning; regular mode stays ultra-clean
  }

  function handleSearchOrFilter() {
    if (state.searchQuery) {
      if (sectionBlocksArea) sectionBlocksArea.style.display = 'none';
      contentArea.style.display = 'none';
      searchResultsArea.style.display = 'block';
      renderSearchResults();
    } else {
      contentArea.style.display = 'block';
      searchResultsArea.style.display = 'none';
      renderSectionBlocks();
      renderContent();
    }
  }

  // 8. High-Precision Search Results Renderer
  function renderSearchResults() {
    const rawQuery = state.searchQuery.trim();
    if (!rawQuery) {
      handleSearchOrFilter();
      return;
    }

    const parsed = parseQuery(rawQuery);
    const lectures = state.data.lectures;
    const questions = state.data.questions;
    const lectureMap = getLectureMap();

    const effectivePaper = parsed.paper || (state.examFilter !== 'all' ? state.examFilter : null);

    const scoredQuestions = [];
    const exactHits = [];

    questions.forEach(q => {
      const lec = lectureMap[q.lecture_id] || {};
      const refs = Array.isArray(q.refs) ? q.refs : [];

      if (effectivePaper && !(Array.isArray(q.papers) && q.papers.includes(effectivePaper))) {
        return;
      }

      let matchedRef = null;
      if (parsed.hasExamStructured) {
        matchedRef = refs.find(r =>
          (parsed.year === null || r.year === parsed.year) &&
          (parsed.paper === null || r.paper === parsed.paper) &&
          (parsed.qNum === null || r.num === parsed.qNum)
        );
        if (!matchedRef) return;
      }

      if (parsed.lecNum !== null && q.lecture_id !== parsed.lecNum) {
        return;
      }

      let isExactCodeMatch = false;
      if (parsed.dotCode !== null) {
        if (q.code === parsed.dotCode) {
          isExactCodeMatch = true;
        } else if (q.subtopic_code !== parsed.dotCode) {
          return;
        }
      }

      const textBlob = `${q.code} ${q.title} ${q.keypoint || ''} ${q.subtopic_title || ''} ${lec.code || ''} ${lec.title || ''} ${lec.section_title || ''} ${lec.subject_name || ''}`.toLowerCase();
      if (!matchesKeywordGroups(textBlob, parsed.keywordGroups)) {
        return;
      }

      let score = 10;
      const isExactExamTuple = Boolean(matchedRef && parsed.year !== null && parsed.paper !== null && parsed.qNum !== null);
      if (isExactExamTuple) score += 1000;
      else if (matchedRef && parsed.year !== null && parsed.qNum !== null) score += 600;
      else if (matchedRef && parsed.year !== null && parsed.paper !== null) score += 300;
      else if (matchedRef) score += 150;

      if (isExactCodeMatch) score += 900;

      if (parsed.keywordGroups.length > 0) {
        const titleLower = (q.title || '').toLowerCase();
        parsed.keywordGroups.forEach(g => {
          if (g.some(t => titleLower.includes(t))) score += 80;
        });
      }

      const sortNum = matchedRef ? matchedRef.num : (refs[0] ? refs[0].num : 999);
      const sortYear = matchedRef ? matchedRef.year : (refs[0] ? refs[0].year : 0);

      const entry = { q, lec, matchedRef, score, sortNum, sortYear, isExact: isExactExamTuple || isExactCodeMatch };
      scoredQuestions.push(entry);
      if (entry.isExact) exactHits.push(entry);
    });

    scoredQuestions.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.sortYear !== a.sortYear) return b.sortYear - a.sortYear;
      return a.sortNum - b.sortNum;
    });

    const isPureExamLookup = parsed.hasExamStructured && parsed.keywordGroups.length === 0 && parsed.lecNum === null && parsed.dotCode === null;
    const matchedLectures = isPureExamLookup ? [] : lectures.filter(l => {
      if (parsed.lecNum !== null && l.id !== parsed.lecNum) return false;
      if (parsed.dotCode !== null) {
        const hasSub = (l.subtopics || []).some(s => s.code === parsed.dotCode);
        if (!hasSub && !l.code.endsWith(parsed.dotCode.split('.')[0].padStart(2, '0'))) return false;
      }
      const blob = `${l.code} 第${l.id}讲 ${l.title} ${l.summary || ''} ${l.subject_name || ''} ${l.section_title || ''}`.toLowerCase();
      return matchesKeywordGroups(blob, parsed.keywordGroups);
    });

    const matchedSubtopics = [];
    if (!isPureExamLookup) {
      lectures.forEach(l => {
        if (parsed.lecNum !== null && l.id !== parsed.lecNum) return;
        (l.subtopics || []).forEach(sub => {
          if (parsed.dotCode !== null && sub.code !== parsed.dotCode) return;
          const blob = `${sub.code} ${sub.title} ${sub.diff_reason || ''} ${l.code} ${l.title} ${l.section_title || ''}`.toLowerCase();
          if (matchesKeywordGroups(blob, parsed.keywordGroups)) {
            matchedSubtopics.push({ sub, lecture: l });
          }
        });
      });
    }

    let parsedHint = '';
    if (parsed.hasExamStructured) {
      const parts = [];
      if (parsed.year) parts.push(`${parsed.year}年`);
      if (parsed.paper) parts.push(PAPER_KEY_TO_CN[parsed.paper]);
      if (parsed.qNum) parts.push(`第${parsed.qNum}题`);
      parsedHint = `<span style="color:var(--accent);font-weight:600;">${parts.join(' · ')}</span> · `;
    }

    let html = `
      <div class="search-stats-bar">
        ${parsedHint}${scoredQuestions.length} 道真题 · ${matchedLectures.length} 个专题 · ${matchedSubtopics.length} 个考点
        ${effectivePaper ? `（${PAPER_KEY_TO_CN[effectivePaper]}）` : ''}
      </div>
    `;

    if (scoredQuestions.length === 0 && matchedLectures.length === 0 && matchedSubtopics.length === 0) {
      html += `
        <div class="empty-state">
          <div>未找到与 “${escapeHtml(state.searchQuery)}” 匹配的资料</div>
          <div style="font-size:12px;margin-top:6px;">
            可尝试：2015数一9、22数2 6、泰勒、二重积分、特征值、L40
          </div>
        </div>
      `;
      searchResultsArea.innerHTML = html;
      return;
    }

    // Exact Hit Spotlight
    if (exactHits.length > 0) {
      exactHits.slice(0, 3).forEach(({ q, lec, matchedRef }) => {
        const qJumpUrl = `viewer.html?book=exercise&page=${q.doc2_page}&ref_book=lecture&ref_page=${q.doc1_page}&title=${encodeURIComponent('题' + q.code + ' ' + q.title)}`;
        const lecJumpUrl = `viewer.html?book=lecture&page=${q.doc1_page}&ref_book=exercise&ref_page=${q.doc2_page}&title=${encodeURIComponent((q.subtopic_code || lec.code || '') + ' ' + (q.subtopic_title || lec.title || ''))}`;

        html += `
          <div class="exact-hit-banner">
            <div class="exact-hit-tag">精准命中 · 题${q.code}</div>
            <div class="breadcrumb-trail">
              <span>${escapeHtml(lec.subject_name || '')}</span>
              <span>/</span>
              <span>${escapeHtml(lec.section_title || '')}</span>
              <span>/</span>
              <span>${escapeHtml(lec.code || '')} ${escapeHtml(lec.title || '')}</span>
              ${q.subtopic_code ? `<span>/</span><span>${escapeHtml(q.subtopic_code)} ${escapeHtml(q.subtopic_title)}</span>` : ''}
            </div>
            <div class="exact-hit-title">${highlightText(q.title, parsed.highlightTerms)} <span class="q-stars">${q.stars || ''}</span></div>
            <div class="ref-pills-row">
              ${renderRefPills(q.refs, matchedRef)}
            </div>
            ${q.keypoint ? `<div class="q-keypoint">考点：${highlightText(q.keypoint, parsed.highlightTerms)}</div>` : ''}
            <div class="exact-hit-actions">
              <a class="btn-jump btn-primary-solid" href="${qJumpUrl}" title="${escapeHtml(q.exam + ' ' + q.title)}">
                真题精解 P${q.doc2_page}
              </a>
              <a class="btn-jump btn-secondary-ghost" href="${lecJumpUrl}" title="对应考点讲义">
                对应讲义 P${q.doc1_page}
              </a>
            </div>
          </div>
        `;
      });
    }

    const showLectures = state.viewPerspective === 'all' || state.viewPerspective === 'lecture';
    const showQuestions = state.viewPerspective === 'all' || state.viewPerspective === 'exercise';

    const questionsBlockHtml = (showQuestions && scoredQuestions.length > 0) ? renderSearchQuestionsBlock(scoredQuestions, parsed) : '';
    const lecturesBlockHtml = (showLectures && matchedLectures.length > 0) ? `
      <div class="search-category-block">
        <div class="search-cat-title">《大串讲》专题 (${matchedLectures.length})</div>
        <div class="lectures-list">
          ${matchedLectures.map(l => renderLectureCard(l)).join('')}
        </div>
      </div>
    ` : '';

    if (parsed.hasExamStructured || state.viewPerspective === 'exercise') {
      html += questionsBlockHtml + lecturesBlockHtml;
    } else {
      html += lecturesBlockHtml + questionsBlockHtml;
    }

    if (matchedSubtopics.length > 0) {
      html += `
        <div class="search-category-block">
          <div class="search-cat-title">细分考点 (${matchedSubtopics.length})</div>
          <div class="lecture-card" style="padding:4px 12px;">
      `;
      matchedSubtopics.slice(0, 20).forEach(({ sub, lecture }) => {
        const subLectureUrl = `viewer.html?book=lecture&page=${sub.doc1_page}&ref_book=exercise&ref_page=${sub.doc2_page}&title=${encodeURIComponent(sub.code + ' ' + sub.title)}`;
        const subExerciseUrl = `viewer.html?book=exercise&page=${sub.doc2_page}&ref_book=lecture&ref_page=${sub.doc1_page}&title=${encodeURIComponent(sub.code + ' ' + sub.title)}`;
        html += `
          <div style="padding:8px 0;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <div style="min-width:0;flex:1;">
              <div class="breadcrumb-trail">
                <span>${escapeHtml(lecture.subject_name || '')}</span>
                <span>/</span>
                <span>${escapeHtml(lecture.section_title || '')}</span>
                <span>/</span>
                <span>${escapeHtml(lecture.code)} ${escapeHtml(lecture.title)}</span>
              </div>
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:2px;">
                <span class="subtopic-code">${sub.code}</span>
                <span class="subtopic-title">${highlightText(sub.title, parsed.highlightTerms)}</span>
                ${sub.is_top_diff ? `<span class="badge badge-diff">难度 ${sub.diff_score}</span>` : ''}
              </div>
            </div>
            <div class="subtopic-jump-links">
              <a class="link-mini" href="${subLectureUrl}" title="讲义 ${escapeHtml(sub.title)}">讲义P${sub.doc1_page}</a>
              <a class="link-mini" href="${subExerciseUrl}" title="真题 ${escapeHtml(sub.title)}">真题P${sub.doc2_page}</a>
            </div>
          </div>
        `;
      });
      html += `</div></div>`;
    }

    searchResultsArea.innerHTML = html;
    bindCardDynamicEvents(searchResultsArea);
  }

  function renderRefPills(refs, matchedRef) {
    if (!refs || refs.length === 0) return '';
    return refs.map(r => {
      const isHit = matchedRef && r.year === matchedRef.year && r.paper === matchedRef.paper && r.num === matchedRef.num;
      return `<span class="ref-pill ${isHit ? 'ref-matched' : ''}">${r.year}·${r.paper_cn}·(${r.num})</span>`;
    }).join('');
  }

  function renderSearchQuestionsBlock(scoredQuestions, parsed) {
    let html = `
      <div class="search-category-block">
        <div class="search-cat-title">《真题分类精解》 (${scoredQuestions.length})</div>
        <div class="questions-list">
    `;

    scoredQuestions.slice(0, 50).forEach(({ q, lec, matchedRef }) => {
      const qJumpUrl = `viewer.html?book=exercise&page=${q.doc2_page}&ref_book=lecture&ref_page=${q.doc1_page}&title=${encodeURIComponent('题' + q.code + ' ' + q.title)}`;
      const lecJumpUrl = `viewer.html?book=lecture&page=${q.doc1_page}&ref_book=exercise&ref_page=${q.doc2_page}&title=${encodeURIComponent((q.subtopic_code || lec.code || '') + ' ' + (q.subtopic_title || lec.title || ''))}`;

      html += `
        <div class="q-item">
          <div class="q-item-info">
            <div class="breadcrumb-trail">
              <span>${escapeHtml(lec.subject_name || '')}</span>
              <span>/</span>
              <span>${escapeHtml(lec.section_title || '')}</span>
              <span>/</span>
              <span>${escapeHtml(lec.code || '')} ${escapeHtml(q.subtopic_title || lec.title || '')}</span>
            </div>
            <div class="q-item-header" style="margin-top:2px;">
              <span class="q-code">题${q.code}</span>
              <span class="q-title" style="white-space:normal;">${highlightText(q.title, parsed.highlightTerms)}</span>
              <span class="q-stars">${q.stars || ''}</span>
            </div>
            <div class="ref-pills-row">${renderRefPills(q.refs, matchedRef)}</div>
            ${q.keypoint ? `<div class="q-keypoint">${highlightText(q.keypoint, parsed.highlightTerms)}</div>` : ''}
          </div>
          <div class="q-item-actions">
            <a class="btn-item-primary" href="${qJumpUrl}" title="${escapeHtml(q.exam + ' ' + q.title)}">真题 P${q.doc2_page}</a>
            <a class="btn-item-ghost" href="${lecJumpUrl}" title="对应考点讲义 P${q.doc1_page}">讲义 P${q.doc1_page}</a>
          </div>
        </div>
      `;
    });

    if (scoredQuestions.length > 50) {
      html += `<div style="font-size:11px;color:var(--text-muted);text-align:center;padding:8px 0;">已展示前 50 道，可补充年份或题号精准定位</div>`;
    }
    html += `</div></div>`;
    return html;
  }

  // 9. Regular Browsing Mode Grouped by Subject -> Section Blocks -> Lectures
  function renderContent() {
    const subjects = state.data.subjects || [];
    const lectureMap = getLectureMap();

    const targetSubjects = state.activeSubject === 'all'
      ? subjects
      : subjects.filter(s => s.id === state.activeSubject);

    let html = '';
    let renderedLectureCount = 0;

    const visibleGroups = [];
    targetSubjects.forEach(subj => {
      subj.sections.forEach(sec => {
        if (state.activeSection !== 'all' && sec.id !== state.activeSection) return;
        const secLecs = sec.lecture_ids.map(id => lectureMap[id]).filter(Boolean);
        const filteredLecs = secLecs.filter(l => matchFilters(l));
        if (filteredLecs.length === 0) return;
        visibleGroups.push({ subj, sec, filteredLecs });
        renderedLectureCount += filteredLecs.length;
      });
    });

    const autoExpandLimit = renderedLectureCount <= 10 ? 999 : 2;
    let cardSeq = 0;

    visibleGroups.forEach(({ subj, sec, filteredLecs }) => {
      const secQCount = filteredLecs.reduce((sum, l) => sum + getFilteredQuestionsForLecture(l).length, 0);
      const badgeText = state.viewPerspective === 'exercise'
        ? `${filteredLecs.length} 讲 · ${secQCount} 题`
        : `${filteredLecs.length} 讲 · ${secQCount} 题`;

      html += `
        <div class="part-group" id="sec-${sec.id}">
          <div class="section-group-header">
            <div class="section-group-title">
              <span>${escapeHtml(sec.title)}</span>
              <span class="section-group-sub">${escapeHtml(subj.short)}</span>
            </div>
            <div class="part-badge">${badgeText}</div>
          </div>
          <div class="part-lectures-list">
            ${filteredLecs.map(l => {
              cardSeq++;
              const defaultOpenInExercise = state.viewPerspective === 'exercise' && cardSeq <= autoExpandLimit;
              return renderLectureCard(l, defaultOpenInExercise);
            }).join('')}
          </div>
        </div>
      `;
    });

    if (!html) {
      html = `
        <div class="empty-state">
          <div>当前筛选条件下无对应资料</div>
        </div>
      `;
    }

    contentArea.innerHTML = html;
    bindCardDynamicEvents(contentArea);
  }

  function matchFilters(lec) {
    const filteredQs = getFilteredQuestionsForLecture(lec);
    if (state.viewPerspective === 'exercise' && filteredQs.length === 0) return false;

    if (state.tagFilter === 'top_diff' && !lec.has_top_diff) return false;
    if (state.tagFilter === 'key' && lec.tag !== '重点讲') return false;
    if (state.tagFilter === 'zero' && !lec.has_zero_exam) return false;
    if (state.tagFilter === 'math1_only' && lec.tag !== '仅数一') return false;

    if (state.examFilter === 'math2' && lec.is_math2_skip) {
      if (state.tagFilter !== 'all' || state.viewPerspective === 'exercise') return false;
    }

    return true;
  }

  // Render Clean Lecture Card (No redundant breadcrumbs, no emojis)
  function renderLectureCard(lec, defaultOpenInExercise = false) {
    const isMath2Skip = state.examFilter === 'math2' && lec.is_math2_skip;
    const isExerciseView = state.viewPerspective === 'exercise';
    const isLectureView = state.viewPerspective === 'lecture';

    const isExpanded = defaultOpenInExercise
      ? !state.collapsedLectures.has(lec.id)
      : state.expandedLectures.has(lec.id);

    const hasTopDiff = lec.has_top_diff;

    let tagBadgeHtml = '';
    if (lec.tag === '重点讲') {
      tagBadgeHtml = `<span class="badge badge-key">重点</span>`;
    } else if (lec.tag === '压缩讲') {
      tagBadgeHtml = `<span class="badge badge-muted">压缩</span>`;
    } else if (lec.tag === '仅数一') {
      tagBadgeHtml = `<span class="badge badge-key">仅数一</span>`;
    }

    if (hasTopDiff) {
      tagBadgeHtml += `<span class="badge badge-diff">TOP12</span>`;
    }

    if (isMath2Skip) {
      tagBadgeHtml += `<span class="badge badge-muted">数二略</span>`;
    }

    const filteredQs = getFilteredQuestionsForLecture(lec);
    const qCount = filteredQs.length;
    const lectureJumpUrl = `viewer.html?book=lecture&page=${lec.doc1_page}&ref_book=exercise&ref_page=${lec.doc2_page || 1}&title=${encodeURIComponent(lec.code + ' ' + lec.title)}`;
    const exerciseJumpUrl = `viewer.html?book=exercise&page=${lec.doc2_page || 1}&ref_book=lecture&ref_page=${lec.doc1_page}&title=${encodeURIComponent(lec.code + ' ' + lec.title)}`;

    let lectureBtnClass = 'btn-primary-soft';
    let exerciseBtnClass = 'btn-primary-soft';

    if (isExerciseView) {
      exerciseBtnClass = 'btn-primary-solid';
      lectureBtnClass = 'btn-secondary-ghost';
    } else if (isLectureView) {
      lectureBtnClass = 'btn-primary-solid';
      exerciseBtnClass = 'btn-secondary-ghost';
    }

    return `
      <div class="lecture-card ${isMath2Skip ? 'math2-skip' : ''} ${isExpanded ? 'expanded' : ''}" id="lec-${lec.id}">
        <div class="lecture-header" data-id="${lec.id}">
          <div class="card-top-row">
            <div class="code-title-group">
              <span class="lec-code">${lec.code}</span>
              <span class="lec-title">${escapeHtml(lec.title)}</span>
            </div>
            <div class="badges-group">
              ${tagBadgeHtml}
            </div>
          </div>

          <div class="card-actions-row">
            <a class="btn-jump ${lectureBtnClass}" href="${lectureJumpUrl}" title="${escapeHtml(lec.code + ' ' + lec.title)}">
              讲义 P${lec.doc1_page}
            </a>
            <a class="btn-jump ${exerciseBtnClass}" href="${exerciseJumpUrl}" title="${escapeHtml(lec.code + ' ' + lec.title)} 真题">
              真题 P${lec.doc2_page || '-'} · ${qCount}题
            </a>
            <button type="button" class="btn-expand-toggle" data-id="${lec.id}" aria-label="展开详情" title="展开考点与真题">
              ${isExpanded ? '▴' : '▾'}
            </button>
          </div>
        </div>

        ${lec.summary ? `<div class="lec-summary-box">${escapeHtml(lec.summary)}</div>` : ''}

        <div class="card-details ${isExpanded ? 'open' : ''}" id="details-${lec.id}">
          ${renderCardDetails(lec, filteredQs)}
        </div>
      </div>
    `;
  }

  function renderCardDetails(lec, filteredQs) {
    const isExerciseView = state.viewPerspective === 'exercise';
    const isLectureView = state.viewPerspective === 'lecture';
    let html = '';

    if (isExerciseView) {
      if (lec.subtopics && lec.subtopics.length > 0) {
        html += `
          <div class="card-subtopics-tags">
            <span class="subtopics-label">对应考点</span>
            ${lec.subtopics.map(s => `
              <a class="subtopic-tag" href="viewer.html?book=lecture&page=${s.doc1_page}&ref_book=exercise&ref_page=${s.doc2_page}&title=${encodeURIComponent(s.code + ' ' + s.title)}" title="大串讲 ${escapeHtml(s.title)}">
                ${s.code} ${escapeHtml(s.title)}
              </a>
            `).join('')}
          </div>
        `;
      }

      if (filteredQs.length > 0) {
        html += renderQuestionsListHtml(lec, filteredQs);
      } else {
        html += `<div style="font-size:12px;color:var(--text-muted);padding:6px 0;">当前卷别下该讲暂无真题</div>`;
      }
      return html;
    }

    if (isLectureView) {
      if (!lec.subtopics || lec.subtopics.length === 0) {
        return `<div style="font-size:12px;color:var(--text-muted);padding:4px 0;">该讲为综述导学讲，点击【讲义 P${lec.doc1_page}】直接阅读</div>`;
      }
      html += `<div class="details-section-title">考点分节 (${lec.subtopics.length})</div>`;
      html += renderSubtopicsHtml(lec.subtopics);
      return html;
    }

    if (lec.subtopics && lec.subtopics.length > 0) {
      html += `<div class="details-section-title">考点分节</div>`;
      html += renderSubtopicsHtml(lec.subtopics);
    }

    if (filteredQs.length > 0) {
      html += `<div style="margin-top:10px;">${renderQuestionsListHtml(lec, filteredQs)}</div>`;
    }

    if (!html) {
      html = `<div style="font-size:12px;color:var(--text-muted);padding:4px 0;">该讲为综述导学讲，点击【讲义 P${lec.doc1_page}】直接阅读</div>`;
    }

    return html;
  }

  function renderSubtopicsHtml(subtopics) {
    return subtopics.map(sub => {
      const subLectureUrl = `viewer.html?book=lecture&page=${sub.doc1_page}&ref_book=exercise&ref_page=${sub.doc2_page}&title=${encodeURIComponent(sub.code + ' ' + sub.title)}`;
      const subExerciseUrl = `viewer.html?book=exercise&page=${sub.doc2_page}&ref_book=lecture&ref_page=${sub.doc1_page}&title=${encodeURIComponent(sub.code + ' ' + sub.title)}`;
      let diffBadge = '';
      if (sub.is_top_diff) diffBadge = `<span class="badge badge-diff">难度 ${sub.diff_score}</span>`;
      if (sub.is_zero_exam) diffBadge += `<span class="badge badge-muted">零命题</span>`;

      return `
        <div class="subtopic-item">
          <div class="subtopic-header">
            <div class="subtopic-title-box">
              <span class="subtopic-code">${sub.code}</span>
              <span class="subtopic-title">${escapeHtml(sub.title)}</span>
              ${diffBadge}
            </div>
            <div class="subtopic-jump-links">
              <a class="link-mini" href="${subLectureUrl}" title="大串讲 ${escapeHtml(sub.title)}">讲义P${sub.doc1_page}</a>
              <a class="link-mini" href="${subExerciseUrl}" title="真题 ${escapeHtml(sub.title)}">真题P${sub.doc2_page}</a>
            </div>
          </div>
          ${sub.diff_reason ? `<div style="font-size:11px;color:var(--danger);margin-top:3px;">${escapeHtml(sub.diff_reason)}</div>` : ''}
        </div>
      `;
    }).join('');
  }

  function renderQuestionsListHtml(lec, qs) {
    return `
      <div class="details-section-title">历年分类真题 (${qs.length} 题)</div>
      <div class="questions-list">
        ${qs.map(q => {
          const qJumpUrl = `viewer.html?book=exercise&page=${q.doc2_page}&ref_book=lecture&ref_page=${q.doc1_page}&title=${encodeURIComponent('题' + q.code + ' ' + q.title)}`;
          const lecJumpUrl = `viewer.html?book=lecture&page=${q.doc1_page}&ref_book=exercise&ref_page=${q.doc2_page}&title=${encodeURIComponent((q.subtopic_code || lec.code || '') + ' ' + (q.subtopic_title || lec.title || ''))}`;
          return `
            <div class="q-item">
              <div class="q-item-info">
                <div class="q-item-header">
                  <span class="q-code">题${q.code}</span>
                  <span class="q-stars">${q.stars || ''}</span>
                </div>
                <div class="ref-pills-row">${renderRefPills(q.refs, null)}</div>
                <div class="q-title">${escapeHtml(q.title)}</div>
              </div>
              <div class="q-item-actions">
                <a class="btn-item-primary" href="${qJumpUrl}" title="${escapeHtml(q.exam + ' ' + q.title)}">真题 P${q.doc2_page}</a>
                <a class="btn-item-ghost" href="${lecJumpUrl}" title="对应考点讲义 P${q.doc1_page}">讲义 P${q.doc1_page}</a>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function bindCardDynamicEvents(container) {
    container.querySelectorAll('.btn-expand-toggle').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleLectureAccordion(btn.dataset.id);
      });
    });

    container.querySelectorAll('.lecture-header').forEach(header => {
      header.addEventListener('click', (e) => {
        if (e.target.closest('a') || e.target.closest('button')) return;
        toggleLectureAccordion(header.dataset.id);
      });
    });
  }

  function toggleLectureAccordion(rawId) {
    const id = parseInt(rawId, 10);
    if (!id) return;
    const details = document.getElementById(`details-${id}`);
    const card = document.getElementById(`lec-${id}`);
    const btn = card ? card.querySelector('.btn-expand-toggle') : null;
    if (!details) return;

    const isOpen = details.classList.contains('open');
    if (isOpen) {
      details.classList.remove('open');
      if (card) card.classList.remove('expanded');
      if (btn) btn.textContent = '▾';
      state.expandedLectures.delete(id);
      state.collapsedLectures.add(id);
    } else {
      details.classList.add('open');
      if (card) card.classList.add('expanded');
      if (btn) btn.textContent = '▴';
      state.expandedLectures.add(id);
      state.collapsedLectures.delete(id);
    }
  }

  // 10. Event Binding & Locator Init
  function initExamLocator() {
    if (!locYear || !state.data || !state.data.summary) return;
    const years = state.data.summary.years || [];
    locYear.innerHTML = `<option value="">年份</option>` + years.map(y => `<option value="${y}">${y}年</option>`).join('');

    if (quickLocatorToggle && examLocatorBar) {
      quickLocatorToggle.addEventListener('click', () => {
        const isOpen = examLocatorBar.classList.toggle('open');
        quickLocatorToggle.classList.toggle('active', isOpen);
      });
    }

    const triggerLocate = () => {
      const y = locYear.value;
      const p = locPaper ? locPaper.value : '';
      const n = locNum ? locNum.value.trim() : '';
      const combined = [y, p, n].filter(Boolean).join(' ');
      if (!combined) return;
      if (searchInput) {
        searchInput.value = combined;
        state.searchQuery = combined;
        if (searchClear) searchClear.style.display = 'flex';
        handleSearchOrFilter();
      }
    };

    if (locGo) locGo.addEventListener('click', triggerLocate);
    if (locNum) {
      locNum.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') triggerLocate();
      });
    }
  }

  function bindEvents() {
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        state.searchQuery = e.target.value.trim();
        if (searchClear) searchClear.style.display = state.searchQuery ? 'flex' : 'none';
        handleSearchOrFilter();
      });
    }

    if (searchClear) {
      searchClear.addEventListener('click', () => {
        searchInput.value = '';
        state.searchQuery = '';
        searchClear.style.display = 'none';
        handleSearchOrFilter();
        searchInput.focus();
      });
    }

    hotTags.forEach(tag => {
      tag.addEventListener('click', () => {
        const query = tag.dataset.query;
        if (searchInput) {
          searchInput.value = query;
          state.searchQuery = query;
          if (searchClear) searchClear.style.display = 'flex';
          handleSearchOrFilter();
        }
      });
    });

    if (themeToggle) {
      themeToggle.addEventListener('click', toggleTheme);
    }

    viewChips.forEach(chip => {
      chip.addEventListener('click', () => {
        viewChips.forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        state.viewPerspective = chip.dataset.view;
        state.expandedLectures.clear();
        state.collapsedLectures.clear();
        renderSubjectTabs();
        handleSearchOrFilter();
      });
    });

    if (examSelect) {
      examSelect.addEventListener('change', (e) => {
        state.examFilter = e.target.value;
        renderSubjectTabs();
        handleSearchOrFilter();
      });
    }

    examChips.forEach(chip => {
      chip.addEventListener('click', () => {
        examChips.forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        state.examFilter = chip.dataset.exam;
        renderSubjectTabs();
        handleSearchOrFilter();
      });
    });

    if (filterToggleBtn && tagFilterDrawer) {
      filterToggleBtn.addEventListener('click', () => {
        const isOpen = tagFilterDrawer.classList.toggle('open');
        filterToggleBtn.classList.toggle('open', isOpen);
      });
    }

    tagChips.forEach(chip => {
      chip.addEventListener('click', () => {
        tagChips.forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        state.tagFilter = chip.dataset.tag;
        updateFilterIndicator();
        handleSearchOrFilter();
      });
    });

    if (recentClearBtn) {
      recentClearBtn.addEventListener('click', clearRecentHistory);
    }

    document.addEventListener('click', (e) => {
      const target = e.target.closest('a[href*="viewer.html"]');
      if (target) {
        const url = target.getAttribute('href');
        const title = target.getAttribute('title') || target.innerText.trim();
        const pageMatch = url.match(/[?&]page=(\d+)/);
        const bookMatch = url.match(/[?&]book=(lecture|exercise)/);
        const page = pageMatch ? pageMatch[1] : '1';
        const book = bookMatch ? bookMatch[1] : 'lecture';
        addRecentHistory({
          type: book,
          title: title.slice(0, 30),
          page,
          url
        });
      }
    });
  }

  function init() {
    if (!state.data) {
      console.error('Data not loaded');
      return;
    }

    initTheme();
    initExamLocator();
    bindEvents();
    checkInAppBrowser();
    updateFilterIndicator();
    renderSubjectTabs();
    renderRecentSection();
    renderSectionBlocks();
    renderContent();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
