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

    function inline(text) {
      var stash = [];
      var value = String(text);
      value = value.replace(/`([^`]+)`/g, function (_, code) {
        stash.push('<code>' + escapeHtml(code) + '</code>');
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
          if (/^(#{1,6}\s|```|>\s?|\||\s*<details\b|\s*<\/details>|(\s*)([-*+]|\d+\.)\s+|(\s*)(-{3,}|\*{3,}|_{3,})\s*$)/i.test(nextLine)) {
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
    search: document.getElementById('docSearch'),
    list: document.getElementById('docList'),
    overview: document.getElementById('docOverview'),
    cards: document.getElementById('docCards'),
    view: document.getElementById('docView'),
    body: document.getElementById('docBody'),
    meta: document.getElementById('docMeta'),
    github: document.getElementById('docGithub'),
    pager: document.getElementById('docPager'),
    back: document.getElementById('docBack'),
    tocBody: document.getElementById('docTocBody'),
    tocCount: document.getElementById('tocCount'),
    railOpen: document.getElementById('docsRailOpen'),
    backdrop: document.getElementById('docsBackdrop')
  };

  var docsState = {
    loaded: false,
    loading: null,
    data: null,
    byId: {},
    byFile: {},
    flat: [],
    query: '',
    currentId: null,
    openToken: 0,
    tocObserver: null,
    bodyCache: {}
  };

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

  function renderDocList() {
    if (!docsEls.list || !docsState.data) {
      return;
    }
    var query = docsState.query.trim().toLowerCase();
    var groups = docsState.data.groups || [];
    var html = '';
    var shown = 0;
    groups.forEach(function (group) {
      var docs = docsState.flat.filter(function (doc) {
        return doc.group === group.name && (!query || doc._hay.indexOf(query) !== -1);
      });
      if (!docs.length) {
        return;
      }
      html += '<div class="doc-list-group">' + escapeHtml(group.name) + ' · ' + docs.length + '</div>';
      docs.forEach(function (doc) {
        var active = docsState.currentId === doc.id ? ' is-active' : '';
        html += '<button class="doc-item' + active + '" type="button" data-doc-id="' + escapeHtml(doc.id) + '">' +
          '<span class="dn">' + doc._num + '</span>' +
          '<span><span class="dt">' + escapeHtml(doc.name) + '</span>' +
          '<span class="dm">' + doc.minutes + ' min · ' + escapeHtml(doc.group) + '</span></span>' +
          '</button>';
      });
      shown += docs.length;
    });
    if (!shown) {
      html = '<p class="doc-empty">没有匹配「' + escapeHtml(docsState.query) + '」的教程。</p>';
    }
    docsEls.list.innerHTML = html;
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

  function renderDocOverview() {
    if (!docsEls.overview || !docsEls.view) {
      return;
    }
    docsState.openToken++;
    docsState.currentId = null;
    docsEls.overview.hidden = false;
    docsEls.view.hidden = true;
    if (docsEls.shell) {
      docsEls.shell.classList.add('no-toc');
    }
    if (docsState.tocObserver) {
      docsState.tocObserver.disconnect();
      docsState.tocObserver = null;
    }
    var query = docsState.query.trim().toLowerCase();
    var groups = docsState.data.groups || [];
    var html = '';
    groups.forEach(function (group) {
      var docs = docsState.flat.filter(function (doc) {
        return doc.group === group.name && (!query || doc._hay.indexOf(query) !== -1);
      });
      if (!docs.length) {
        return;
      }
      html += '<section class="doc-group"><h2 class="doc-group-title">' + escapeHtml(group.name) + '<span>' + docs.length + ' 篇</span></h2><div class="doc-cards">';
      docs.forEach(function (doc) {
        html += '<a class="doc-card" href="#/docs/' + encodeURIComponent(doc.id) + '" data-doc-id="' + escapeHtml(doc.id) + '">' +
          '<span class="dc-n">' + doc._num + '</span>' +
          '<h4>' + escapeHtml(doc.name) + '</h4>' +
          '<p>' + escapeHtml(doc.desc || '点击阅读教程全文') + '</p>' +
          '<span class="dc-meta">' + doc.minutes + ' min · ' + escapeHtml(doc.title === doc.name ? doc.group : doc.section) + '</span>' +
          '</a>';
      });
      html += '</div></section>';
    });
    if (!html) {
      html = '<p class="doc-empty">没有匹配「' + escapeHtml(docsState.query) + '」的教程。</p>';
    }
    docsEls.cards.innerHTML = html;
    renderDocList();
  }

  function setTocActive(id) {
    if (!docsEls.tocBody) {
      return;
    }
    docsEls.tocBody.querySelectorAll('[data-toc]').forEach(function (link) {
      link.classList.toggle('is-active', link.getAttribute('data-toc') === id);
    });
  }

  function renderDoc(doc) {
    docsState.currentId = doc.id;
    docsEls.overview.hidden = true;
    docsEls.view.hidden = false;
    var toc = [];
    docsEls.body.innerHTML = renderMarkdown(docsState.bodyCache[doc.id] || '', doc, docsState, toc);
    if (docsEls.meta) {
      docsEls.meta.textContent = doc.group + ' · ' + doc.minutes + ' 分钟 · ' + doc.chars + ' 字';
    }
    if (docsEls.github) {
      docsEls.github.href = REPO_BLOB + doc.file.split('/').map(encodeURIComponent).join('/');
    }
    document.title = doc.name + ' · 教程 · Kharon';
    if (docsState.tocObserver) {
      docsState.tocObserver.disconnect();
      docsState.tocObserver = null;
    }
    if (toc.length && docsEls.tocBody) {
      docsEls.shell.classList.remove('no-toc');
      docsEls.tocBody.innerHTML = toc.map(function (item) {
        return '<a href="#' + item.id + '" data-toc="' + item.id + '"' + (item.level === 3 ? ' class="lv3"' : '') + '>' + escapeHtml(item.text) + '</a>';
      }).join('');
      if (docsEls.tocCount) {
        docsEls.tocCount.textContent = toc.length + ' 节';
      }
      if ('IntersectionObserver' in window && !reduceMotion.matches) {
        docsState.tocObserver = new IntersectionObserver(function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              setTocActive(entry.target.id);
            }
          });
        }, { rootMargin: '-120px 0px -68% 0px', threshold: 0 });
        toc.forEach(function (item) {
          var heading = document.getElementById(item.id);
          if (heading) {
            docsState.tocObserver.observe(heading);
          }
        });
      }
    } else {
      docsEls.shell.classList.add('no-toc');
      if (docsEls.tocBody) {
        docsEls.tocBody.innerHTML = '';
      }
      if (docsEls.tocCount) {
        docsEls.tocCount.textContent = '';
      }
    }
    var index = docsState.flat.indexOf(doc);
    var prevDoc = index > 0 ? docsState.flat[index - 1] : null;
    var nextDoc = index < docsState.flat.length - 1 ? docsState.flat[index + 1] : null;
    var pager = '';
    if (prevDoc) {
      pager += '<a class="prev" href="#/docs/' + encodeURIComponent(prevDoc.id) + '"><span class="pg-k">← 上一篇</span><span class="pg-t">' + escapeHtml(prevDoc.name) + '</span></a>';
    }
    if (nextDoc) {
      pager += '<a class="next" href="#/docs/' + encodeURIComponent(nextDoc.id) + '"><span class="pg-k">下一篇 →</span><span class="pg-t">' + escapeHtml(nextDoc.name) + '</span></a>';
    }
    docsEls.pager.innerHTML = pager;
    docsEls.pager.hidden = !pager;
    renderDocList();
  }

  function openDoc(doc) {
    var token = ++docsState.openToken;
    docsState.currentId = doc.id;
    document.title = doc.name + ' · 教程 · Kharon';
    renderDocList();
    if (Object.prototype.hasOwnProperty.call(docsState.bodyCache, doc.id)) {
      renderDoc(doc);
      return;
    }
    docsEls.overview.hidden = true;
    docsEls.view.hidden = false;
    docsEls.body.innerHTML = '<p class="doc-empty">正在加载教程正文…</p>';
    docsEls.pager.innerHTML = '';
    docsEls.pager.hidden = true;
    if (docsEls.meta) {
      docsEls.meta.textContent = doc.group + ' · ' + doc.minutes + ' 分钟 · ' + doc.chars + ' 字';
    }
    if (docsEls.shell) {
      docsEls.shell.classList.add('no-toc');
    }
    if (docsEls.tocBody) {
      docsEls.tocBody.innerHTML = '';
    }
    if (docsEls.tocCount) {
      docsEls.tocCount.textContent = '';
    }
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
      docsState.flat.forEach(function (doc, index) {
        doc._num = String(index + 1).padStart(2, '0');
        doc._hay = (doc.name + ' ' + doc.title + ' ' + doc.desc + ' ' + doc.id + ' ' + doc.group).toLowerCase();
        docsState.byId[doc.id] = doc;
        docsState.byFile[doc.file] = doc;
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

  function showDocsView(docId) {
    if (!docsEls.shell) {
      return;
    }
    if (!docsState.loaded) {
      docsEls.overview.hidden = false;
      docsEls.view.hidden = true;
      docsEls.cards.innerHTML = '<p class="doc-empty">正在加载教程文档…</p>';
      ensureDocs().then(function () {
        if (currentViewKey !== '/docs') {
          return;
        }
        if (docId && !docsState.byId[docId]) {
          try {
            window.history.replaceState(null, '', '#/docs');
          } catch (error) {
            window.location.hash = '#/docs';
          }
          renderDocOverview();
          document.title = SITE_TITLE;
          return;
        }
        showDocsView(docId);
      }).catch(function () {
        if (currentViewKey !== '/docs') {
          return;
        }
        docsEls.overview.hidden = false;
        docsEls.view.hidden = true;
        docsEls.cards.innerHTML = '<p class="doc-empty">教程数据加载失败，请前往 <a href="https://github.com/xkk6663/kharon-ide/tree/main/docs/tutorials" target="_blank" rel="noopener noreferrer">GitHub 文档目录</a> 阅读。</p>';
      });
      return;
    }
    if (docId) {
      var doc = docsState.byId[docId];
      if (!doc) {
        try {
          window.history.replaceState(null, '', '#/docs');
        } catch (error) {
          window.location.hash = '#/docs';
        }
        renderDocOverview();
        document.title = SITE_TITLE;
        return;
      }
      openDoc(doc);
    } else {
      renderDocOverview();
      document.title = SITE_TITLE;
    }
  }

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
      return { view: '/', anchor: null, doc: null };
    }
    if (raw.charAt(0) !== '/') {
      return { view: '/', anchor: raw, doc: null };
    }
    var parts = raw.split('/');
    if (parts[1] === 'docs') {
      return { view: '/docs', doc: parts.slice(2).join('/') || null, anchor: null };
    }
    if (parts[1] === 'dsh' || parts[1] === 'zephyr') {
      return { view: '/' + parts[1], doc: null, anchor: null };
    }
    return { view: '/', anchor: raw.slice(1), doc: null };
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
    currentViewKey = viewKey;
    showView(viewKey);
    setActiveNav(viewKey);
    closeDocsRail();
    var changedDoc = false;
    if (viewKey === '/docs') {
      changedDoc = route.doc !== previousDoc;
      showDocsView(route.doc);
    } else {
      document.title = SITE_TITLE;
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

  /* Docs interactions */
  if (docsEls.search) {
    docsEls.search.addEventListener('input', function () {
      docsState.query = docsEls.search.value || '';
      if (!docsState.loaded || currentViewKey !== '/docs') {
        return;
      }
      if (docsEls.view && !docsEls.view.hidden) {
        renderDocList();
      } else {
        renderDocOverview();
      }
    });
  }

  if (docsEls.list) {
    docsEls.list.addEventListener('click', function (event) {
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

  handleRoute();
  requestScrollUpdate();
})();
