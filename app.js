/* Kharon official site · native JavaScript, no dependencies. */
(function () {
  'use strict';

  var root = document.documentElement;
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  var canHover = window.matchMedia('(hover: hover) and (pointer: fine)');

  var storage = {
    get: function (key) {
      try {
        return window.localStorage.getItem(key);
      } catch (error) {
        return null;
      }
    },
    set: function (key, value) {
      try {
        window.localStorage.setItem(key, value);
        return true;
      } catch (error) {
        return false;
      }
    }
  };

  /* Theme toggle: dark by default, light is opt-in and persisted. */
  var themeMeta = document.querySelector('meta[name="theme-color"]');
  var themeToggles = Array.prototype.slice.call(document.querySelectorAll('[data-theme-toggle]'));

  function applyTheme(theme, persist) {
    var isLight = theme === 'light';
    root.dataset.theme = isLight ? 'light' : 'dark';
    themeToggles.forEach(function (button) {
      button.setAttribute('aria-pressed', String(isLight));
      button.setAttribute('aria-label', isLight ? '切换到暗色模式' : '切换到亮色模式');
    });
    if (themeMeta) {
      themeMeta.setAttribute('content', isLight ? '#F6F5FF' : '#0A0B1A');
    }
    if (persist) {
      storage.set('kharon-theme', isLight ? 'light' : 'dark');
    }
  }

  applyTheme(root.dataset.theme === 'light' ? 'light' : 'dark', false);

  themeToggles.forEach(function (button) {
    button.addEventListener('click', function () {
      applyTheme(root.dataset.theme === 'light' ? 'dark' : 'light', true);
    });
  });

  /* Toast */
  var toast = document.getElementById('toast');
  var toastText = document.getElementById('toastText');
  var toastTimer = null;

  function showToast(message) {
    if (!toast || !toastText) {
      return;
    }
    toastText.textContent = message;
    toast.classList.add('is-visible');
    if (toastTimer) {
      window.clearTimeout(toastTimer);
    }
    toastTimer = window.setTimeout(function () {
      toast.classList.remove('is-visible');
    }, 3000);
  }

  /* Clipboard copy with a fallback for non-secure contexts. */
  var copyTimers = new WeakMap();

  function copyWithFallback(text) {
    var area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    var copied = false;
    try {
      copied = document.execCommand('copy');
    } catch (error) {
      copied = false;
    }
    area.remove();
    return copied;
  }

  function writeClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(function () {
        return true;
      }).catch(function () {
        return copyWithFallback(text);
      });
    }
    return Promise.resolve(copyWithFallback(text));
  }

  document.addEventListener('click', function (event) {
    var button = event.target.closest('[data-copy]');
    if (!button) {
      return;
    }
    var text = button.getAttribute('data-copy') || '';
    writeClipboard(text).then(function (copied) {
      if (!copied) {
        showToast('复制失败，请手动选择命令');
        return;
      }
      showToast(button.classList.contains('download-card') ? '命令已复制，可在工程目录运行' : '已复制到剪贴板');
      var label = button.querySelector('.copy-label');
      var previousTimer = copyTimers.get(button);
      if (previousTimer) {
        window.clearTimeout(previousTimer);
      }
      if (label && !label.dataset.original) {
        label.dataset.original = label.textContent;
      }
      button.classList.add('is-copied');
      if (label) {
        label.textContent = '已复制';
      }
      var timer = window.setTimeout(function () {
        button.classList.remove('is-copied');
        if (label && label.dataset.original) {
          label.textContent = label.dataset.original;
        }
        copyTimers.delete(button);
      }, 1800);
      copyTimers.set(button, timer);
    });
  });

  /* Mobile navigation */
  var menuToggle = document.querySelector('.menu-toggle');
  var mobilePanel = document.getElementById('mobilePanel');
  var menuOpen = false;

  function setMenu(open) {
    if (!menuToggle || !mobilePanel) {
      return;
    }
    menuOpen = Boolean(open);
    menuToggle.setAttribute('aria-expanded', String(menuOpen));
    menuToggle.setAttribute('aria-label', menuOpen ? '关闭导航菜单' : '打开导航菜单');
    mobilePanel.classList.toggle('is-open', menuOpen);
    mobilePanel.setAttribute('aria-hidden', String(!menuOpen));
    if ('inert' in mobilePanel) {
      mobilePanel.inert = !menuOpen;
    }
    document.body.classList.toggle('menu-open', menuOpen);
  }

  if (menuToggle && mobilePanel) {
    if ('inert' in mobilePanel) {
      mobilePanel.inert = true;
    }
    menuToggle.addEventListener('click', function () {
      setMenu(!menuOpen);
    });
    mobilePanel.querySelectorAll('a').forEach(function (link) {
      link.addEventListener('click', function () {
        setMenu(false);
      });
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && menuOpen) {
        setMenu(false);
        menuToggle.focus();
      }
    });
    document.addEventListener('click', function (event) {
      if (menuOpen && !mobilePanel.contains(event.target) && !menuToggle.contains(event.target)) {
        setMenu(false);
      }
    });
    var desktopQuery = window.matchMedia('(min-width: 901px)');
    var closeOnDesktop = function (event) {
      if (event.matches) {
        setMenu(false);
      }
    };
    if (desktopQuery.addEventListener) {
      desktopQuery.addEventListener('change', closeOnDesktop);
    } else if (desktopQuery.addListener) {
      desktopQuery.addListener(closeOnDesktop);
    }
  }

  /* Scroll progress */
  var scrollBar = document.getElementById('scrollBar');
  var scrollTicking = false;

  function updateScrollUI() {
    scrollTicking = false;
    var doc = document.documentElement;
    var max = doc.scrollHeight - window.innerHeight;
    var progress = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
    if (scrollBar) {
      scrollBar.style.transform = 'scaleX(' + progress.toFixed(4) + ')';
    }
  }

  function requestScrollUpdate() {
    if (!scrollTicking) {
      scrollTicking = true;
      window.requestAnimationFrame(updateScrollUI);
    }
  }

  window.addEventListener('scroll', requestScrollUpdate, { passive: true });
  window.addEventListener('resize', requestScrollUpdate);
  window.addEventListener('load', requestScrollUpdate);

  /* Staggered reveals via IntersectionObserver */
  var revealEls = Array.prototype.slice.call(document.querySelectorAll('.reveal'));
  if ('IntersectionObserver' in window && !reduceMotion.matches) {
    var revealObserver = new IntersectionObserver(function (entries, observer) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.06 });
    revealEls.forEach(function (element) {
      revealObserver.observe(element);
    });
  } else {
    revealEls.forEach(function (element) {
      element.classList.add('is-visible');
    });
  }

  /* Hero mockup pointer tilt */
  var tiltStage = document.querySelector('[data-tilt-stage]');
  var tiltTarget = tiltStage ? tiltStage.querySelector('[data-tilt]') : null;

  if (tiltStage && tiltTarget) {
    var tiltFrame = 0;
    var resetTilt = function () {
      tiltTarget.style.setProperty('--tx', '0deg');
      tiltTarget.style.setProperty('--ty', '0deg');
    };
    tiltStage.addEventListener('pointermove', function (event) {
      if (reduceMotion.matches || !canHover.matches || event.pointerType === 'touch') {
        return;
      }
      var rect = tiltStage.getBoundingClientRect();
      var nx = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width) * 2 - 1));
      var ny = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height) * 2 - 1));
      if (tiltFrame) {
        window.cancelAnimationFrame(tiltFrame);
      }
      tiltFrame = window.requestAnimationFrame(function () {
        tiltTarget.style.setProperty('--tx', (-ny * 2.4).toFixed(2) + 'deg');
        tiltTarget.style.setProperty('--ty', (nx * 3.0).toFixed(2) + 'deg');
      });
    });
    tiltStage.addEventListener('pointerleave', resetTilt);
  }

  /* DSH plugin screenshot tabs */
  var pluginTabs = Array.prototype.slice.call(document.querySelectorAll('[data-plugin-tab]'));
  var pluginShots = Array.prototype.slice.call(document.querySelectorAll('[data-plugin-shot]'));
  var pluginCaption = document.querySelector('[data-plugin-caption]');
  var pluginPanel = document.getElementById('pluginPanel');
  var pluginCopy = {
    run: '六步闭环在右栏跑完：run r-9ff44ad2 · ok · 21.87s，串口心跳命中 close_on。',
    project: '工程页自动列出工作区里的工程、芯片架构、构建状态与每步可用性，不用手填路径。',
    onboard: '输入 esp32s3 解析出 42 个候选板，命中已适配的 esp32s3_devkitc，可一键接入。',
    workspace: '工作区树只读投影：厂商、系列、型号、项目，以及 west 依赖、工具链与适配包状态。'
  };

  function selectPluginTab(name, moveFocus) {
    pluginTabs.forEach(function (tab) {
      var selected = tab.dataset.pluginTab === name;
      tab.classList.toggle('is-active', selected);
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      if (selected && moveFocus) {
        tab.focus();
      }
    });
    pluginShots.forEach(function (image) {
      var selected = image.dataset.pluginShot === name;
      image.classList.toggle('is-active', selected);
      image.setAttribute('aria-hidden', String(!selected));
    });
    if (pluginPanel) {
      pluginPanel.setAttribute('aria-labelledby', 'tab-' + name);
    }
    if (pluginCaption && pluginCopy[name]) {
      pluginCaption.textContent = pluginCopy[name];
    }
  }

  pluginTabs.forEach(function (tab, tabIndex) {
    tab.addEventListener('click', function () {
      selectPluginTab(tab.dataset.pluginTab, false);
    });
    tab.addEventListener('keydown', function (event) {
      var nextIndex = tabIndex;
      if (event.key === 'ArrowRight') {
        nextIndex = (tabIndex + 1) % pluginTabs.length;
      } else if (event.key === 'ArrowLeft') {
        nextIndex = (tabIndex - 1 + pluginTabs.length) % pluginTabs.length;
      } else if (event.key === 'Home') {
        nextIndex = 0;
      } else if (event.key === 'End') {
        nextIndex = pluginTabs.length - 1;
      } else {
        return;
      }
      event.preventDefault();
      selectPluginTab(pluginTabs[nextIndex].dataset.pluginTab, true);
    });
  });

  /* Testimonial carousel: autoplay, buttons, dots, keyboard, pointer drag. */
  var carousel = document.querySelector('[data-carousel]');
  if (carousel) {
    var track = carousel.querySelector('[data-carousel-track]');
    var viewport = carousel.querySelector('.carousel-viewport');
    var slides = Array.prototype.slice.call(carousel.querySelectorAll('.voice-slide'));
    var dots = Array.prototype.slice.call(carousel.querySelectorAll('[data-carousel-dot]'));
    var prevButton = document.querySelector('[data-carousel-prev]');
    var nextButton = document.querySelector('[data-carousel-next]');
    var currentLabel = document.querySelector('[data-carousel-current]');
    var total = slides.length;
    var index = 0;
    var timer = null;
    var drag = null;
    var hovered = false;

    var prefersStill = function () {
      return reduceMotion.matches;
    };

    var updateCarouselUI = function () {
      dots.forEach(function (dot, dotIndex) {
        var active = dotIndex === index;
        dot.classList.toggle('is-active', active);
        if (active) {
          dot.setAttribute('aria-current', 'true');
        } else {
          dot.removeAttribute('aria-current');
        }
      });
      slides.forEach(function (slide, slideIndex) {
        var active = slideIndex === index;
        slide.classList.toggle('is-active', active);
        slide.setAttribute('aria-hidden', String(!active));
      });
      if (currentLabel) {
        currentLabel.textContent = String(index + 1).padStart(2, '0');
      }
    };

    var setTrack = function (animate) {
      if (!animate) {
        track.classList.add('is-dragging');
      }
      track.style.transform = 'translate3d(' + (-index * 100) + '%, 0, 0)';
      if (!animate) {
        void track.offsetWidth;
        track.classList.remove('is-dragging');
      }
      updateCarouselUI();
    };

    var stopAutoplay = function () {
      if (timer !== null) {
        window.clearInterval(timer);
        timer = null;
      }
    };

    var focusInsideControl = function () {
      var active = document.activeElement;
      return Boolean(active && active !== carousel && carousel.contains(active));
    };

    var startAutoplay = function () {
      stopAutoplay();
      if (prefersStill() || drag || hovered || document.hidden || focusInsideControl()) {
        return;
      }
      timer = window.setInterval(function () {
        index = (index + 1) % total;
        setTrack(true);
      }, 6500);
    };

    var goTo = function (nextIndex) {
      index = ((nextIndex % total) + total) % total;
      track.classList.remove('is-dragging');
      setTrack(true);
      startAutoplay();
    };

    var finishDrag = function (cancelled) {
      if (!drag) {
        return;
      }
      var currentDrag = drag;
      drag = null;
      try {
        if (track.hasPointerCapture && track.hasPointerCapture(currentDrag.pointerId)) {
          track.releasePointerCapture(currentDrag.pointerId);
        }
      } catch (error) {}
      var width = viewport ? viewport.clientWidth : 1;
      var threshold = Math.min(72, width * 0.14);
      if (!cancelled) {
        if (currentDrag.dx <= -threshold) {
          index = (index + 1) % total;
        } else if (currentDrag.dx >= threshold) {
          index = (index - 1 + total) % total;
        }
      }
      track.classList.remove('is-dragging');
      void track.offsetWidth;
      track.style.transform = 'translate3d(' + (-index * 100) + '%, 0, 0)';
      updateCarouselUI();
      startAutoplay();
    };

    track.addEventListener('pointerdown', function (event) {
      if (prefersStill()) {
        return;
      }
      if (event.pointerType === 'mouse' && event.button !== 0) {
        return;
      }
      if (event.target.closest('button, a')) {
        return;
      }
      stopAutoplay();
      drag = { pointerId: event.pointerId, startX: event.clientX, dx: 0 };
      track.classList.add('is-dragging');
      try {
        track.setPointerCapture(event.pointerId);
      } catch (error) {}
    });

    track.addEventListener('pointermove', function (event) {
      if (!drag || event.pointerId !== drag.pointerId) {
        return;
      }
      var width = viewport ? viewport.clientWidth : 1;
      var limited = Math.max(-width, Math.min(width, event.clientX - drag.startX));
      drag.dx = event.clientX - drag.startX;
      track.style.transform = 'translate3d(calc(' + (-index * 100) + '% + ' + limited + 'px), 0, 0)';
    });

    track.addEventListener('pointerup', function (event) {
      if (!drag || event.pointerId !== drag.pointerId) {
        return;
      }
      finishDrag(false);
    });

    track.addEventListener('pointercancel', function (event) {
      if (!drag || event.pointerId !== drag.pointerId) {
        return;
      }
      finishDrag(true);
    });

    track.addEventListener('lostpointercapture', function (event) {
      if (drag && event.pointerId === drag.pointerId) {
        finishDrag(false);
      }
    });

    if (prevButton) {
      prevButton.addEventListener('click', function () {
        goTo(index - 1);
      });
    }
    if (nextButton) {
      nextButton.addEventListener('click', function () {
        goTo(index + 1);
      });
    }
    dots.forEach(function (dot) {
      dot.addEventListener('click', function () {
        goTo(Number(dot.dataset.carouselDot));
      });
    });

    carousel.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goTo(index - 1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        goTo(index + 1);
      }
    });

    carousel.addEventListener('pointerenter', function (event) {
      if (event.pointerType === 'mouse') {
        hovered = true;
        stopAutoplay();
      }
    });

    carousel.addEventListener('pointerleave', function (event) {
      if (event.pointerType === 'mouse') {
        hovered = false;
        if (!drag) {
          startAutoplay();
        }
      }
    });

    carousel.addEventListener('focusin', function (event) {
      if (event.target !== carousel) {
        stopAutoplay();
      }
    });

    carousel.addEventListener('focusout', function (event) {
      if (!carousel.contains(event.relatedTarget) && !hovered && !drag) {
        startAutoplay();
      }
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        stopAutoplay();
      } else if (!hovered && !drag) {
        startAutoplay();
      }
    });

    var onMotionPreferenceChange = function () {
      setTrack(false);
      if (prefersStill()) {
        stopAutoplay();
      } else {
        startAutoplay();
      }
    };
    if (reduceMotion.addEventListener) {
      reduceMotion.addEventListener('change', onMotionPreferenceChange);
    } else if (reduceMotion.addListener) {
      reduceMotion.addListener(onMotionPreferenceChange);
    }

    setTrack(false);
    startAutoplay();
  }

  /* FAQ accordion */
  var faqItems = Array.prototype.slice.call(document.querySelectorAll('.faq-item'));
  faqItems.forEach(function (item) {
    var button = item.querySelector('.faq-q');
    var panel = item.querySelector('.faq-a');
    if (!button || !panel) {
      return;
    }
    button.addEventListener('click', function () {
      var isOpen = button.getAttribute('aria-expanded') === 'true';
      faqItems.forEach(function (other) {
        if (other === item && !isOpen) {
          return;
        }
        var otherButton = other.querySelector('.faq-q');
        var otherPanel = other.querySelector('.faq-a');
        if (otherButton && otherPanel) {
          otherButton.setAttribute('aria-expanded', 'false');
          other.classList.remove('is-open');
          otherPanel.hidden = true;
        }
      });
      if (!isOpen) {
        button.setAttribute('aria-expanded', 'true');
        item.classList.add('is-open');
        panel.hidden = false;
      }
    });
  });

  /* Glass spotlight: a soft highlight follows the pointer across cards. */
  var spotSelector = '.feature-card, .track-card, .eco-card, .more-card, .download-card, .shot-frame, .dsh-panel, .cta-panel, .voice-slide, .faq-item, .sister-panel';
  var spotFrame = 0;
  var spotEvent = null;

  function applySpot() {
    spotFrame = 0;
    if (!spotEvent) {
      return;
    }
    var card = spotEvent.target && spotEvent.target.closest ? spotEvent.target.closest(spotSelector) : null;
    spotEvent = null;
    if (!card) {
      return;
    }
    var rect = card.getBoundingClientRect();
    if (!rect.width || !rect.height) {
      return;
    }
    var mx = Math.max(0, Math.min(100, ((spotEventX - rect.left) / rect.width) * 100));
    var my = Math.max(0, Math.min(100, ((spotEventY - rect.top) / rect.height) * 100));
    card.style.setProperty('--mx', mx.toFixed(1) + '%');
    card.style.setProperty('--my', my.toFixed(1) + '%');
  }

  var spotEventX = 0;
  var spotEventY = 0;

  if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
    document.addEventListener('pointermove', function (event) {
      if (reduceMotion.matches || event.pointerType === 'touch') {
        return;
      }
      spotEvent = event;
      spotEventX = event.clientX;
      spotEventY = event.clientY;
      if (!spotFrame) {
        spotFrame = window.requestAnimationFrame(applySpot);
      }
    }, { passive: true });
  }

  /* ==========================================================================
     Tutorial docs reader and hash routing
     ========================================================================== */
  var REPO_BLOB = 'https://github.com/xkk6663/kharon-ide/blob/main/';
  var SITE_TITLE = document.title;

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function resolveRepoPath(currentFile, target) {
    var base = currentFile.split('/');
    base.pop();
    var parts = base.concat(target.split('/'));
    var out = [];
    parts.forEach(function (part) {
      if (!part || part === '.') {
        return;
      }
      if (part === '..') {
        out.pop();
      } else {
        out.push(part);
      }
    });
    return out.join('/');
  }

  function renderMarkdown(md, doc, docsState, toc) {
    function resolveUrl(raw, isImage, stash) {
      if (!raw) {
        return '';
      }
      if (/^(https?:|mailto:|tel:|data:|#)/i.test(raw)) {
        return raw;
      }
      var hashIdx = raw.indexOf('#');
      var frag = '';
      if (hashIdx !== -1) {
        frag = raw.slice(hashIdx);
        raw = raw.slice(0, hashIdx);
      }
      var decoded = raw;
      try {
        decoded = decodeURIComponent(raw);
      } catch (error) {}
      if (decoded.indexOf('tut-assets/') === 0) {
        return raw + frag;
      }
      var resolved = resolveRepoPath(doc.file, decoded);
      if (!isImage && /\.md$/i.test(resolved)) {
        var targetDoc = docsState.byFile[resolved];
        if (targetDoc) {
          return '#/docs/' + encodeURIComponent(targetDoc.id);
        }
      }
      if (isImage) {
        return raw;
      }
      return REPO_BLOB + resolved.split('/').map(encodeURIComponent).join('/') + frag;
    }

    var RAW_INLINE_TAGS = {
      sub: 1, sup: 1, br: 1, kbd: 1, mark: 1, small: 1,
      b: 1, i: 1, u: 1, s: 1, em: 1, strong: 1, del: 1, span: 1, img: 1
    };

    function sanitizeRawTag(raw) {
      var parsed = /^<\s*(\/?)\s*([a-zA-Z][a-zA-Z0-9-]*)([\s\S]*?)\/?>$/.exec(raw);
      if (!parsed) {
        return null;
      }
      var closing = parsed[1] === '/';
      var tag = parsed[2].toLowerCase();
      var rest = parsed[3] || '';
      if (!RAW_INLINE_TAGS[tag]) {
        return null;
      }
      if (closing) {
        return '</' + tag + '>';
      }
      if (tag === 'br') {
        return '<br>';
      }
      if (tag === 'img') {
        var srcMatch = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(rest);
        if (!srcMatch) {
          return null;
        }
        var src = srcMatch[1] != null ? srcMatch[1] : (srcMatch[2] != null ? srcMatch[2] : srcMatch[3]);
        var altMatch = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(rest);
        var alt = altMatch ? (altMatch[1] != null ? altMatch[1] : (altMatch[2] != null ? altMatch[2] : altMatch[3])) : '';
        var widthMatch = /\bwidth\s*=\s*"?(\d+(?:\.\d+)?%?)/i.exec(rest);
        return '<img src="' + escapeHtml(resolveUrl(src, true, null)) + '" alt="' + escapeHtml(alt) + '" loading="lazy" decoding="async"' + (widthMatch ? ' width="' + widthMatch[1] + '"' : '') + '>';
      }
      return '<' + tag + '>';
    }

    function inline(text) {
      var stash = [];
      var value = String(text);
      value = value.replace(/`([^`]+)`/g, function (_, code) {
        stash.push('<code>' + escapeHtml(code) + '</code>');
        return '\u0000' + (stash.length - 1) + '\u0000';
      });
      value = value.replace(/<((?:https?:\/\/|mailto:)[^<>\s]+)>/g, function (_, url) {
        var safeUrl = escapeHtml(url);
        stash.push('<a href="' + safeUrl + '" target="_blank" rel="noopener noreferrer">' + safeUrl + '</a>');
        return '\u0000' + (stash.length - 1) + '\u0000';
      });
      value = value.replace(/<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^<>]*?)?\/?>/g, function (match) {
        var safe = sanitizeRawTag(match);
        if (!safe) {
          return match;
        }
        stash.push(safe);
        return '\u0000' + (stash.length - 1) + '\u0000';
      });
      value = escapeHtml(value);
      value = value.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, function (_, alt, url) {
        return '<img src="' + resolveUrl(url, true, stash) + '" alt="' + alt + '" loading="lazy" decoding="async">';
      });
      value = value.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, function (_, label, url) {
        var href = resolveUrl(url, false, stash);
        var ext = /^https?:/i.test(href);
        return '<a href="' + href + '"' + (ext ? ' target="_blank" rel="noopener noreferrer"' : '') + '>' + label + '</a>';
      });
      value = value.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      value = value.replace(/__([^_]+)__/g, '<strong>$1</strong>');
      value = value.replace(/~~([^~]+)~~/g, '<del>$1</del>');
      value = value.replace(/\*([^*]+)\*/g, '<em>$1</em>');
      value = value.replace(/\u0000(\d+)\u0000/g, function (_, idx) {
        return stash[Number(idx)] || '';
      });
      return value;
    }

    var lines = String(md || '').replace(/\r\n?/g, '\n').split('\n');

    function isBlank(line) {
      return !line || /^\s*$/.test(line);
    }

    function parseList(start, baseIndent) {
      var first = /^(\s*)([-*+]|\d+\.)\s+(.*)$/.exec(lines[start]);
      var ordered = /^\d+\./.test(first[2]);
      var tag = ordered ? 'ol' : 'ul';
      var items = [];
      var i = start;
      while (i < lines.length) {
        var line = lines[i];
        if (isBlank(line)) {
          var j = i + 1;
          while (j < lines.length && isBlank(lines[j])) {
            j++;
          }
          if (j < lines.length) {
            var blankNext = /^(\s*)([-*+]|\d+\.)\s+(.*)$/.exec(lines[j]);
            if (blankNext && blankNext[1].replace(/\t/g, '  ').length >= baseIndent) {
              i = j;
              continue;
            }
          }
          break;
        }
        var item = /^(\s*)([-*+]|\d+\.)\s+(.*)$/.exec(line);
        if (!item) {
          break;
        }
        var indent = item[1].replace(/\t/g, '  ').length;
        if (indent < baseIndent) {
          break;
        }
        if (indent > baseIndent && items.length) {
          var nested = parseList(i, indent);
          items[items.length - 1] += nested.html;
          i = nested.next;
          continue;
        }
        var content = item[3];
        var task = /^\[([ xX])\]\s+(.*)$/.exec(content);
        if (task) {
          content = '<input type="checkbox" disabled' + (task[1].toLowerCase() === 'x' ? ' checked' : '') + '> ' + inline(task[2]);
        } else {
          content = inline(content);
        }
        var itemHtml = content;
        i++;
        while (i < lines.length) {
          var continuation = lines[i];
          if (isBlank(continuation)) {
            break;
          }
          var nextItem = /^(\s*)([-*+]|\d+\.)\s+/.exec(continuation);
          if (nextItem && nextItem[1].replace(/\t/g, '  ').length <= baseIndent) {
            break;
          }
          if (/^(#{1,6}\s|```|>\s?|\||\s*<details\b|\s*<\/details>)/i.test(continuation.trim())) {
            break;
          }
          var cIndent = continuation.match(/^\s*/)[0].replace(/\t/g, '  ').length;
          if (cIndent > baseIndent) {
            itemHtml += '<br>' + inline(continuation.trim());
            i++;
          } else {
            break;
          }
        }
        items.push(itemHtml);
      }
      return {
        html: '<' + tag + '>' + items.map(function (item) {
          return '<li>' + item + '</li>';
        }).join('') + '</' + tag + '>',
        next: i
      };
    }

    function renderBlocks(blockLines) {
      var savedLines = lines;
      lines = blockLines;
      var out = [];
      var i = 0;
      while (i < lines.length) {
        var line = lines[i];
        if (isBlank(line)) {
          i++;
          continue;
        }
        var centerSingle = /^\s*<(p|div)\s+align\s*=\s*["']?center["']?\s*>([\s\S]*?)<\/\1>\s*$/i.exec(line);
        if (centerSingle) {
          var singleTag = centerSingle[1].toLowerCase();
          var singleInner = centerSingle[2].trim();
          out.push(singleTag === 'p'
            ? '<p class="md-center">' + inline(singleInner) + '</p>'
            : '<div class="md-center">' + renderBlocks([singleInner]) + '</div>');
          i++;
          continue;
        }
        var centerOpen = /^\s*<(p|div)\s+align\s*=\s*["']?center["']?\s*>\s*$/i.exec(line);
        if (centerOpen) {
          var blockTag = centerOpen[1].toLowerCase();
          var closeRe = new RegExp('^\\s*</\\s*' + blockTag + '\\s*>\\s*$', 'i');
          var centerLines = [];
          i++;
          while (i < lines.length && !closeRe.test(lines[i])) {
            centerLines.push(lines[i]);
            i++;
          }
          if (i < lines.length) {
            i++;
          }
          if (blockTag === 'p') {
            var joined = centerLines.join(' ').replace(/\s+/g, ' ').trim();
            out.push('<p class="md-center">' + inline(joined) + '</p>');
          } else {
            out.push('<div class="md-center">' + renderBlocks(centerLines) + '</div>');
          }
          continue;
        }
        var fence = /^```([\w#+.-]*)\s*$/.exec(line);
        if (fence) {
          var lang = fence[1] || '';
          var code = [];
          i++;
          while (i < lines.length && !/^```\s*$/.test(lines[i])) {
            code.push(lines[i]);
            i++;
          }
          if (i < lines.length) {
            i++;
          }
          out.push('<pre' + (lang ? ' data-lang="' + escapeHtml(lang) + '"' : '') + '><code>' + escapeHtml(code.join('\n')) + '</code></pre>');
          continue;
        }
        if (/^\s*<details\b/i.test(line)) {
          var body = [];
          i++;
          while (i < lines.length && !/^\s*<\/details>\s*$/i.test(lines[i])) {
            body.push(lines[i]);
            i++;
          }
          if (i < lines.length) {
            i++;
          }
          var summary = '';
          var inner = [];
          body.forEach(function (row) {
            var sm = /^\s*<summary>(.*?)<\/summary>\s*$/i.exec(row);
            if (sm && !summary) {
              summary = sm[1];
            } else {
              inner.push(row);
            }
          });
          out.push('<details><summary>' + inline(summary || '展开查看') + '</summary>' + renderBlocks(inner) + '</details>');
          continue;
        }
        var heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
        if (heading) {
          var level = heading[1].length;
          var htext = inline(heading[2]);
          var hid = '';
          if (toc && (level === 2 || level === 3)) {
            hid = 'sec-' + (toc.length + 1);
            toc.push({
              id: hid,
              text: heading[2].replace(/[`*_~]/g, '').trim(),
              level: level
            });
          }
          out.push('<h' + level + (hid ? ' id="' + hid + '"' : '') + '>' + htext + '</h' + level + '>');
          i++;
          continue;
        }
        if (/^\*{3}\s/.test(line.trim())) {
          var logLines = [];
          while (i < lines.length && /^\*{3}\s/.test(lines[i].trim())) {
            logLines.push(lines[i].trim());
            i++;
          }
          out.push('<pre data-lang="log"><code>' + escapeHtml(logLines.join('\n')) + '</code></pre>');
          continue;
        }
        if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
          out.push('<hr>');
          i++;
          continue;
        }
        if (line.indexOf('|') !== -1 && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
          var parseRow = function (row) {
            return row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(function (cell) {
              return inline(cell.trim());
            });
          };
          var headers = parseRow(line);
          var aligns = lines[i + 1].trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(function (cell) {
            cell = cell.trim();
            if (/^:.*:$/.test(cell)) {
              return 'center';
            }
            if (/^:/.test(cell)) {
              return 'left';
            }
            if (/:$/.test(cell)) {
              return 'right';
            }
            return '';
          });
          i += 2;
          var rows = [];
          while (i < lines.length && lines[i].indexOf('|') !== -1 && !isBlank(lines[i])) {
            rows.push(parseRow(lines[i]));
            i++;
          }
          var table = '<table><thead><tr>' + headers.map(function (cell, idx) {
            return '<th' + (aligns[idx] ? ' style="text-align:' + aligns[idx] + '"' : '') + '>' + cell + '</th>';
          }).join('') + '</tr></thead><tbody>';
          rows.forEach(function (row) {
            table += '<tr>' + headers.map(function (_, idx) {
              return '<td' + (aligns[idx] ? ' style="text-align:' + aligns[idx] + '"' : '') + '>' + (row[idx] || '') + '</td>';
            }).join('') + '</tr>';
          });
          table += '</tbody></table>';
          out.push(table);
          continue;
        }
        if (/^\s*>/.test(line)) {
          var quote = [];
          while (i < lines.length && /^\s*>/.test(lines[i])) {
            quote.push(lines[i].replace(/^\s*>\s?/, ''));
            i++;
          }
          out.push('<blockquote>' + renderBlocks(quote) + '</blockquote>');
          continue;
        }
        if (/^(\s*)([-*+]|\d+\.)\s+/.test(line)) {
          var listIndent = line.match(/^\s*/)[0].replace(/\t/g, '  ').length;
          var parsedList = parseList(i, listIndent);
          out.push(parsedList.html);
          i = parsedList.next;
          continue;
        }
        var paragraph = [line.trim()];
        i++;
        while (i < lines.length && !isBlank(lines[i])) {
          var nextLine = lines[i];
          if (/^(#{1,6}\s|```|>\s?|\||\s*<details\b|\s*<\/details>|\s*<p\s+align\s*=|\s*<div\s+align\s*=|(\s*)([-*+]|\d+\.)\s+|(\s*)(-{3,}|\*{3,}|_{3,})\s*$)/i.test(nextLine)) {
            break;
          }
          paragraph.push(nextLine.trim());
          i++;
        }
        out.push('<p>' + inline(paragraph.join(' ')) + '</p>');
      }
      lines = savedLines;
      return out.join('\n');
    }

    return renderBlocks(lines);
  }

  var docsEls = {
    shell: document.getElementById('docsShell'),
    rail: document.getElementById('docsRail'),
    railHint: document.getElementById('docRailHint'),
    railCollapse: document.getElementById('docsRailCollapse'),
    railEdge: document.getElementById('docsRailEdge'),
    railOpen: document.getElementById('docsRailOpen'),
    railResizer: document.getElementById('docsRailResizer'),
    tocCollapse: document.getElementById('docsTocCollapse'),
    tocEdge: document.getElementById('docsTocEdge'),
    tocResizer: document.getElementById('docsTocResizer'),
    allLink: document.getElementById('docsAllLink'),
    search: document.getElementById('docSearch'),
    list: document.getElementById('docList'),
    overview: document.getElementById('docOverview'),
    sections: document.getElementById('docSections'),
    heroMeta: document.getElementById('docsHeroMeta'),
    cards: document.getElementById('docCards'),
    sectionView: document.getElementById('docSection'),
    sectionBanner: document.getElementById('sectionBanner'),
    sectionBack: document.getElementById('sectionBack'),
    sectionIcon: document.getElementById('sectionIcon'),
    sectionEyebrow: document.getElementById('sectionEyebrow'),
    sectionTitle: document.getElementById('sectionTitle'),
    sectionDesc: document.getElementById('sectionDesc'),
    sectionStats: document.getElementById('sectionStats'),
    sectionSwitch: document.getElementById('sectionSwitch'),
    sectionDocs: document.getElementById('sectionDocs'),
    view: document.getElementById('docView'),
    body: document.getElementById('docBody'),
    meta: document.getElementById('docMeta'),
    github: document.getElementById('docGithub'),
    pager: document.getElementById('docPager'),
    back: document.getElementById('docBack'),
    sectionChip: document.getElementById('docSectionChip'),
    sectionChipText: document.getElementById('docSectionChipText'),
    tocBody: document.getElementById('docTocBody'),
    tocCount: document.getElementById('tocCount'),
    backdrop: document.getElementById('docsBackdrop')
  };

  var DOCS_RAIL_MIN = 236;
  var DOCS_RAIL_MAX = 440;
  var DOCS_RAIL_DEFAULT = 292;
  var DOCS_TOC_MIN = 180;
  var DOCS_TOC_MAX = 330;
  var DOCS_TOC_DEFAULT = 224;

  var docsStore = {
    get: function (key) {
      try {
        return window.localStorage.getItem(key);
      } catch (error) {
        return null;
      }
    },
    set: function (key, value) {
      try {
        window.localStorage.setItem(key, value);
      } catch (error) {}
    }
  };

  function docsClamp(value, min, max) {
    return Math.min(max, Math.max(min, Math.round(value)));
  }

  var storedRailW = parseInt(docsStore.get('kharon.docs.railW'), 10);
  var storedTocW = parseInt(docsStore.get('kharon.docs.tocW'), 10);
  var storedCollapsed = [];
  try {
    storedCollapsed = JSON.parse(docsStore.get('kharon.docs.collapsedGroups') || '[]');
    if (!Array.isArray(storedCollapsed)) {
      storedCollapsed = [];
    }
  } catch (error) {
    storedCollapsed = [];
  }

  var docsState = {
    loaded: false,
    loading: null,
    data: null,
    byId: {},
    byFile: {},
    bySection: {},
    sectionsById: {},
    sectionOrder: [],
    flat: [],
    query: '',
    mode: 'overview',
    currentId: null,
    currentSection: null,
    openToken: 0,
    bodyCache: {},
    collapsedGroups: {},
    railW: docsClamp(isNaN(storedRailW) ? DOCS_RAIL_DEFAULT : storedRailW, DOCS_RAIL_MIN, DOCS_RAIL_MAX),
    tocW: docsClamp(isNaN(storedTocW) ? DOCS_TOC_DEFAULT : storedTocW, DOCS_TOC_MIN, DOCS_TOC_MAX),
    railCollapsed: docsStore.get('kharon.docs.railCollapsed') === '1',
    tocCollapsed: docsStore.get('kharon.docs.tocCollapsed') === '1',
    tocTargets: [],
    tocTick: false,
    totalMinutes: 0
  };
  storedCollapsed.forEach(function (id) {
    if (typeof id === 'string' && id) {
      docsState.collapsedGroups[id] = true;
    }
  });

  function isDocsNarrow() {
    return window.matchMedia('(max-width: 960px)').matches;
  }

  function formatDocMinutes(minutes) {
    if (minutes >= 60) {
      var hours = minutes / 60;
      return (hours >= 10 ? Math.round(hours) : Math.round(hours * 10) / 10) + ' 小时';
    }
    return Math.max(1, Math.round(minutes)) + ' 分钟';
  }

  function applyDocsLayout() {
    if (docsEls.shell) {
      docsEls.shell.style.setProperty('--rail-w', docsState.railW + 'px');
      docsEls.shell.style.setProperty('--toc-w', docsState.tocW + 'px');
      docsEls.shell.classList.toggle('rail-collapsed', docsState.railCollapsed);
      docsEls.shell.classList.toggle('toc-collapsed', docsState.tocCollapsed);
    }
  }

  function syncDocsEdges() {
    var narrow = isDocsNarrow();
    var onDocs = currentViewKey === '/docs';
    if (docsEls.railEdge) {
      docsEls.railEdge.hidden = !(onDocs && !narrow && docsState.railCollapsed);
    }
    if (docsEls.tocEdge) {
      var noToc = docsEls.shell && docsEls.shell.classList.contains('no-toc');
      docsEls.tocEdge.hidden = !(onDocs && !narrow && docsState.tocCollapsed && !noToc);
    }
  }

  function setRailCollapsed(collapsed) {
    docsState.railCollapsed = Boolean(collapsed);
    docsStore.set('kharon.docs.railCollapsed', docsState.railCollapsed ? '1' : '0');
    applyDocsLayout();
    syncDocsEdges();
  }

  function setTocCollapsed(collapsed) {
    docsState.tocCollapsed = Boolean(collapsed);
    docsStore.set('kharon.docs.tocCollapsed', docsState.tocCollapsed ? '1' : '0');
    applyDocsLayout();
    syncDocsEdges();
  }

  function closeDocsRail() {
    if (docsEls.shell) {
      docsEls.shell.classList.remove('rail-open');
    }
    if (docsEls.backdrop) {
      docsEls.backdrop.hidden = true;
    }
    if (docsEls.railOpen) {
      docsEls.railOpen.setAttribute('aria-expanded', 'false');
    }
  }

  function setGroupCollapsed(sectionId, collapsed) {
    if (collapsed) {
      docsState.collapsedGroups[sectionId] = true;
    } else {
      delete docsState.collapsedGroups[sectionId];
    }
    docsStore.set('kharon.docs.collapsedGroups', JSON.stringify(Object.keys(docsState.collapsedGroups)));
    if (!docsEls.list) {
      return;
    }
    var groupEl = docsEls.list.querySelector('.doc-group-acc[data-group-id="' + sectionId + '"]');
    if (!groupEl) {
      return;
    }
    groupEl.classList.toggle('is-collapsed', collapsed);
    var btn = groupEl.querySelector('[data-group-toggle]');
    if (btn) {
      btn.setAttribute('aria-expanded', String(!collapsed));
    }
    var body = groupEl.querySelector('.doc-group-body');
    if (body) {
      body.hidden = collapsed;
    }
  }

  function renderDocList() {
    if (!docsEls.list || !docsState.data) {
      return;
    }
    var query = docsState.query.trim().toLowerCase();
    var activeSection = docsState.currentSection;
    var scrollTop = docsEls.list.scrollTop;
    var html = '';
    var shown = 0;

    function itemHtml(doc) {
      var active = docsState.currentId === doc.id ? ' is-active' : '';
      return '<button class="doc-item' + active + '" type="button" data-doc-id="' + escapeHtml(doc.id) + '">' +
        '<span class="dn">' + escapeHtml(doc.num) + '</span>' +
        '<span class="doc-item-copy"><span class="dt">' + escapeHtml(doc.name) + '</span>' +
        '<span class="dm">' + doc.minutes + ' min' + (doc.part ? ' · ' + escapeHtml(doc.part) : '') + '</span></span>' +
        '</button>';
    }

    docsState.sectionOrder.forEach(function (sectionId) {
      var section = docsState.sectionsById[sectionId];
      if (!section) {
        return;
      }
      var allDocs = docsState.bySection[sectionId] || [];
      var docs = allDocs;
      if (query) {
        var sectionMatch = (section.name + ' ' + section.desc + ' ' + (section.parts || []).map(function (p) { return p.name; }).join(' ')).toLowerCase().indexOf(query) !== -1;
        if (!sectionMatch) {
          docs = allDocs.filter(function (doc) {
            return doc._hay.indexOf(query) !== -1;
          });
        }
      }
      if (!docs.length) {
        return;
      }
      var collapsed = !query && Boolean(docsState.collapsedGroups[sectionId]);
      var current = activeSection === sectionId;
      html += '<div class="doc-group-acc tone-' + section.tone + (collapsed ? ' is-collapsed' : '') + (current ? ' is-current' : '') + '" data-group-id="' + section.id + '">';
      html += '<div class="doc-group-head">';
      html += '<button class="doc-group-toggle" type="button" data-group-toggle="' + section.id + '" aria-expanded="' + String(!collapsed) + '" aria-label="折叠或展开 ' + escapeHtml(section.name) + '"><svg class="icon" aria-hidden="true"><use href="#i-chevron-down"></use></svg></button>';
      html += '<a class="doc-group-link" href="#/section/' + section.id + '" data-section-link="' + section.id + '"><span class="doc-group-dot"></span><span class="doc-group-name">' + escapeHtml(section.name) + '</span><span class="doc-group-count">' + docs.length + '</span></a>';
      html += '</div>';
      html += '<div class="doc-group-body"' + (collapsed ? ' hidden' : '') + '>';
      var parts = section.parts || [];
      if (parts.length > 1) {
        parts.forEach(function (part) {
          var partDocs = docs.filter(function (doc) {
            return doc.part === part.name;
          });
          if (!partDocs.length) {
            return;
          }
          html += '<div class="doc-list-part"><span>' + escapeHtml(part.name) + '</span><span>' + partDocs.length + '</span></div>';
          partDocs.forEach(function (doc) {
            html += itemHtml(doc);
          });
        });
      } else {
        docs.forEach(function (doc) {
          html += itemHtml(doc);
        });
      }
      html += '</div></div>';
      shown += docs.length;
    });

    if (!shown) {
      html = '<p class="doc-empty">没有匹配「' + escapeHtml(docsState.query) + '」的教程。</p>';
    }
    docsEls.list.innerHTML = html;
    docsEls.list.scrollTop = scrollTop;
    if (docsEls.railHint) {
      docsEls.railHint.textContent = query ? shown + ' / ' + docsState.flat.length : docsState.flat.length + ' 篇';
    }
    var activeItem = docsEls.list.querySelector('.doc-item.is-active');
    if (activeItem) {
      var itemRect = activeItem.getBoundingClientRect();
      var listRect = docsEls.list.getBoundingClientRect();
      if (itemRect.top < listRect.top || itemRect.bottom > listRect.bottom) {
        docsEls.list.scrollTop += itemRect.top - listRect.top - listRect.height / 2 + itemRect.height / 2;
      }
    }
  }

  function docCardHtml(doc) {
    var meta = doc.minutes + ' min';
    if (doc.part) {
      meta = doc.part + ' · ' + meta;
    }
    return '<a class="doc-card" href="#/docs/' + encodeURIComponent(doc.id) + '" data-doc-id="' + escapeHtml(doc.id) + '">' +
      '<span class="dc-n">' + escapeHtml(doc.num) + '</span>' +
      '<h4>' + escapeHtml(doc.name) + '</h4>' +
      '<p>' + escapeHtml(doc.desc || '点击阅读教程全文') + '</p>' +
      '<span class="dc-meta">' + escapeHtml(meta) + '</span>' +
      '</a>';
  }

  function filterDocsForQuery(section, docs) {
    var query = docsState.query.trim().toLowerCase();
    if (!query) {
      return docs;
    }
    var sectionMatch = (section.name + ' ' + section.desc + ' ' + (section.parts || []).map(function (p) { return p.name; }).join(' ')).toLowerCase().indexOf(query) !== -1;
    if (sectionMatch) {
      return docs;
    }
    return docs.filter(function (doc) {
      return doc._hay.indexOf(query) !== -1;
    });
  }

  function renderHeroMeta() {
    if (!docsEls.heroMeta) {
      return;
    }
    var secCount = docsState.sectionOrder.length;
    docsEls.heroMeta.innerHTML = '<span><b>' + secCount + '</b> 个部分</span>' +
      '<span><b>' + docsState.flat.length + '</b> 篇教程</span>' +
      '<span>约 <b>' + formatDocMinutes(docsState.totalMinutes) + '</b></span>';
  }

  function renderSectionEntries() {
    if (!docsEls.sections) {
      return;
    }
    var html = '';
    docsState.sectionOrder.forEach(function (sectionId, index) {
      var section = docsState.sectionsById[sectionId];
      if (!section) {
        return;
      }
      var parts = (section.parts || []).map(function (part) {
        return '<span>' + escapeHtml(part.name) + ' · ' + part.count + '</span>';
      }).join('');
      html += '<article class="sec-entry tone-' + section.tone + '" data-section-card="' + section.id + '">' +
        '<div class="sec-entry-top">' +
          '<span class="sec-entry-icon"><svg class="icon" aria-hidden="true"><use href="#' + section.icon + '"></use></svg></span>' +
          '<span class="sec-entry-no">' + String(index + 1).padStart(2, '0') + '</span>' +
          '<span class="sec-entry-count">' + section.count + ' 篇 · 约 ' + formatDocMinutes(section.minutes) + '</span>' +
        '</div>' +
        '<h2>' + escapeHtml(section.name) + '</h2>' +
        '<p class="sec-entry-desc">' + escapeHtml(section.desc) + '</p>' +
        (parts ? '<div class="sec-entry-parts">' + parts + '</div>' : '') +
        '<a class="sec-entry-btn" href="#/section/' + section.id + '" data-section-entry="' + section.id + '">' +
          '<svg class="icon" aria-hidden="true"><use href="#' + section.icon + '"></use></svg>' +
          '<span>' + escapeHtml(section.entry) + '</span>' +
          '<svg class="icon sec-entry-arrow" aria-hidden="true"><use href="#i-arrow-right"></use></svg>' +
        '</a>' +
        '</article>';
    });
    docsEls.sections.innerHTML = html;
  }

  function renderOverviewSearchCards() {
    if (!docsEls.cards) {
      return;
    }
    var html = '';
    docsState.sectionOrder.forEach(function (sectionId) {
      var section = docsState.sectionsById[sectionId];
      if (!section) {
        return;
      }
      var docs = filterDocsForQuery(section, docsState.bySection[sectionId] || []);
      if (!docs.length) {
        return;
      }
      html += '<section class="doc-group tone-' + section.tone + '"><h2 class="doc-group-title"><span class="doc-group-dot"></span>' + escapeHtml(section.name) + '<span>' + docs.length + ' 篇</span></h2><div class="doc-cards">';
      docs.forEach(function (doc) {
        html += docCardHtml(doc);
      });
      html += '</div></section>';
    });
    if (!html) {
      html = '<p class="doc-empty">没有匹配「' + escapeHtml(docsState.query) + '」的教程。</p>';
    }
    docsEls.cards.innerHTML = html;
  }

  function renderOverview() {
    if (!docsEls.overview || !docsEls.view) {
      return;
    }
    docsState.openToken++;
    docsState.mode = 'overview';
    docsState.currentId = null;
    docsState.currentSection = null;
    docsState.tocTargets = [];
    docsEls.overview.hidden = false;
    docsEls.sectionView.hidden = true;
    docsEls.view.hidden = true;
    if (docsEls.shell) {
      docsEls.shell.classList.add('no-toc');
    }
    resetToc();
    renderHeroMeta();
    var hasQuery = Boolean(docsState.query.trim());
    if (docsEls.sections) {
      docsEls.sections.hidden = hasQuery;
    }
    if (docsEls.cards) {
      docsEls.cards.hidden = !hasQuery;
      if (hasQuery) {
        renderOverviewSearchCards();
      } else {
        docsEls.cards.innerHTML = '';
      }
    }
    if (!hasQuery) {
      renderSectionEntries();
    }
    renderDocList();
    syncDocsEdges();
  }

  function renderSectionDocs() {
    var section = docsState.currentSection ? docsState.sectionsById[docsState.currentSection] : null;
    if (!section || !docsEls.sectionDocs) {
      return;
    }
    var docs = docsState.bySection[section.id] || [];
    var filtered = filterDocsForQuery(section, docs);
    if (!filtered.length) {
      docsEls.sectionDocs.innerHTML = '<p class="doc-empty">没有匹配「' + escapeHtml(docsState.query) + '」的教程。</p>';
      return;
    }
    var html = '';
    var parts = section.parts || [];
    if (parts.length) {
      parts.forEach(function (part, idx) {
        var partDocs = filtered.filter(function (doc) {
          return doc.part === part.name;
        });
        if (!partDocs.length) {
          return;
        }
        html += '<section class="section-part"><div class="section-part-head"><span class="section-part-no">' +
          String(idx + 1).padStart(2, '0') + '</span><h2>' + escapeHtml(part.name) + '</h2><span class="section-part-count">' + partDocs.length + ' 篇</span></div><div class="doc-cards">';
        partDocs.forEach(function (doc) {
          html += docCardHtml(doc);
        });
        html += '</div></section>';
      });
    } else {
      html += '<div class="doc-cards">';
      filtered.forEach(function (doc) {
        html += docCardHtml(doc);
      });
      html += '</div>';
    }
    docsEls.sectionDocs.innerHTML = html;
  }

  function renderSectionView(sectionId) {
    var section = docsState.sectionsById[sectionId];
    if (!section) {
      return false;
    }
    docsState.openToken++;
    docsState.mode = 'section';
    docsState.currentId = null;
    docsState.currentSection = sectionId;
    docsState.tocTargets = [];
    docsEls.overview.hidden = true;
    docsEls.sectionView.hidden = false;
    docsEls.view.hidden = true;
    if (docsEls.shell) {
      docsEls.shell.classList.add('no-toc');
    }
    resetToc();
    var index = docsState.sectionOrder.indexOf(sectionId);
    if (docsEls.sectionBanner) {
      docsEls.sectionBanner.className = 'section-banner tone-' + section.tone;
    }
    if (docsEls.sectionIcon) {
      docsEls.sectionIcon.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#' + section.icon + '"></use></svg>';
    }
    if (docsEls.sectionEyebrow) {
      docsEls.sectionEyebrow.textContent = '教程分区 ' + String(index + 1).padStart(2, '0') + ' / ' + String(docsState.sectionOrder.length).padStart(2, '0');
    }
    if (docsEls.sectionTitle) {
      docsEls.sectionTitle.textContent = section.name;
    }
    if (docsEls.sectionDesc) {
      docsEls.sectionDesc.textContent = section.desc;
    }
    if (docsEls.sectionStats) {
      docsEls.sectionStats.innerHTML = '<span><b>' + section.count + '</b> 篇教程</span><span>约 <b>' + formatDocMinutes(section.minutes) + '</b></span>' +
        ((section.parts || []).length ? '<span><b>' + section.parts.length + '</b> 个小节</span>' : '');
    }
    if (docsEls.sectionSwitch) {
      docsEls.sectionSwitch.innerHTML = docsState.sectionOrder.map(function (id) {
        var item = docsState.sectionsById[id];
        return '<a class="sec-pill tone-' + item.tone + (id === sectionId ? ' is-active' : '') + '" href="#/section/' + id + '" data-section-pill="' + id + '"><i></i>' + escapeHtml(item.name) + '</a>';
      }).join('');
    }
    if (docsEls.sectionDocs) {
      docsEls.sectionDocs.className = 'section-docs tone-' + section.tone;
    }
    renderSectionDocs();
    renderDocList();
    document.title = section.name + ' · 教程 · Kharon';
    syncDocsEdges();
    return true;
  }

  function resetToc() {
    if (docsEls.tocBody) {
      docsEls.tocBody.innerHTML = '';
    }
    if (docsEls.tocCount) {
      docsEls.tocCount.textContent = '';
    }
  }

  function setTocActive(id) {
    if (!docsEls.tocBody) {
      return;
    }
    docsEls.tocBody.querySelectorAll('[data-toc]').forEach(function (link) {
      link.classList.toggle('is-active', link.getAttribute('data-toc') === id);
    });
  }

  function spyToc() {
    if (!docsState.tocTargets.length || currentViewKey !== '/docs' || docsState.mode !== 'doc') {
      return;
    }
    var scrollY = window.scrollY || window.pageYOffset || 0;
    var line = scrollY + 150;
    var activeId = docsState.tocTargets[0].id;
    docsState.tocTargets.forEach(function (el) {
      var top = el.getBoundingClientRect().top + scrollY;
      if (top <= line) {
        activeId = el.id;
      }
    });
    setTocActive(activeId);
    if (docsEls.tocBody) {
      var activeLink = docsEls.tocBody.querySelector('[data-toc="' + activeId + '"]');
      if (activeLink) {
        var linkRect = activeLink.getBoundingClientRect();
        var boxRect = docsEls.tocBody.getBoundingClientRect();
        if (linkRect.top < boxRect.top || linkRect.bottom > boxRect.bottom) {
          docsEls.tocBody.scrollTop += linkRect.top - boxRect.top - boxRect.height / 2 + linkRect.height / 2;
        }
      }
    }
  }

  window.addEventListener('scroll', function () {
    if (docsState.tocTick) {
      return;
    }
    docsState.tocTick = true;
    window.requestAnimationFrame(function () {
      docsState.tocTick = false;
      spyToc();
    });
  }, { passive: true });

  function renderDoc(doc) {
    var section = docsState.sectionsById[doc.section];
    docsState.mode = 'doc';
    docsState.currentId = doc.id;
    docsState.currentSection = doc.section;
    docsEls.overview.hidden = true;
    docsEls.sectionView.hidden = true;
    docsEls.view.hidden = false;
    var toc = [];
    docsEls.body.innerHTML = renderMarkdown(docsState.bodyCache[doc.id] || '', doc, docsState, toc);
    if (docsEls.meta) {
      var metaParts = [section ? section.name : ''];
      if (doc.part) {
        metaParts.push(doc.part);
      }
      metaParts.push(doc.minutes + ' 分钟');
      metaParts.push(doc.chars + ' 字');
      docsEls.meta.textContent = metaParts.filter(Boolean).join(' · ');
    }
    if (docsEls.github) {
      docsEls.github.href = REPO_BLOB + doc.file.split('/').map(encodeURIComponent).join('/');
    }
    if (docsEls.sectionChip && section) {
      docsEls.sectionChip.className = 'doc-section-chip tone-' + section.tone;
      docsEls.sectionChip.setAttribute('data-section', section.id);
    }
    if (docsEls.sectionChipText && section) {
      docsEls.sectionChipText.textContent = section.name;
    }
    document.title = doc.name + ' · 教程 · Kharon';

    docsState.tocTargets = [];
    if (toc.length && docsEls.tocBody) {
      docsEls.shell.classList.remove('no-toc');
      docsEls.tocBody.innerHTML = toc.map(function (item) {
        return '<a href="#' + item.id + '" data-toc="' + item.id + '"' + (item.level === 3 ? ' class="lv3"' : '') + '>' + escapeHtml(item.text) + '</a>';
      }).join('');
      docsState.tocTargets = toc.map(function (item) {
        return document.getElementById(item.id);
      }).filter(Boolean);
      if (docsEls.tocCount) {
        docsEls.tocCount.textContent = toc.length + ' 节';
      }
      if (docsState.tocTargets.length) {
        setTocActive(docsState.tocTargets[0].id);
      }
    } else {
      docsEls.shell.classList.add('no-toc');
      resetToc();
    }

    var list = docsState.bySection[doc.section] || docsState.flat;
    var index = list.indexOf(doc);
    var prevDoc = index > 0 ? list[index - 1] : null;
    var nextDoc = index >= 0 && index < list.length - 1 ? list[index + 1] : null;
    var pager = '';
    if (prevDoc) {
      pager += '<a class="prev" href="#/docs/' + encodeURIComponent(prevDoc.id) + '"><span class="pg-k">← 上一篇</span><span class="pg-t">' + escapeHtml(prevDoc.name) + '</span></a>';
    }
    if (nextDoc) {
      pager += '<a class="next" href="#/docs/' + encodeURIComponent(nextDoc.id) + '"><span class="pg-k">下一篇 →</span><span class="pg-t">' + escapeHtml(nextDoc.name) + '</span></a>';
    }
    docsEls.pager.innerHTML = pager;
    docsEls.pager.hidden = !pager;
    if (docsState.collapsedGroups[doc.section]) {
      delete docsState.collapsedGroups[doc.section];
      docsStore.set('kharon.docs.collapsedGroups', JSON.stringify(Object.keys(docsState.collapsedGroups)));
    }
    renderDocList();
    syncDocsEdges();
    spyToc();
  }

  function openDoc(doc) {
    var token = ++docsState.openToken;
    docsState.currentId = doc.id;
    docsState.currentSection = doc.section;
    var section = docsState.sectionsById[doc.section];
    document.title = doc.name + ' · 教程 · Kharon';
    if (docsEls.sectionChip && section) {
      docsEls.sectionChip.className = 'doc-section-chip tone-' + section.tone;
      docsEls.sectionChip.setAttribute('data-section', section.id);
    }
    if (docsEls.sectionChipText && section) {
      docsEls.sectionChipText.textContent = section.name;
    }
    if (docsState.collapsedGroups[doc.section]) {
      delete docsState.collapsedGroups[doc.section];
      docsStore.set('kharon.docs.collapsedGroups', JSON.stringify(Object.keys(docsState.collapsedGroups)));
    }
    renderDocList();
    if (Object.prototype.hasOwnProperty.call(docsState.bodyCache, doc.id)) {
      renderDoc(doc);
      return;
    }
    docsState.mode = 'doc';
    docsEls.overview.hidden = true;
    docsEls.sectionView.hidden = true;
    docsEls.view.hidden = false;
    docsEls.body.innerHTML = '<p class="doc-empty">正在加载教程正文…</p>';
    docsEls.pager.innerHTML = '';
    docsEls.pager.hidden = true;
    if (docsEls.meta) {
      docsEls.meta.textContent = (section ? section.name + ' · ' : '') + doc.minutes + ' 分钟 · ' + doc.chars + ' 字';
    }
    if (docsEls.shell) {
      docsEls.shell.classList.add('no-toc');
    }
    resetToc();
    var bodyUrl = 'data/docs/' + doc.id.split('/').map(encodeURIComponent).join('/') + '.json';
    fetch(bodyUrl).then(function (response) {
      if (!response.ok) {
        throw new Error('HTTP ' + response.status);
      }
      return response.json();
    }).then(function (data) {
      docsState.bodyCache[doc.id] = data && typeof data.md === 'string' ? data.md : '';
      if (token !== docsState.openToken || currentViewKey !== '/docs') {
        return;
      }
      renderDoc(doc);
    }).catch(function () {
      if (token !== docsState.openToken) {
        return;
      }
      docsEls.body.innerHTML = '<p class="doc-empty">教程正文加载失败，请前往 <a href="' + REPO_BLOB + doc.file + '" target="_blank" rel="noopener noreferrer">GitHub 原始文档</a> 阅读。</p>';
    });
  }

  function ensureDocs() {
    if (docsState.loaded) {
      return Promise.resolve(docsState.data);
    }
    if (docsState.loading) {
      return docsState.loading;
    }
    docsState.loading = fetch('data/docs-index.json').then(function (response) {
      if (!response.ok) {
        throw new Error('HTTP ' + response.status);
      }
      return response.json();
    }).then(function (data) {
      docsState.data = data;
      docsState.flat = data.docs || [];
      docsState.sectionsById = {};
      docsState.sectionOrder = [];
      docsState.bySection = {};
      docsState.byId = {};
      docsState.byFile = {};
      docsState.totalMinutes = 0;
      (data.sections || []).forEach(function (section) {
        docsState.sectionsById[section.id] = section;
        docsState.sectionOrder.push(section.id);
        docsState.bySection[section.id] = [];
      });
      docsState.flat.forEach(function (doc, index) {
        if (!doc.num) {
          doc.num = String(index + 1).padStart(2, '0');
        }
        doc._hay = (doc.name + ' ' + doc.title + ' ' + doc.desc + ' ' + doc.id + ' ' + doc.sectionName + ' ' + doc.part).toLowerCase();
        docsState.byId[doc.id] = doc;
        docsState.byFile[doc.file] = doc;
        if (!docsState.bySection[doc.section]) {
          docsState.bySection[doc.section] = [];
        }
        docsState.bySection[doc.section].push(doc);
        docsState.totalMinutes += doc.minutes || 0;
      });
      docsState.loaded = true;
      docsState.loading = null;
      return data;
    }, function (error) {
      docsState.loading = null;
      throw error;
    });
    return docsState.loading;
  }

  function redirectToDocsOverview() {
    try {
      window.history.replaceState(null, '', '#/docs');
    } catch (error) {
      window.location.hash = '#/docs';
    }
    renderOverview();
    document.title = SITE_TITLE;
  }

  function showDocsView(docId, sectionId) {
    if (!docsEls.shell) {
      return;
    }
    if (!docsState.loaded) {
      docsEls.overview.hidden = false;
      docsEls.sectionView.hidden = true;
      docsEls.view.hidden = true;
      if (docsEls.sections) {
        docsEls.sections.hidden = true;
      }
      if (docsEls.cards) {
        docsEls.cards.hidden = false;
        docsEls.cards.innerHTML = '<p class="doc-empty">正在加载教程文档…</p>';
      }
      ensureDocs().then(function () {
        if (currentViewKey !== '/docs') {
          return;
        }
        showDocsView(docId, sectionId);
      }).catch(function () {
        if (currentViewKey !== '/docs') {
          return;
        }
        docsEls.overview.hidden = false;
        docsEls.sectionView.hidden = true;
        docsEls.view.hidden = true;
        if (docsEls.sections) {
          docsEls.sections.hidden = true;
        }
        if (docsEls.cards) {
          docsEls.cards.hidden = false;
          docsEls.cards.innerHTML = '<p class="doc-empty">教程数据加载失败，请前往 <a href="https://github.com/xkk6663/kharon-ide/tree/main/docs/tutorials" target="_blank" rel="noopener noreferrer">GitHub 文档目录</a> 阅读。</p>';
        }
      });
      return;
    }
    if (docId) {
      var doc = docsState.byId[docId];
      if (!doc) {
        redirectToDocsOverview();
        return;
      }
      openDoc(doc);
      syncDocsEdges();
      return;
    }
    if (sectionId) {
      if (!renderSectionView(sectionId)) {
        redirectToDocsOverview();
      }
      return;
    }
    renderOverview();
    document.title = SITE_TITLE;
  }

  function bindDocsResizer(bar, options) {
    if (!bar) {
      return;
    }
    var dragging = false;
    var move = function (event) {
      if (dragging) {
        options.measure(event.clientX);
      }
    };
    var up = function () {
      if (!dragging) {
        return;
      }
      dragging = false;
      bar.classList.remove('on');
      document.body.classList.remove('docs-resizing');
      options.commit();
    };
    bar.addEventListener('pointerdown', function (event) {
      if (event.button) {
        return;
      }
      dragging = true;
      bar.classList.add('on');
      document.body.classList.add('docs-resizing');
      try {
        bar.setPointerCapture(event.pointerId);
      } catch (error) {}
      event.preventDefault();
    });
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', up);
    bar.addEventListener('pointercancel', up);
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    bar.addEventListener('dblclick', options.reset);
    bar.addEventListener('keydown', options.step);
  }

  function setRailWidth(width) {
    docsState.railW = docsClamp(width, DOCS_RAIL_MIN, DOCS_RAIL_MAX);
    if (docsEls.shell) {
      docsEls.shell.style.setProperty('--rail-w', docsState.railW + 'px');
    }
  }

  function setTocWidth(width) {
    docsState.tocW = docsClamp(width, DOCS_TOC_MIN, DOCS_TOC_MAX);
    if (docsEls.shell) {
      docsEls.shell.style.setProperty('--toc-w', docsState.tocW + 'px');
    }
  }

  bindDocsResizer(docsEls.railResizer, {
    measure: function (clientX) {
      if (!docsEls.shell) {
        return;
      }
      setRailWidth(clientX - docsEls.shell.getBoundingClientRect().left);
    },
    commit: function () {
      docsStore.set('kharon.docs.railW', String(docsState.railW));
    },
    reset: function () {
      setRailWidth(DOCS_RAIL_DEFAULT);
      docsStore.set('kharon.docs.railW', String(DOCS_RAIL_DEFAULT));
    },
    step: function (event) {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
        return;
      }
      event.preventDefault();
      setRailWidth(docsState.railW + (event.key === 'ArrowRight' ? 16 : -16));
      docsStore.set('kharon.docs.railW', String(docsState.railW));
    }
  });

  bindDocsResizer(docsEls.tocResizer, {
    measure: function (clientX) {
      if (!docsEls.shell) {
        return;
      }
      setTocWidth(docsEls.shell.getBoundingClientRect().right - clientX);
    },
    commit: function () {
      docsStore.set('kharon.docs.tocW', String(docsState.tocW));
    },
    reset: function () {
      setTocWidth(DOCS_TOC_DEFAULT);
      docsStore.set('kharon.docs.tocW', String(DOCS_TOC_DEFAULT));
    },
    step: function (event) {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
        return;
      }
      event.preventDefault();
      setTocWidth(docsState.tocW + (event.key === 'ArrowLeft' ? 16 : -16));
      docsStore.set('kharon.docs.tocW', String(docsState.tocW));
    }
  });

  applyDocsLayout();

  if (docsEls.railCollapse) {
    docsEls.railCollapse.addEventListener('click', function () {
      closeDocsRail();
      setRailCollapsed(true);
    });
  }
  if (docsEls.railEdge) {
    docsEls.railEdge.addEventListener('click', function () {
      setRailCollapsed(false);
    });
  }
  if (docsEls.tocCollapse) {
    docsEls.tocCollapse.addEventListener('click', function () {
      setTocCollapsed(true);
    });
  }
  if (docsEls.tocEdge) {
    docsEls.tocEdge.addEventListener('click', function () {
      setTocCollapsed(false);
    });
  }

  window.addEventListener('resize', function () {
    syncDocsEdges();
  }, { passive: true });

  /* Docs interactions */
  if (docsEls.search) {
    docsEls.search.addEventListener('input', function () {
      docsState.query = docsEls.search.value || '';
      if (!docsState.loaded || currentViewKey !== '/docs') {
        return;
      }
      if (docsState.mode === 'overview') {
        renderOverview();
      } else if (docsState.mode === 'section') {
        renderSectionDocs();
        renderDocList();
      } else {
        renderDocList();
      }
    });
  }

  if (docsEls.list) {
    docsEls.list.addEventListener('click', function (event) {
      var toggle = event.target.closest('[data-group-toggle]');
      if (toggle) {
        event.preventDefault();
        var gid = toggle.getAttribute('data-group-toggle');
        setGroupCollapsed(gid, !docsState.collapsedGroups[gid]);
        return;
      }
      var sectionLink = event.target.closest('.doc-group-link');
      if (sectionLink) {
        var sid = sectionLink.getAttribute('data-section-link');
        if (docsState.collapsedGroups[sid]) {
          setGroupCollapsed(sid, false);
        }
        var href = sectionLink.getAttribute('href');
        if (href && window.location.hash === href) {
          event.preventDefault();
          handleRoute({ scrollTop: true });
        }
        return;
      }
      var item = event.target.closest('.doc-item');
      if (!item) {
        return;
      }
      var id = item.getAttribute('data-doc-id');
      if (!id) {
        return;
      }
      closeDocsRail();
      var nextHash = '#/docs/' + encodeURIComponent(id);
      if (window.location.hash === nextHash) {
        handleRoute({ scrollTop: true });
      } else {
        window.location.hash = nextHash;
      }
    });
  }

  if (docsEls.back) {
    docsEls.back.addEventListener('click', function () {
      window.location.hash = '#/docs';
    });
  }

  if (docsEls.sectionBack) {
    docsEls.sectionBack.addEventListener('click', function () {
      window.location.hash = '#/docs';
    });
  }

  if (docsEls.sectionChip) {
    docsEls.sectionChip.addEventListener('click', function () {
      var sid = docsEls.sectionChip.getAttribute('data-section');
      if (sid) {
        window.location.hash = '#/section/' + sid;
      }
    });
  }

  if (docsEls.tocBody) {
    docsEls.tocBody.addEventListener('click', function (event) {
      var link = event.target.closest('[data-toc]');
      if (!link) {
        return;
      }
      event.preventDefault();
      var target = document.getElementById(link.getAttribute('data-toc'));
      if (target) {
        setTocActive(target.id);
        target.scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: 'start' });
      }
    });
  }

  if (docsEls.body) {
    docsEls.body.addEventListener('click', function (event) {
      var link = event.target.closest('a[href]');
      if (!link) {
        return;
      }
      var href = link.getAttribute('href') || '';
      if (href.charAt(0) === '#' && href.charAt(1) !== '/') {
        event.preventDefault();
        var target = document.getElementById(href.slice(1));
        if (target) {
          target.scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: 'start' });
        }
      }
    });
  }

  if (docsEls.railOpen) {
    docsEls.railOpen.addEventListener('click', function () {
      closeDocsRail();
      docsEls.shell.classList.add('rail-open');
      docsEls.railOpen.setAttribute('aria-expanded', 'true');
      if (docsEls.backdrop) {
        docsEls.backdrop.hidden = false;
      }
    });
  }

  if (docsEls.backdrop) {
    docsEls.backdrop.addEventListener('click', closeDocsRail);
  }

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && docsEls.shell && docsEls.shell.classList.contains('rail-open')) {
      closeDocsRail();
    }
  });

  /* Hash router */
  var viewEls = {
    '/': document.getElementById('view-home'),
    '/dsh': document.getElementById('view-dsh'),
    '/docs': document.getElementById('view-docs'),
    '/zephyr': document.getElementById('view-zephyr')
  };
  var currentViewKey = null;
  var routeLinks = Array.prototype.slice.call(document.querySelectorAll('a[data-route]'));

  function parseRoute() {
    var raw = window.location.hash || '#/';
    if (raw.charAt(0) === '#') {
      raw = raw.slice(1);
    }
    try {
      raw = decodeURIComponent(raw);
    } catch (error) {}
    if (!raw || raw === '/') {
      return { view: '/', anchor: null, doc: null, section: null };
    }
    if (raw.charAt(0) !== '/') {
      return { view: '/', anchor: raw, doc: null, section: null };
    }
    var parts = raw.split('/');
    if (parts[1] === 'section') {
      return { view: '/docs', doc: null, section: parts.slice(2).join('/') || null, anchor: null };
    }
    if (parts[1] === 'docs') {
      return { view: '/docs', doc: parts.slice(2).join('/') || null, section: null, anchor: null };
    }
    if (parts[1] === 'dsh' || parts[1] === 'zephyr') {
      return { view: '/' + parts[1], doc: null, section: null, anchor: null };
    }
    return { view: '/', anchor: raw.slice(1), doc: null, section: null };
  }

  function setActiveNav(viewKey) {
    routeLinks.forEach(function (link) {
      if (!link.closest('.nav-links, .mobile-links')) {
        return;
      }
      var route = link.getAttribute('data-route');
      var active = route === viewKey;
      link.classList.toggle('is-active', active);
      if (active) {
        link.setAttribute('aria-current', 'page');
      } else {
        link.removeAttribute('aria-current');
      }
    });
  }

  function showView(viewKey) {
    Object.keys(viewEls).forEach(function (key) {
      var el = viewEls[key];
      if (!el) {
        return;
      }
      var active = key === viewKey;
      el.hidden = !active;
      if (active) {
        el.classList.remove('view-enter');
        void el.offsetWidth;
        el.classList.add('view-enter');
      }
    });
  }

  function handleRoute(options) {
    options = options || {};
    var route = parseRoute();
    var viewKey = route.view;
    if (!viewEls[viewKey]) {
      viewKey = '/';
      route.view = '/';
    }
    var previous = currentViewKey;
    var previousDoc = docsState.currentId;
    var previousSection = docsState.currentSection;
    currentViewKey = viewKey;
    showView(viewKey);
    setActiveNav(viewKey);
    closeDocsRail();
    var changedDoc = false;
    if (viewKey === '/docs') {
      changedDoc = route.doc !== previousDoc || route.section !== previousSection;
      showDocsView(route.doc, route.section);
    } else {
      document.title = SITE_TITLE;
      syncDocsEdges();
    }
    var didScroll = false;
    if (route.anchor) {
      var target = document.getElementById(route.anchor);
      if (target) {
        window.requestAnimationFrame(function () {
          target.scrollIntoView({
            behavior: previous === viewKey && !reduceMotion.matches ? 'smooth' : 'auto',
            block: 'start'
          });
          requestScrollUpdate();
        });
        didScroll = true;
      }
    }
    if (!didScroll && (previous !== viewKey || options.scrollTop || (viewKey === '/docs' && changedDoc))) {
      window.scrollTo(0, 0);
    }
    window.requestAnimationFrame(requestScrollUpdate);
    try {
      window.dispatchEvent(new CustomEvent('kharon:viewchange', { detail: { view: viewKey } }));
    } catch (error) {}
  }

  window.addEventListener('hashchange', function () {
    handleRoute();
  });

  document.addEventListener('click', function (event) {
    var link = event.target.closest('a[data-route]');
    if (!link) {
      return;
    }
    var href = link.getAttribute('href');
    var current = window.location.hash || '#/';
    if (href === current) {
      event.preventDefault();
      handleRoute({ scrollTop: true });
    }
  });

  handleRoute();
  requestScrollUpdate();
})();
