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

  /* Scroll progress and nav spy */
  var scrollBar = document.getElementById('scrollBar');
  var spyIds = ['home', 'dsh', 'tutorials', 'zephyr'];
  var spySections = spyIds.map(function (id) {
    return document.getElementById(id);
  }).filter(Boolean);
  var faqSection = document.getElementById('faq');
  var navAnchors = Array.prototype.slice.call(document.querySelectorAll('.nav-links a[data-nav]'));
  var scrollTicking = false;

  function updateScrollUI() {
    scrollTicking = false;
    var doc = document.documentElement;
    var max = doc.scrollHeight - window.innerHeight;
    var progress = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
    if (scrollBar) {
      scrollBar.style.transform = 'scaleX(' + progress.toFixed(4) + ')';
    }
    var probe = window.scrollY + 150;
    var current = 'home';
    spySections.forEach(function (section) {
      if (section.offsetTop <= probe) {
        current = section.id;
      }
    });
    if (faqSection && faqSection.offsetTop <= probe) {
      current = '';
    }
    navAnchors.forEach(function (link) {
      var active = link.dataset.nav === current;
      link.classList.toggle('is-active', active);
      if (active) {
        link.setAttribute('aria-current', 'true');
      } else {
        link.removeAttribute('aria-current');
      }
    });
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
  updateScrollUI();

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

  /* Footer subscribe: local-only static site form with loading state and toast. */
  var subscribeForm = document.getElementById('subscribeForm');
  if (subscribeForm) {
    var emailInput = document.getElementById('subscribeEmail');
    var subscribeButton = document.getElementById('subscribeBtn');
    var subscribeMessage = document.getElementById('subscribeMsg');
    var subscribeLabel = subscribeButton ? subscribeButton.querySelector('.btn-label') : null;
    var emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    var submitting = false;

    var readSubscriptions = function () {
      var raw = storage.get('kharon-subscribe');
      if (!raw) {
        return [];
      }
      try {
        var parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.filter(function (item) {
          return typeof item === 'string';
        }) : [];
      } catch (error) {
        return [];
      }
    };

    var setSubscribeMessage = function (message, isError) {
      if (!subscribeMessage) {
        return;
      }
      subscribeMessage.textContent = message;
      subscribeMessage.classList.toggle('is-error', Boolean(isError));
    };

    var finishSubmission = function (email) {
      var list = readSubscriptions();
      if (list.indexOf(email) !== -1) {
        setSubscribeMessage('这个邮箱已经在本机订阅列表里了。', false);
        showToast('这个邮箱已经订阅过了');
      } else {
        list.push(email);
        var saved = storage.set('kharon-subscribe', JSON.stringify(list));
        if (saved) {
          setSubscribeMessage('已加入本机订阅列表。邮件通道接入后，会先同步发版动态。', false);
          showToast('订阅意向已保存至本机');
        } else {
          setSubscribeMessage('当前浏览器禁止本地存储，订阅没有保存。', true);
          showToast('订阅未保存，请检查浏览器设置');
        }
      }
      submitting = false;
      subscribeForm.classList.remove('is-loading');
      subscribeForm.removeAttribute('aria-busy');
      if (subscribeButton) {
        subscribeButton.disabled = false;
        subscribeButton.removeAttribute('aria-busy');
      }
      if (subscribeLabel) {
        subscribeLabel.textContent = '订阅';
      }
    };

    subscribeForm.addEventListener('submit', function (event) {
      event.preventDefault();
      if (submitting || !emailInput) {
        return;
      }
      var email = emailInput.value.trim().toLowerCase();
      if (!emailPattern.test(email)) {
        emailInput.setAttribute('aria-invalid', 'true');
        setSubscribeMessage('请输入有效的邮箱地址，例如 you@example.com。', true);
        emailInput.focus();
        return;
      }
      emailInput.removeAttribute('aria-invalid');
      setSubscribeMessage('', false);
      submitting = true;
      subscribeForm.classList.add('is-loading');
      subscribeForm.setAttribute('aria-busy', 'true');
      if (subscribeButton) {
        subscribeButton.disabled = true;
        subscribeButton.setAttribute('aria-busy', 'true');
      }
      if (subscribeLabel) {
        subscribeLabel.textContent = '提交中';
      }
      window.setTimeout(function () {
        finishSubmission(email);
      }, 900);
    });

    if (emailInput) {
      emailInput.addEventListener('input', function () {
        if (emailInput.getAttribute('aria-invalid') === 'true' && emailPattern.test(emailInput.value.trim())) {
          emailInput.removeAttribute('aria-invalid');
          setSubscribeMessage('', false);
        }
      });
    }
  }
})();
