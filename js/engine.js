// In-page reader engine, injected into each chapter's iframe.
// Paged mode lays the chapter out in CSS columns (one per page, two side by side when the
// screen is wide, e.g. an unfolded iPhone Duo) and moves between pages with a transform.
// The position is a character offset of the first visible character, which doesn't depend
// on layout, so changing fonts or folding/unfolding keeps the same passage on screen.
import { bookFlip } from './flip.js';

function engine(flip) {
  if (window.BookNest) return;
  var S = {}; window.BookNest = S;
  var cfg = null, page = 0, pageCount = 1, offset = 0, styleEl = null, bound = false, scrollTimer = null, flipping = null;

  function post(m) { try { window.parent.__booknest(m); } catch (e) {} }
  function paged() { return cfg.mode !== 'scroll'; }

  function metrics() {
    var vw = window.innerWidth, vh = window.innerHeight, m = cfg.margin, cols = 1;
    if (paged() && cfg.spread) { cols = 2; m = Math.max(m, cfg.gutter / 2); }
    var colW = cols === 2 ? vw / 2 - 2 * m : vw - 2 * m;
    // Top/bottom page margins. Together they give up one line's height (one more line per page).
    // They start out even; balanceMargins() then nudges the text up or down (cfg.vshift) so that
    // on a full page the space above the first line matches the space below the last line,
    // counted from the edges of the screen.
    var total = 2 * Math.max(6, cfg.marginV - (cfg.fontSize * cfg.lineHeight) / 2) + 10;
    // Same pages open and closed: the text box is the same size on the outer screen and on each
    // half of the inner screen (the smaller of the two in each direction), so every page holds
    // exactly the same lines whether the phone is open or closed. Any extra room becomes margin.
    var lk = paged() ? cfg.pageLock : null;
    if (lk) {
      var here = cols === 2 ? lk.spread : lk.single, pw = vw / cols;
      if (Math.abs(here.w - pw) < 2 && Math.abs(here.h - vh) < 2) {
        var mS = cfg.margin, mD = Math.max(cfg.margin, cfg.gutter / 2);
        var W = Math.floor(Math.min(lk.single.w - 2 * mS, lk.spread.w - 2 * mD));
        var H = Math.floor(Math.min(lk.single.h, lk.spread.h) - total);
        if (W > 100 && W <= colW + 0.5 && H > 100) {
          colW = W; m = (pw - W) / 2;
          total = vh - H;
        }
      }
    }
    var half = total / 2;
    var d = paged() ? Math.max(-half, Math.min(half, cfg.vshift || 0)) : 0;
    var mv = half + d, mvB = half - d;
    return { vw: vw, vh: vh, m: m, cols: cols, colW: colW, gap: 2 * m, mv: mv, mvB: mvB };
  }

  function buildCSS() {
    var k = metrics(), c = [], imp = '!important', hy = cfg.hyphenate ? 'auto' : 'manual';
    if (cfg.fontFaces) c.push(cfg.fontFaces);
    c.push('html{-webkit-text-size-adjust:100%' + imp + ';background:' + cfg.bg + imp + ';}');
    c.push('html,body{margin:0' + imp + ';}');
    c.push('body{background:' + cfg.bg + imp + ';color:' + cfg.fg + imp + ';font-size:' + cfg.fontSize + 'px' + imp +
           ';overflow-wrap:break-word;-webkit-touch-callout:none;}');
    if (cfg.font) c.push('body,body *:not(pre):not(code):not(kbd):not(samp){font-family:' + cfg.font + imp + ';}');
    c.push('body *{color:inherit' + imp + ';background-color:transparent' + imp + ';}');
    c.push('a,a *{color:' + cfg.link + imp + ';}');
    c.push('p,li,blockquote,dd,dt,div{line-height:' + cfg.lineHeight + imp + ';}');
    if (cfg.paraSpacing != null) c.push('p{margin-top:0' + imp + ';margin-bottom:' + cfg.paraSpacing + 'em' + imp + ';}');
    c.push('p{text-align:' + (cfg.justify ? 'justify' : 'start') + imp + ';-webkit-hyphens:' + hy + imp + ';hyphens:' + hy + imp + ';}');
    c.push('img,svg,video{max-width:100%' + imp + ';height:auto;}');
    c.push('img,figure,table,pre{-webkit-column-break-inside:avoid;break-inside:avoid;}');
    c.push('pre{white-space:pre-wrap' + imp + ';}');
    c.push('::selection{background:' + cfg.link + '55;}');
    c.push('::highlight(bnfind){background-color:#ffd60a;color:#000;}');
    if (paged()) {
      c.push('img,svg,video{max-height:' + Math.max(50, k.vh - k.mv - k.mvB - 8) + 'px' + imp + ';object-fit:contain;}');
      c.push('html{height:100%' + imp + ';overflow:hidden' + imp + ';touch-action:none;}');
      c.push('body{box-sizing:border-box' + imp + ';width:' + k.vw + 'px' + imp + ';height:' + k.vh + 'px' + imp +
             ';max-width:none' + imp + ';padding:' + k.mv + 'px ' + k.m + 'px ' + k.mvB + 'px' + imp +
             ';-webkit-column-width:' + (k.colW - 1) + 'px' + imp + ';column-width:' + (k.colW - 1) + 'px' + imp +
             ';-webkit-column-count:' + k.cols + imp + ';column-count:' + k.cols + imp +
             ';-webkit-column-gap:' + k.gap + 'px' + imp + ';column-gap:' + k.gap + 'px' + imp +
             ';column-fill:auto' + imp + ';}');
    } else {
      c.push('html{overflow-y:auto' + imp + ';}');
      c.push('body{box-sizing:border-box' + imp + ';max-width:none' + imp + ';padding:' + (k.mv + 24) + 'px ' + k.m + 'px ' + (k.mv + 80) + 'px' + imp + ';}');
    }
    return c.join('\n');
  }

  function computePages() {
    if (!paged()) { pageCount = 1; return; }
    var k = metrics(), r = document.createRange(), maxRight = 0;
    r.selectNodeContents(document.body);
    var rects = r.getClientRects();
    for (var i = 0; i < rects.length; i++) {
      if (rects[i].width > 0 || rects[i].height > 0) maxRight = Math.max(maxRight, rects[i].right + page * k.vw);
    }
    pageCount = Math.max(1, Math.floor((maxRight - 1) / k.vw) + 1);
  }

  function setPage(p) {
    var k = metrics();
    page = Math.max(0, Math.min(p, pageCount - 1));
    document.body.style.transform = 'translateX(' + (-page * k.vw) + 'px)';
  }

  function layout() {
    if (!styleEl) { styleEl = document.createElement('style'); (document.head || document.documentElement).appendChild(styleEl); }
    undoTops();
    laidOutW = window.innerWidth;
    styleEl.textContent = buildCSS();
    page = 0;
    document.body.style.transform = paged() ? 'translateX(0px)' : 'none';
    void document.body.offsetHeight;
    computePages();
    if (paged()) { fixTops(); balanceMargins(); }
  }

  // ---- Pages start at the top ----
  // A page that begins with a new paragraph can start lower than the others: the paragraph's
  // top margin carries over the page break, or the book uses empty paragraphs as blank lines.
  // For every page after the first, blank space above its first line is removed (the margin
  // is zeroed, empty paragraphs are hidden) so all pages start at the same height.
  var tweaked = [], laidOutW = 0;
  function remember(el) {
    for (var i = 0; i < tweaked.length; i++) if (tweaked[i].el === el) return;
    tweaked.push({ el: el, style: el.getAttribute('style') });
  }
  function undoTops() {
    for (var i = tweaked.length - 1; i >= 0; i--) {
      var t = tweaked[i];
      if (t.style == null) t.el.removeAttribute('style'); else t.el.setAttribute('style', t.style);
    }
    tweaked = [];
  }
  function isBlock(el) {
    var d = getComputedStyle(el).display;
    return !/^inline|^contents$/.test(d);
  }
  function isEmptyBlock(el) {
    if (el.querySelector('img,svg,video,hr,table,iframe,object')) return false;
    return !(el.textContent || '').replace(/[\s\u00a0\u200b]+/g, '');
  }
  function columnOf(el, step) {
    var rc = el.getClientRects()[0];
    return rc ? Math.floor((rc.left + 1) / step) : -1;
  }
  function setImp(el, prop, val) { remember(el); el.style.setProperty(prop, val, 'important'); }
  function hidden(el) { return getComputedStyle(el).display === 'none'; }
  // The block before the page's first paragraph ends on the previous page. Its bottom margin
  // (and any empty paragraphs at its end) can be pushed over the page break, so remove them.
  function trimEnd(el, c, step) {
    var changed = false;
    while (el) {
      if (parseFloat(getComputedStyle(el).marginBottom) > 0) { setImp(el, 'margin-bottom', '0px'); changed = true; }
      var last = el.lastElementChild;
      while (last && (hidden(last) || (isBlock(last) && isEmptyBlock(last) && columnOf(last, step) >= c - 1))) {
        if (!hidden(last)) { setImp(last, 'display', 'none'); changed = true; }
        last = last.previousElementSibling;
      }
      el = last && isBlock(last) ? last : null;
    }
    return changed;
  }
  function pullUp(node, c, step, gap) {
    var el = node.nodeType === 1 ? node : node.parentElement, changed = false;
    while (el && el !== document.body && !isBlock(el)) el = el.parentElement;
    // Line breaks (<br>) right before the first text that leave an empty line at the top.
    var brs = [];
    for (var x = node; x && x !== el; x = x.parentNode) {
      var y = x.previousSibling;
      for (; y; y = y.previousSibling) {
        if (y.nodeType === 3 && !y.nodeValue.replace(/[\s ​]+/g, '')) continue;
        if (y.nodeType === 1 && y.localName === 'br') { if (!hidden(y)) brs.push(y); continue; }
        break;
      }
      if (y) break;
    }
    // brs is nearest first; the farthest one ends the previous line, so it stays. Each other
    // one makes an empty line; hide as many as the gap is tall. (Browsers don't report reliable
    // positions for <br> inside columns, so the gap decides rather than their positions.)
    var lines = Math.round(gap / (cfg.fontSize * cfg.lineHeight));
    for (var i = 0; i < brs.length - 1 && i < lines; i++) { setImp(brs[i], 'display', 'none'); changed = true; }
    for (; el && el !== document.body; el = el.parentElement) {
      if (columnOf(el, step) !== c) break;          // this block started on an earlier page
      if (parseFloat(getComputedStyle(el).marginTop) > 0) { setImp(el, 'margin-top', '0px'); changed = true; }
      if (parseFloat(getComputedStyle(el).paddingTop) > 0 && !parseFloat(getComputedStyle(el).borderTopWidth)) { setImp(el, 'padding-top', '0px'); changed = true; }
      for (var sib = el.previousElementSibling; sib; sib = sib.previousElementSibling) {
        if (hidden(sib)) continue;
        if (isBlock(sib) && isEmptyBlock(sib)) {
          var sc = columnOf(sib, step);
          if (sc === -1 || sc >= c - 1) { setImp(sib, 'display', 'none'); changed = true; continue; }
          break;
        }
        if (isBlock(sib) && trimEnd(sib, c, step)) changed = true;
        break;
      }
    }
    return changed;
  }
  // Walks the chapter in reading order. The first line (or image) met in each new column is
  // that page's top line; when it sits lower than it should, the space above it is removed,
  // the chapter re-flows, and the walk carries on from there.
  function fixTops() {
    var k = metrics(), step = k.vw / k.cols, r = document.createRange(), guard = 0;
    var start = document.body, seen = 0;
    outer: while (guard++ < 600) {
      var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, null), n;
      w.currentNode = start;
      n = start === document.body ? w.nextNode() : start;
      for (; n; n = w.nextNode()) {
        var rects, text = n.nodeType === 3;
        if (text) {
          if (!n.nodeValue.replace(/[\s\u00a0\u200b]+/g, '')) continue;
          r.selectNodeContents(n); rects = r.getClientRects();
        } else if (/^(img|svg|video|hr)$/i.test(n.localName)) rects = n.getClientRects();
        else continue;
        for (var i = 0; i < rects.length; i++) {
          var rc = rects[i];
          if (!(rc.width > 0 && rc.height > 0)) continue;
          var c = Math.floor((rc.left + 1) / step);
          if (c <= seen) continue;
          seen = c;
          var expect = k.mv;
          if (text) {
            var lh = parseFloat(getComputedStyle(n.parentElement).lineHeight);
            if (!(lh > 0)) lh = rc.height * 1.2;
            expect += Math.max(0, (lh - rc.height) / 2);
          }
          if (rc.top - expect > 3 && pullUp(n, c, step, rc.top - expect)) {
            void document.body.offsetHeight;
            // Resume from the start of this block: earlier text is on earlier pages and didn't move.
            var el = text ? n.parentElement : n;
            while (el.parentElement && el.parentElement !== document.body && !isBlock(el)) el = el.parentElement;
            start = el; seen = c - 1;
            continue outer;
          }
        }
      }
      break;
    }
    computePages();
  }


  // Measures where the text actually sits and moves it so the gaps above and below match.
  // The basis is the fullest page of the chapter (the lowest any line reaches); moving the text
  // keeps the page height the same, so the page breaks don't change.
  function balanceMargins() {
    if (pageCount < 2) return;                     // no full page to go by: keep the last value
    var k = metrics(), L = cfg.fontSize * cfg.lineHeight, r = document.createRange();
    r.selectNodeContents(document.body);
    var rects = r.getClientRects(), maxBottom = 0, hs = [];
    for (var i = 0; i < rects.length; i++) {
      var rc = rects[i];
      if (rc.width > 0 && rc.height > 0 && rc.height < L) { maxBottom = Math.max(maxBottom, rc.bottom); hs.push(rc.height); }
    }
    if (!hs.length) return;
    hs.sort(function (a, b) { return a - b; });
    var halfLeading = (L - hs[hs.length >> 1]) / 2;
    var above = (cfg.insetTop || 0) + k.mv + halfLeading;
    var below = (cfg.insetBottom || 0) + k.vh - maxBottom;
    // Then 4px higher than even: the text reads better sitting slightly up.
    var next = Math.round((cfg.vshift || 0) + (below - above) / 2 - 4);
    if (Math.abs(next - (cfg.vshift || 0)) < 1) return;
    cfg.vshift = next;
    styleEl.textContent = buildCSS();
    void document.body.offsetHeight;
    computePages();
    post({ type: 'vshift', value: next });
  }

  function textWalker() { return document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null); }
  function offsetOfNode(node, off) {
    var w = textWalker(), n, total = 0;
    while ((n = w.nextNode())) { if (n === node) return total + off; total += n.nodeValue.length; }
    return total;
  }
  function rangeAtOffset(target) {
    var w = textWalker(), n, total = 0;
    while ((n = w.nextNode())) {
      var len = n.nodeValue.length;
      if (len > 0 && total + len > target) {
        var r = document.createRange(), o = Math.max(0, target - total);
        r.setStart(n, o); r.setEnd(n, Math.min(len, o + 1));
        return r;
      }
      total += len;
    }
    return null;
  }
  function rectOf(r) {
    var rects = r.getClientRects();
    for (var i = 0; i < rects.length; i++) if (rects[i].width || rects[i].height) return rects[i];
    var p = r.startContainer.parentElement;
    return p ? p.getBoundingClientRect() : null;
  }
  function caretAt(x, y) {
    if (document.caretRangeFromPoint) return document.caretRangeFromPoint(x, y);
    if (document.caretPositionFromPoint) {
      var p = document.caretPositionFromPoint(x, y);
      if (!p) return null;
      var r = document.createRange(); r.setStart(p.offsetNode, p.offset); return r;
    }
    return null;
  }
  function visibleNow(rect, k) {
    if (!rect) return false;
    return paged() ? (rect.right > 0 && rect.left < k.vw) : (rect.bottom > 0 && rect.top < k.vh);
  }
  function firstVisibleOffset() {
    var k = metrics();
    var xs = paged() ? [k.m + 2, k.m + k.colW / 3] : [k.m + 2, k.vw / 3];
    var y0 = paged() ? k.mv + 2 : 4, y1 = paged() ? k.vh - k.mvB : k.vh;
    for (var y = y0; y < y1; y += 8) {
      for (var i = 0; i < xs.length; i++) {
        var r = caretAt(xs[i], y);
        if (r && r.startContainer && r.startContainer.nodeType === 3 && r.startContainer.nodeValue.trim().length) {
          var cand = offsetOfNode(r.startContainer, r.startOffset);
          var check = rangeAtOffset(cand);
          if (check && visibleNow(rectOf(check), k)) return cand;
        }
      }
    }
    var w = textWalker(), n, total = 0;
    while ((n = w.nextNode())) {
      if (n.nodeValue.trim().length) {
        var rr = document.createRange(); rr.selectNodeContents(n);
        var rects = rr.getClientRects();
        for (var j = 0; j < rects.length; j++) if (visibleNow(rects[j], k) && rects[j].width > 0) return total;
      }
      total += n.nodeValue.length;
    }
    return offset;
  }

  // First character on the right-hand page of the current spread (null if that page is blank).
  // Text runs through the pages in order, so it's the first character at or past the middle.
  function rightPageOffset() {
    // The frame may already have its new size; the text is still laid out for the old one.
    var vw = laidOutW || metrics().vw, mid = vw / 2 - 1, w = textWalker(), n, total = 0, r = document.createRange();
    while ((n = w.nextNode())) {
      var len = n.nodeValue.length;
      if (len && n.nodeValue.trim().length) {
        r.selectNodeContents(n);
        var rects = r.getClientRects(), reaches = false;
        for (var j = 0; j < rects.length; j++) if (rects[j].width > 0 && rects[j].right > mid) { reaches = true; break; }
        if (reaches) {
          for (var i = 0; i < len; i++) {
            if (!n.nodeValue[i].trim()) continue;
            r.setStart(n, i); r.setEnd(n, i + 1);
            var rc = r.getClientRects()[0];
            if (rc && rc.width > 0 && rc.left >= mid) return rc.left < vw ? total + i : null;
          }
        }
      }
      total += len;
    }
    return null;
  }

  function pageForRect(rect) { var k = metrics(); return Math.floor((rect.left + page * k.vw + 1) / k.vw); }
  function scrollMax() { return Math.max(0, document.documentElement.scrollHeight - window.innerHeight); }

  function report(recompute) {
    if (recompute) offset = firstVisibleOffset();
    var frac, atEnd;
    if (paged()) { frac = pageCount > 1 ? page / (pageCount - 1) : 0; atEnd = page >= pageCount - 1; }
    else {
      var mx = scrollMax(), top = document.documentElement.scrollTop;
      atEnd = top >= mx - 2;                       // allow for sub-pixel scrolling
      frac = mx > 0 ? (atEnd ? 1 : Math.min(1, top / mx)) : 0;
    }
    // atEnd: the last page (or the bottom) of this chapter is on screen
    post({ type: 'position', offset: offset, page: page, pageCount: pageCount, fraction: frac, atEnd: atEnd });
  }

  function goToOffset(o) {
    var r = rangeAtOffset(o), rect = r ? rectOf(r) : null;
    if (!rect) { if (paged()) setPage(o > 0 ? pageCount - 1 : 0); else document.documentElement.scrollTop = 0; report(true); return; }
    if (paged()) setPage(pageForRect(rect));
    else document.documentElement.scrollTop = Math.max(0, rect.top + document.documentElement.scrollTop - metrics().mv - 24);
    offset = o;
    report(false);
  }

  function go(t) {
    t = t || { kind: 'start' };
    var de = document.documentElement;
    if (t.kind === 'offset') { goToOffset(t.value); return; }
    if (t.kind === 'find') { if (find(t.value, t.nth || 0)) return; }
    if (t.kind === 'end') {
      if (paged()) setPage(pageCount - 1); else de.scrollTop = scrollMax();
    } else if (t.kind === 'fraction') {
      if (paged()) setPage(Math.round(t.value * (pageCount - 1))); else de.scrollTop = t.value * scrollMax();
    } else if (t.kind === 'anchor') {
      var e = document.getElementById(t.value) || document.getElementsByName(t.value)[0];
      if (e) {
        var rect = e.getBoundingClientRect();
        if (paged()) setPage(pageForRect(rect)); else de.scrollTop = rect.top + de.scrollTop - 24;
      }
    } else {
      if (paged()) setPage(0); else de.scrollTop = 0;
    }
    report(true);
  }

  function relayout() { var keep = offset; layout(); goToOffset(keep); }

  function bind() {
    if (bound) return; bound = true;
    var sx = 0, sy = 0, st = 0, noDrag = false;
    document.addEventListener('pointerdown', function (e) {
      if (!e.isPrimary) return;
      sx = e.clientX; sy = e.clientY; st = Date.now(); noDrag = false;
    }, { passive: true });
    document.addEventListener('pointermove', function (e) {
      if (!st || !e.isPrimary || !cfg || !paged()) return;
      if (drag) { dragMove(e.clientX, e.clientY); return; }
      if (noDrag) return;
      var dx = e.clientX - sx, dy = e.clientY - sy;
      if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
      var sel = window.getSelection();
      var dir = dx < 0 ? 1 : -1;
      // No page to drag to within this chapter (or animation off): let the swipe handle it on release.
      if ((sel && sel.toString().length) || !canAnimate() || (dir > 0 ? page >= pageCount - 1 : page <= 0)) { noDrag = true; return; }
      dragStart(dir, sx, sy);
      dragMove(e.clientX, e.clientY);
    }, { passive: true });
    document.addEventListener('pointercancel', function () { if (drag) dragEnd(true); st = 0; });
    document.addEventListener('pointerup', function (e) {
      if (drag && e.isPrimary) { dragEnd(false); st = 0; return; }
      if (!st || !e.isPrimary) return;
      var dx = e.clientX - sx, dy = e.clientY - sy, dt = Date.now() - st; st = 0;
      var sel = window.getSelection();
      if (sel && sel.toString().length) return;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5 && dt < 800) {
        post({ type: 'swipe', dir: dx < 0 ? 'left' : 'right' });
        return;
      }
      if (Math.abs(dx) > 10 || Math.abs(dy) > 10 || dt > 450) return;
      var target = e.target && e.target.nodeType === 1 ? e.target : (e.target && e.target.parentElement);
      if (target && target.closest && target.closest('a[href]')) return;
      post({ type: 'tap', x: e.clientX / window.innerWidth });
    }, { passive: true });
    document.addEventListener('click', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      e.preventDefault();
      post({ type: 'link', href: a.getAttribute('href') });
    }, true);
    document.addEventListener('keydown', function (e) { post({ type: 'key', key: e.key }); });
    window.addEventListener('scroll', function () {
      if (!cfg || paged()) return;
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(function () { report(true); }, 150);
    }, { passive: true });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (cfg) relayout(); });
    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', function () { if (cfg) relayout(); });
  }

  // ---- page curl ----
  function reduceMotion() { return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
  function canAnimate() { return cfg.animate && !reduceMotion() && !!flip; }
  function view(p, k) {
    return function () {
      var b = document.body.cloneNode(true);   // a <body> copy, so the book's own body styles still apply
      b.removeAttribute('id');
      b.style.transform = 'translateX(' + (-p * k.vw) + 'px)';
      return b;
    };
  }
  function curlOptions(from, to, dir, k) {
    return { host: document.documentElement, position: 'fixed', W: k.vw, H: k.vh, spread: k.cols === 2,
             dir: dir, from: view(from, k), to: view(to, k), bg: cfg.bg, dark: !!cfg.dark };
  }

  // Moves to another page, curling it over when animation is switched on.
  function turn(to, dir) {
    if (flipping) { flipping.finish(); flipping = null; }
    var from = page;
    setPage(to);
    if (page === from || !canAnimate()) { report(true); return; }
    var opts = curlOptions(from, page, dir, metrics());
    opts.duration = opts.spread ? 620 : 540;
    var f = flip(opts);
    flipping = f;
    report(true);   // save the new page now, in case the book is closed mid-animation
    f.done.then(function () { if (flipping === f) flipping = null; report(true); });
  }

  // Dragging a page: the corner follows the finger; letting go finishes or cancels the turn.
  var drag = null;
  function dragStart(dir, x, y) {
    if (flipping) { flipping.finish(); flipping = null; }
    var k = metrics(), from = page;
    setPage(page + dir);
    var opts = curlOptions(from, page, dir, k);
    opts.manual = true;
    opts.top = y < k.vh * 0.4;
    var ctrl = flip(opts);
    drag = { ctrl: ctrl, from: from, dir: dir, x0: x, y0: y, p0: ctrl.startPoint(), lastX: x, lastT: Date.now(), vx: 0 };
  }
  function dragMove(x, y) {
    var g = drag;
    g.ctrl.setPoint(g.p0[0] + (x - g.x0) * 1.35, g.p0[1] + (y - g.y0) * 0.7);
    var now = Date.now(), dt = Math.max(1, now - g.lastT);
    g.vx = 0.6 * g.vx + 0.4 * ((x - g.lastX) / dt);
    g.lastX = x; g.lastT = now;
  }
  function dragEnd(cancelled) {
    var g = drag; drag = null;
    var t = g.ctrl.progress(), commit;
    if (cancelled) commit = false;
    else if (g.dir > 0) commit = g.vx < -0.3 || (t > 0.22 && g.vx < 0.3);
    else commit = g.vx > 0.3 || (t < 0.78 && g.vx > -0.3);
    var target = (g.dir > 0) === commit ? 1 : 0;
    var settle = function () { g.ctrl.destroy(); if (!commit) setPage(g.from); };
    if (commit) report(true);
    var f = { finish: settle };
    flipping = f;
    g.ctrl.play(target, 160 + 300 * Math.abs(target - t), false).then(function () {
      settle();
      if (flipping === f) flipping = null;
      report(true);
    });
  }

  S.setup = function (config, target) { cfg = config; layout(); bind(); go(target); return true; };
  S.apply = function (config) {
    if (flipping) { flipping.finish(); flipping = null; }
    // Folding the phone: carry on from the right-hand page of the spread you were reading.
    if (cfg && paged() && cfg.spread && config.mode !== 'scroll' && !config.spread) {
      var right = rightPageOffset();
      if (right != null) offset = right;
    }
    cfg = config; relayout(); return true;
  };
  S.go = function (t) { go(t); return true; };
  S.next = function () {
    if (paged()) { if (page >= pageCount - 1) return false; turn(page + 1, 1); return true; }
    var de = document.documentElement;
    if (de.scrollTop >= scrollMax() - 2) return false;
    de.scrollTop += window.innerHeight - 60; return true;
  };
  S.prev = function () {
    if (paged()) { if (page <= 0) return false; turn(page - 1, -1); return true; }
    var de = document.documentElement;
    if (de.scrollTop <= 2) return false;
    de.scrollTop -= window.innerHeight - 60; return true;
  };
  // ---- bookmarks & find ----
  // Is the character at this offset on screen right now?
  S.isVisible = function (o) {
    var r = rangeAtOffset(o);
    return visibleNow(r ? rectOf(r) : null, metrics());
  };
  S.offset = function () { return offset; };
  // Up to n characters of text starting at an offset (for bookmark labels).
  S.snippet = function (o, n) {
    var w = textWalker(), node, total = 0, out = '';
    while ((node = w.nextNode()) && out.length < n * 2) {
      var v = node.nodeValue, end = total + v.length;
      var tag = node.parentNode && node.parentNode.nodeName;
      if (end > o && tag !== 'SCRIPT' && tag !== 'STYLE') {
        // separate headings/paragraphs with a space; words split across inline tags stay joined
        var inline = node.parentNode && getComputedStyle(node.parentNode).display === 'inline';
        out += (out && !inline ? ' ' : '') + v.slice(Math.max(0, o - total));
      }
      total = end;
    }
    out = out.replace(/\s+/g, ' ').trim();
    return out.length > n ? out.slice(0, n).replace(/\s+\S*$/, '') + '…' : out;
  };
  // Finds the nth match (case-insensitive) of q, shows its page and highlights it.
  function find(q, nth) {
    if (!q) return false;
    var w = textWalker(), node, total = 0, text = '', map = [];
    while ((node = w.nextNode())) {
      var tag = node.parentNode && node.parentNode.nodeName;
      if (tag !== 'SCRIPT' && tag !== 'STYLE') { map.push([text.length, total]); text += node.nodeValue; }
      total += node.nodeValue.length;
    }
    var lower = text.toLowerCase(), needle = q.toLowerCase(), i = -1;
    for (var k = 0; k <= nth; k++) { i = lower.indexOf(needle, i + 1); if (i < 0) return false; }
    function full(at) {   // position in the searchable text -> offset in the chapter
      var seg = map[0];
      for (var j = 0; j < map.length && map[j][0] <= at; j++) seg = map[j];
      return seg[1] + (at - seg[0]);
    }
    var startO = full(i), endO = full(i + needle.length - 1) + 1;
    var a = rangeAtOffset(startO), b = rangeAtOffset(endO - 1);
    if (a && b) {
      var r = document.createRange(); r.setStart(a.startContainer, a.startOffset); r.setEnd(b.endContainer, b.endOffset);
      try {
        if (window.CSS && CSS.highlights && window.Highlight) CSS.highlights.set('bnfind', new Highlight(r));
        else { var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r); }
      } catch (e) { /* highlighting is optional */ }
    }
    goToOffset(startO);
    return true;
  }
  S.find = function (q, nth) { return find(q, nth); };
  S.clearFind = function () {
    try { if (window.CSS && CSS.highlights) CSS.highlights.delete('bnfind'); window.getSelection().removeAllRanges(); } catch (e) {}
    return true;
  };
}

export const ENGINE_SOURCE = '(' + engine.toString() + ')(' + bookFlip.toString() + ');';
