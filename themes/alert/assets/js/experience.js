// ===========================
// Pixy Streams - billboard carousel and audiobook player
// ===========================
// Progressive enhancement only: without JavaScript the first billboard slide
// and the native audio element still work.

(function () {
  'use strict';

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const readStore = (key) => {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (error) {
      return null;
    }
  };

  const writeStore = (key, value) => {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
      // Storage is best-effort; playback still works without it.
    }
  };

  const formatTime = (seconds) => {
    const total = Math.max(0, Math.floor(seconds || 0));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const secs = String(total % 60).padStart(2, '0');
    return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${secs}` : `${minutes}:${secs}`;
  };

  // ===========================
  // Billboard carousel
  // ===========================
  const billboard = document.querySelector('[data-billboard]');

  if (billboard) {
    const slides = Array.from(billboard.querySelectorAll('[data-billboard-slide]'));
    const dots = Array.from(billboard.querySelectorAll('[data-billboard-dot]'));
    const toggle = billboard.querySelector('[data-billboard-toggle]');
    const INTERVAL = 8000;
    let index = 0;
    let timer = 0;
    let userPaused = false;
    let hoverPaused = false;

    const ensureArt = (slide) => {
      const media = slide && slide.querySelector('[data-billboard-src]');
      if (!media || media.querySelector('img')) return;
      const src = media.dataset.billboardSrc || '';
      if (!/^https:\/\//i.test(src)) return;
      const img = document.createElement('img');
      img.src = src;
      img.alt = '';
      img.width = 1280;
      img.height = 720;
      img.decoding = 'async';
      media.append(img);
    };

    const canPlay = () => slides.length > 1
      && !reduceMotion.matches
      && !userPaused
      && !hoverPaused
      && document.visibilityState === 'visible';

    const schedule = () => {
      window.clearTimeout(timer);
      const playing = canPlay();
      billboard.dataset.paused = playing ? 'false' : 'true';
      billboard.dataset.autoplay = reduceMotion.matches ? 'false' : 'true';
      if (playing) timer = window.setTimeout(() => show(index + 1), INTERVAL);
    };

    const show = (next) => {
      const target = (next + slides.length) % slides.length;
      if (target !== index) {
        ensureArt(slides[target]);
        slides.forEach((slide, i) => {
          const active = i === target;
          slide.classList.toggle('is-active', active);
          slide.inert = !active;
          if (active) slide.removeAttribute('aria-hidden');
          else slide.setAttribute('aria-hidden', 'true');
        });
        dots.forEach((dot, i) => {
          if (i === target) dot.setAttribute('aria-current', 'true');
          else dot.removeAttribute('aria-current');
        });
        index = target;
      }
      // Warm the next slide so its artwork is ready when it fades in.
      ensureArt(slides[(index + 1) % slides.length]);
      schedule();
    };

    if (slides.length > 1) {
      billboard.style.setProperty('--billboard-interval', `${INTERVAL}ms`);

      dots.forEach((dot, i) => {
        dot.addEventListener('click', () => show(i));
        dot.addEventListener('keydown', (event) => {
          if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
          event.preventDefault();
          const next = (i + (event.key === 'ArrowRight' ? 1 : -1) + dots.length) % dots.length;
          show(next);
          dots[next].focus();
        });
      });

      if (toggle) {
        toggle.hidden = reduceMotion.matches;
        toggle.addEventListener('click', () => {
          userPaused = !userPaused;
          toggle.setAttribute('aria-pressed', String(userPaused));
          toggle.setAttribute('aria-label', userPaused ? 'Play featured titles' : 'Pause featured titles');
          schedule();
        });
      }

      billboard.addEventListener('mouseenter', () => { hoverPaused = true; schedule(); });
      billboard.addEventListener('mouseleave', () => { hoverPaused = false; schedule(); });
      billboard.addEventListener('focusin', () => { hoverPaused = true; schedule(); });
      billboard.addEventListener('focusout', (event) => {
        if (!billboard.contains(event.relatedTarget)) {
          hoverPaused = false;
          schedule();
        }
      });

      // Horizontal swipes change slides; vertical scrolling stays native.
      let startX = 0;
      let startY = 0;
      billboard.addEventListener('pointerdown', (event) => {
        if (event.pointerType === 'mouse') return;
        startX = event.clientX;
        startY = event.clientY;
      }, { passive: true });
      billboard.addEventListener('pointerup', (event) => {
        if (event.pointerType === 'mouse' || !startX) return;
        const dx = event.clientX - startX;
        const dy = event.clientY - startY;
        startX = 0;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) show(index + (dx < 0 ? 1 : -1));
      }, { passive: true });

      document.addEventListener('visibilitychange', schedule);
      if (typeof reduceMotion.addEventListener === 'function') {
        reduceMotion.addEventListener('change', () => {
          if (toggle) toggle.hidden = reduceMotion.matches;
          schedule();
        });
      }

      ensureArt(slides[1]);
      schedule();
    }
  }

  // ===========================
  // Audiobook player
  // ===========================
  // Chapters are public-domain LibriVox recordings streamed from the
  // Internet Archive. Progress is kept in this browser only.
  const AUDIO_HOST = /^https:\/\/([a-z0-9-]+\.)*archive\.org\//i;

  document.querySelectorAll('[data-audiobook]').forEach((player) => {
    const audio = player.querySelector('[data-audiobook-audio]');
    const titleNode = player.querySelector('[data-audiobook-title]');
    const readerNode = player.querySelector('[data-audiobook-reader]');
    const labelNode = player.querySelector('[data-audiobook-label]');
    const chapters = Array.from(player.querySelectorAll('[data-chapter-src]'));
    const bookId = player.dataset.audiobookId || '';
    const storeKey = `pixy:listen:${bookId}`;

    if (!audio || !chapters.length || !bookId) return;

    let current = 0;
    let pendingSeek = 0;
    let lastSave = 0;

    const select = (i, { autoplay = false, seek = 0 } = {}) => {
      const button = chapters[i];
      if (!button) return;
      const src = button.dataset.chapterSrc || '';
      if (!AUDIO_HOST.test(src)) return;

      current = i;
      pendingSeek = seek;
      chapters.forEach((chapter, n) => {
        if (n === i) chapter.setAttribute('aria-current', 'true');
        else chapter.removeAttribute('aria-current');
      });
      if (titleNode) titleNode.textContent = button.dataset.chapterTitle || `Chapter ${i + 1}`;
      if (readerNode) {
        const reader = button.dataset.chapterReader || '';
        readerNode.textContent = reader ? `Read by ${reader}` : '';
      }
      if (audio.getAttribute('src') !== src) audio.src = src;
      if (autoplay) {
        const attempt = audio.play();
        if (attempt && typeof attempt.catch === 'function') attempt.catch(() => {});
      }
    };

    const save = (force = false) => {
      const now = Date.now();
      if (!force && now - lastSave < 5000) return;
      lastSave = now;
      writeStore(storeKey, { version: 1, chapter: current, t: Math.floor(audio.currentTime || 0), at: now });
    };

    chapters.forEach((button, i) => {
      button.addEventListener('click', () => select(i, { autoplay: true }));
    });

    audio.addEventListener('loadedmetadata', () => {
      if (pendingSeek > 0 && pendingSeek < (audio.duration || Infinity) - 5) {
        audio.currentTime = pendingSeek;
      }
      pendingSeek = 0;
    });

    audio.addEventListener('timeupdate', () => save(false));
    audio.addEventListener('pause', () => save(true));
    audio.addEventListener('ended', () => {
      if (current + 1 < chapters.length) {
        select(current + 1, { autoplay: true });
      } else {
        writeStore(storeKey, { version: 1, chapter: 0, t: 0, at: Date.now(), finished: true });
      }
    });
    window.addEventListener('pagehide', () => save(true));

    // Resume where this browser left off.
    const saved = readStore(storeKey);
    if (saved && saved.version === 1 && Number.isInteger(saved.chapter) && saved.chapter < chapters.length && !saved.finished) {
      select(saved.chapter, { seek: Number(saved.t) || 0 });
      if (labelNode && (saved.chapter > 0 || saved.t > 30)) {
        labelNode.textContent = `Resume · chapter ${saved.chapter + 1} at ${formatTime(saved.t)}`;
      }
    } else {
      select(0);
    }
  });
})();
