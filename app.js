import { InvalidCode, unlockVault } from "./vault.js";

const byId = (id) => document.getElementById(id);
const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
const state = { manifest: null, messages: {}, album: [], index: 0 };

const arrow = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15m-6-6 6 6-6 6"/></svg>';
const play = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 11 7-11 7z" fill="currentColor" stroke="none"/></svg>';

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const stills = new WeakMap();
const visibleStills = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    if (!isIntersecting) continue;
    visibleStills.unobserve(target);
    state.vault.url(stills.get(target)).then((url) => { target.src = url; }).catch(() => {
      target.hidden = true;
    });
  }
}, { rootMargin: "140px" });

let viewerLoad;
function releaseViewerMedia(mount) {
  viewerLoad?.abort();
  viewerLoad = null;
  const media = mount.firstElementChild;
  if (!media) return;
  if (media instanceof HTMLVideoElement) media.pause();
  for (const attr of ["src", "poster"]) {
    const url = media.getAttribute(attr);
    if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
  }
  mount.replaceChildren();
}

function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  return `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
}

function pickMsg(obj) {
  if (!obj) return "";
  if (typeof obj === "string") return obj.trim();
  for (const key of ["en", "mr", "hi"]) {
    if (obj[key] && String(obj[key]).trim()) return String(obj[key]).trim();
  }
  return "";
}

function getMediaMessage(item) {
  const map = state.messages.mediaMessages || {};
  const entry = map[item.relPath] || map[item.id];
  return {
    text: pickMsg(entry),
    date: entry?.date ? String(entry.date).trim() : "",
    alt: entry?.alt ? String(entry.alt).trim() : "",
  };
}

function getSharedNotes(items) {
  const list = Array.isArray(state.messages.sharedMessages) ? state.messages.sharedMessages : [];
  return list
    .filter((note) => Array.isArray(note.mediaIds) &&
      items.some((item) => note.mediaIds.includes(item.id) || note.mediaIds.includes(item.relPath)))
    .map((note) => pickMsg(note.message))
    .filter(Boolean);
}

function getChapterMessage(title) {
  const chapter = state.messages.chapters?.[title];
  return { text: pickMsg(chapter?.message), dateLabel: chapter?.dateLabel || "" };
}

function setupEntrance() {
  const entrance = byId("entrance");
  const content = byId("scrapbookContent");
  const form = byId("unlockForm");
  const input = byId("accessCode");
  const button = byId("entranceOpenBtn");
  const status = byId("unlockStatus");
  button.disabled = false;
  document.body.classList.add("lock-scroll");

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    const code = input.value.trim();
    input.value = "";
    input.removeAttribute("aria-invalid");
    button.disabled = true;
    status.textContent = "Opening scrapbook…";

    try {
      const vault = await unlockVault(code);
      boot(vault);
    } catch (error) {
      if (error instanceof InvalidCode) {
        status.textContent = "That access code didn’t open the scrapbook.";
        input.setAttribute("aria-invalid", "true");
      } else {
        status.textContent = "The scrapbook couldn’t load. Check the connection and try again.";
      }
      button.disabled = false;
      input.focus({ preventScroll: true });
      return;
    }

    form.hidden = true;
    if (motion.matches) entrance.hidden = true;
    else entrance.classList.add("is-opening");
    entrance.inert = true;
    entrance.setAttribute("aria-hidden", "true");
    content.inert = false;
    content.dispatchEvent(new Event("scrapbookopen"));
    document.body.classList.remove("lock-scroll");
    byId("heroChapterTitle").focus({ preventScroll: true });
  });

  entrance.addEventListener("keydown", (event) => {
    if (event.key !== "Tab") return;
    if (button.disabled || (event.shiftKey && document.activeElement === input) ||
      (!event.shiftKey && document.activeElement === button)) {
      event.preventDefault();
      (event.shiftKey && !button.disabled ? button : input).focus({ preventScroll: true });
    }
  });
}

function setupNavigation(chapters) {
  const sheet = byId("chapterSheet");
  const toggle = byId("chaptersToggle");
  const nav = byId("chapterSheetList");
  const fill = byId("readProgressFill");

  toggle.addEventListener("click", () => {
    toggle.focus({ preventScroll: true });
    sheet.showModal();
  });
  byId("sheetClose").addEventListener("click", () => sheet.close());
  sheet.addEventListener("click", (event) => {
    if (event.target !== sheet) return;
    const bounds = sheet.getBoundingClientRect();
    if (event.clientY < bounds.top || event.clientX < bounds.left || event.clientX > bounds.right) sheet.close();
  });

  const entries = chapters.map((chapter, index) => {
    const section = byId(index === 0 ? "top" : chapter.id);
    if (!section) return null;
    const link = document.createElement("button");
    link.type = "button";
    link.className = "sheet-link";
    link.innerHTML = `<span>${escapeHtml(chapter.title)}</span>${arrow}`;
    link.addEventListener("click", () => {
      sheet.close();
      section.querySelector("h2").focus({ preventScroll: true });
      section.scrollIntoView({ block: "start" });
    });
    nav.append(link);
    return { section, link };
  }).filter(Boolean);

  let frame = 0;
  let active = -1;
  const update = () => {
    frame = 0;
    const body = document.documentElement;
    const available = Math.max(1, body.scrollHeight - window.innerHeight);
    fill.style.transform = `scaleX(${Math.min(1, Math.max(0, window.scrollY / available))})`;
    let current = 0;
    entries.forEach(({ section }, index) => {
      if (section.getBoundingClientRect().top < window.innerHeight * .42) current = index;
    });
    if (active === current) return;
    entries[active]?.link.removeAttribute("aria-current");
    entries[current]?.link.setAttribute("aria-current", "location");
    active = current;
  };
  const queueUpdate = () => { if (!frame) frame = requestAnimationFrame(update); };
  window.addEventListener("scroll", queueUpdate, { passive: true });
  window.addEventListener("resize", queueUpdate);
  update();
}

function setupOpener(chapter) {
  const opener = chapter.items.find((item) => item.isOpener) || chapter.items.find((item) => item.type === "video");
  const video = byId("openerVideo");
  const wrap = byId("openerMedia");
  const overlay = byId("openerOverlayPlay");
  const playBtn = byId("vidPlayBtn");
  const muteBtn = byId("vidMuteBtn");
  const fullBtn = byId("vidFullBtn");
  const scrub = byId("vidScrub");
  const cur = byId("vidCurTime");
  const dur = byId("vidDurTime");
  const message = getChapterMessage(chapter.title);
  const opening = state.messages.opening;
  const date = opening?.firstDate || state.manifest.confirmedFirstDate;
  setOptionalText(byId("openerDate"), date);
  if (date) video.setAttribute("aria-label", `First-date video from ${date}`);
  const openerNotes = [message.text, ...getSharedNotes(chapter.items)].filter(Boolean);
  setOptionalText(byId("openerMessage"), openerNotes.join("\n"));
  const overture = opening?.overtureLines;
  const overtureLines = [overture?.en, overture?.mr, overture?.hi].find((lines) => Array.isArray(lines) && lines.some(Boolean));
  setOptionalText(byId("overture"), overtureLines?.filter(Boolean).join("\n") || "");
  if (!opener) return;

  const note = getMediaMessage(opener);
  setOptionalText(byId("openerCaption"), [...new Set([pickMsg(opening?.openerCaption), note.text].filter(Boolean))].join("\n"));
  if (opener.poster) {
    state.vault.url(opener.poster).then((poster) => {
      const keepsake = byId("coverKeepsake");
      keepsake.src = poster;
      keepsake.hidden = false;
      video.poster = poster;
    }).catch(() => {});
  }
  const loadStatus = byId("openerLoadStatus");
  const prepareVideo = async () => {
    overlay.disabled = playBtn.disabled = fullBtn.disabled = true;
    setOptionalText(loadStatus, "Loading video…");
    try {
      video.preload = "metadata";
      video.src = await state.vault.url(opener.src);
      fullBtn.disabled = false;
      setOptionalText(loadStatus, "");
    } catch {
      setOptionalText(loadStatus, "The video couldn’t load. Tap Play to retry.");
    } finally {
      overlay.disabled = playBtn.disabled = false;
    }
  };
  const content = byId("scrapbookContent");
  if (content.inert) content.addEventListener("scrapbookopen", prepareVideo, { once: true });
  else prepareVideo();
  wrap.style.aspectRatio = mediaRatio(opener);
  const rotation = state.messages.presentation?.rotation?.[opener.relPath];
  if (rotation === 90 || rotation === -90) {
    let started = false;
    const orientFrame = () => {
      // Some WebKit builds deliver the encoded orientation. Browsers that
      // already apply the track matrix report portrait dimensions instead.
      const needsRotation = started && video.videoWidth > video.videoHeight;
      wrap.classList.toggle("opener-media--rotated", needsRotation);
      if (!needsRotation) return;
      video.style.setProperty("--raw-width", `${wrap.clientHeight}px`);
      video.style.setProperty("--raw-height", `${wrap.clientWidth}px`);
      video.style.setProperty("--media-rotation", `${rotation}deg`);
    };
    video.addEventListener("playing", () => {
      started = true;
      orientFrame();
    });
    video.addEventListener("resize", orientFrame);
    new ResizeObserver(orientFrame).observe(wrap);
  }
  dur.textContent = formatTime(opener.durationSec);
  if (chapter.items.length > 1) byId("openerLinks").append(createAlbumLink(chapter, chapter.items.find((item) => item !== opener)));

  const sync = () => {
    const playing = !video.paused && !video.ended;
    wrap.classList.toggle("is-playing", playing);
    if (playing && document.activeElement === overlay) playBtn.focus({ preventScroll: true });
    overlay.tabIndex = playing ? -1 : 0;
    playBtn.textContent = playing ? "Pause" : "Play";
    const soundLabel = video.muted ? "Unmute video" : "Mute video";
    muteBtn.setAttribute("aria-label", soundLabel);
    muteBtn.title = soundLabel;
  };
  const togglePlay = async () => {
    if (playBtn.disabled) return;
    if (!video.getAttribute("src")) {
      await prepareVideo();
      return;
    }
    if (!video.paused && !video.ended) {
      video.pause();
      return;
    }
    try { await video.play(); }
    catch (error) {
      if (error.name !== "AbortError") setOptionalText(byId("openerCaption"), "The video couldn’t play. Tap Play to try again.");
    }
  };
  for (const control of [overlay, playBtn, video]) control.addEventListener("click", togglePlay);
  muteBtn.addEventListener("click", () => { video.muted = !video.muted; });
  fullBtn.addEventListener("click", async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (wrap.requestFullscreen) {
      try { await wrap.requestFullscreen(); }
      catch { video.webkitEnterFullscreen?.(); }
    } else video.webkitEnterFullscreen?.();
  });
  video.addEventListener("loadedmetadata", () => { dur.textContent = formatTime(video.duration); });
  video.addEventListener("timeupdate", () => {
    cur.textContent = formatTime(video.currentTime);
    if (video.duration > 0) scrub.value = String(video.currentTime / video.duration * 100);
  });
  scrub.addEventListener("input", () => {
    if (video.duration > 0) video.currentTime = Number(scrub.value) * video.duration / 100;
  });
  for (const event of ["play", "pause", "ended", "volumechange"]) video.addEventListener(event, sync);
}

function setOptionalText(element, value) {
  element.hidden = !value;
  element.textContent = value;
}

function mediaRatio(item) {
  return `${item.posterWidth || item.width || 3} / ${item.posterHeight || item.height || 4}`;
}

function createMoment(item, chapter, decoration = "") {
  const note = getMediaMessage(item);
  const isVideo = item.type === "video";
  const figure = document.createElement("figure");
  figure.className = ["moment", ...decoration.split(" ").filter(Boolean).map((name) => `moment--${name}`)].join(" ");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "moment__open";
  button.setAttribute("aria-haspopup", "dialog");
  const description = note.alt || `memory ${chapter.items.indexOf(item) + 1} from ${chapter.title}`;
  button.setAttribute("aria-label", `${isVideo ? "Open video" : "View"} ${description}`);
  const still = item.poster || (isVideo ? "" : item.thumb || item.src);
  if (still) {
    const image = new Image();
    image.alt = note.alt;
    image.loading = "lazy";
    image.decoding = "async";
    stills.set(image, still);
    visibleStills.observe(image);
    image.style.setProperty("--ratio", mediaRatio(item));
    button.append(image);
  } else {
    button.style.aspectRatio = mediaRatio(item);
  }
  if (isVideo) button.insertAdjacentHTML("beforeend", `<span class="moment__play" aria-hidden="true">${play}</span>`);
  button.addEventListener("click", () => openViewer(chapter, item, button));
  figure.append(button);
  if (note.text || note.date) {
    figure.insertAdjacentHTML("beforeend",
      `<figcaption>${note.date ? `<span class="moment__date">${escapeHtml(note.date)}</span>` : ""}${escapeHtml(note.text)}</figcaption>`);
  }
  return figure;
}

function createAlbumLink(chapter, start) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "album-link";
  button.setAttribute("aria-haspopup", "dialog");
  button.innerHTML = `Open album <span>(${chapter.items.length})</span>${arrow}`;
  button.addEventListener("click", () => openViewer(chapter, start, button));
  return button;
}

function renderChapters(chapters) {
  const container = byId("chaptersStart");
  for (const chapter of chapters.slice(1)) {
    if (!chapter.items.length) continue;
    const design = state.vault.spreads[chapter.title];
    const picks = state.messages.presentation?.featured?.[chapter.title] || [];
    const features = picks
      .map(({ filename, decoration }) => [chapter.items.find((item) => item.filename === filename), decoration])
      .filter(([item]) => item);
    if (!features.length) features.push([chapter.items.find((item) => item.type === "image") || chapter.items[0]]);
    const { dateLabel, text } = getChapterMessage(chapter.title);
    const section = document.createElement("section");
    section.id = chapter.id;
    section.className = `chapter chapter--${design?.tone || "ivory"} chapter--${design?.position || "margin"}`;
    section.setAttribute("aria-labelledby", `${chapter.id}-title`);
    section.innerHTML = `
      <div class="section-wrap chapter-layout">
        <header class="chapter-head">
          ${dateLabel ? `<p class="chapter-date">${escapeHtml(dateLabel)}</p>` : ""}
          <h2 id="${chapter.id}-title" class="chapter-head__title" tabindex="-1">${escapeHtml(chapter.title)}</h2>
          ${text ? `<p class="chapter-message">${escapeHtml(text)}</p>` : ""}
          ${getSharedNotes(chapter.items).map((note) => `<p class="shared-note">${escapeHtml(note)}</p>`).join("")}
        </header>
        <div class="spread spread--${features.length > 1 ? design?.layout || "column" : design?.layout === "postcard" || design?.layout === "film" ? design.layout : "single"} reveal"></div>
        <div class="chapter-actions"></div>
      </div>`;
    section.querySelector(".spread").append(...features.map(([item, decor]) => createMoment(item, chapter, decor)));
    const firstExtra = chapter.items.find((item) => !features.some(([featured]) => item === featured));
    if (firstExtra) section.querySelector(".chapter-actions").append(createAlbumLink(chapter, firstExtra));
    container.append(section);
  }
}

function openViewer(chapter, start, trigger) {
  trigger.focus({ preventScroll: true });
  byId("openerVideo").pause();
  state.album = chapter.items;
  state.index = Math.max(0, state.album.indexOf(start));
  byId("viewerChapter").textContent = chapter.title;
  renderViewer();
  byId("viewer").showModal();
}

function stepViewer(delta) {
  const next = state.index + delta;
  if (next < 0 || next >= state.album.length) return false;
  state.index = next;
  renderViewer(delta);
  return true;
}

function renderViewer(direction = 0) {
  const item = state.album[state.index];
  const mount = byId("viewerMediaMount");
  const note = getMediaMessage(item);
  const video = item.type === "video";
  const media = document.createElement(video ? "video" : "img");
  media.className = "viewer__media";
  if (video) {
    media.controls = true;
    media.playsInline = true;
    media.preload = "metadata";
    media.setAttribute("aria-label", note.alt || `Video from ${item.chapter}`);
  } else {
    media.alt = note.alt || `Memory ${state.index + 1} from ${item.chapter}`;
    media.draggable = false;
    const rotation = state.messages.presentation?.rotation?.[item.relPath];
    if (rotation === -90 || rotation === 90) {
      media.classList.add("viewer__media--rotated");
      media.style.setProperty("--media-rotation", `${rotation}deg`);
    }
  }

  releaseViewerMedia(mount);
  mount.replaceChildren(media);
  viewerLoad = new AbortController();
  const { signal } = viewerLoad;
  const status = byId("viewerLoadStatus");
  setOptionalText(status, "Opening memory…");
  if (item.poster) {
    state.vault.url(item.poster, signal).then((url) => {
      if (signal.aborted) URL.revokeObjectURL(url);
      else media.poster = url;
    }).catch(() => {});
  }
  state.vault.url(item.src, signal).then((url) => {
    if (signal.aborted) URL.revokeObjectURL(url);
    else {
      media.src = url;
      setOptionalText(status, "");
    }
  }).catch(() => {
    if (!signal.aborted) setOptionalText(status, "This memory couldn’t load. Close it and try again.");
  });
  const stage = byId("viewerStage");
  stage.toggleAttribute("data-zoomable", !video);
  stage.dispatchEvent(new Event("mediachange"));
  if (direction && !motion.matches) {
    media.animate([{ opacity: .55, translate: `${direction * 12}px 0` }, { opacity: 1, translate: "0 0" }],
      { duration: 210, easing: "cubic-bezier(.2,.72,.22,1)" });
  }

  const notes = byId("viewerNotes");
  notes.replaceChildren();
  const captions = [note.date, note.text, ...getSharedNotes([item])].filter(Boolean);
  captions.forEach((caption) => {
    const p = document.createElement("p");
    p.textContent = caption;
    notes.append(p);
  });
  notes.hidden = captions.length === 0;
  const previous = byId("viewerPrevBtn");
  const next = byId("viewerNextBtn");
  const focused = document.activeElement;
  previous.disabled = state.index === 0;
  next.disabled = state.index === state.album.length - 1;
  if (focused === previous && previous.disabled && !next.disabled) next.focus();
  if (focused === next && next.disabled && !previous.disabled) previous.focus();
  byId("viewerCount").textContent = `${state.index + 1} / ${state.album.length}`;
}

function setupViewer() {
  const viewer = byId("viewer");
  const stage = byId("viewerStage");
  const mount = byId("viewerMediaMount");
  const close = () => {
    releaseViewerMedia(mount);
    viewer.close();
  };
  for (const [id, action] of [
    ["viewerCloseBtn", close],
    ["viewerPrevBtn", () => stepViewer(-1)],
    ["viewerNextBtn", () => stepViewer(1)],
  ]) {
    const button = byId(id);
    let lastTap = -Infinity;
    button.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "mouse") lastTap = -Infinity;
    });
    button.addEventListener("click", (event) => {
      if (event.detail === 0 || event.timeStamp - lastTap > 600) action();
    });
    // A compatibility click can be suppressed after a swipe or a pinch.
    button.addEventListener("touchend", (event) => {
      if (button.disabled || event.touches.length || event.changedTouches.length !== 1) return;
      const { clientX, clientY } = event.changedTouches[0];
      if (!button.contains(document.elementFromPoint(clientX, clientY))) return;
      lastTap = event.timeStamp;
      if (event.cancelable) event.preventDefault();
      action();
    }, { passive: false });
  }
  viewer.addEventListener("cancel", () => releaseViewerMedia(mount));
  viewer.addEventListener("close", () => {
    if (!viewer.open) {
      releaseViewerMedia(mount);
      stage.dispatchEvent(new Event("mediachange"));
    }
  });
  viewer.addEventListener("keydown", (event) => {
    if (event.target.closest("video")) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      stepViewer(event.key === "ArrowRight" ? 1 : -1);
    }
  });

  new ResizeObserver(([entry]) => {
    mount.style.setProperty("--frame-height", `${entry.contentRect.height}px`);
    mount.style.setProperty("--frame-width", `${entry.contentRect.width}px`);
  }).observe(mount);

  const pointers = new Map();
  let drag;
  let pinch;
  let scale = 1;
  let x = 0;
  let y = 0;

  const applyZoom = (nextScale, nextX, nextY) => {
    scale = Math.min(4, Math.max(1, nextScale));
    const limitX = mount.clientWidth * (scale - 1) / 2;
    const limitY = mount.clientHeight * (scale - 1) / 2;
    x = Math.min(limitX, Math.max(-limitX, nextX));
    y = Math.min(limitY, Math.max(-limitY, nextY));
    mount.style.transform = scale === 1 ? "" : `translate(${x}px, ${y}px) scale(${scale})`;
  };
  const reset = () => {
    pointers.clear();
    mount.getAnimations().forEach((animation) => animation.cancel());
    drag = pinch = null;
    applyZoom(1, 0, 0);
  };
  stage.addEventListener("mediachange", reset);

  const point = (event) => ({ x: event.clientX, y: event.clientY });
  const measurePinch = () => {
    const [a, b] = pointers.values();
    const bounds = stage.getBoundingClientRect();
    return {
      distance: Math.hypot(a.x - b.x, a.y - b.y),
      x: (a.x + b.x) / 2 - bounds.left - bounds.width / 2,
      y: (a.y + b.y) / 2 - bounds.top - bounds.height / 2,
    };
  };
  const startDrag = (at, time, canSwipe) => ({ ...at, time, x0: x, y0: y, canSwipe });
  stage.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" || event.target.closest("video")) return;
    if (pointers.size >= (stage.hasAttribute("data-zoomable") ? 2 : 1)) return;
    mount.getAnimations().forEach((animation) => animation.cancel());
    pointers.set(event.pointerId, point(event));
    if (pointers.size === 2) {
      const middle = measurePinch();
      pinch = { ...middle, scale, x0: x, y0: y };
      drag = null;
    } else drag = startDrag(point(event), event.timeStamp, scale === 1);
  });
  stage.addEventListener("pointermove", (event) => {
    if (!pointers.has(event.pointerId)) return;
    const at = point(event);
    pointers.set(event.pointerId, at);
    if (pinch && pointers.size === 2) {
      const middle = measurePinch();
      const next = Math.min(4, Math.max(1, pinch.scale * middle.distance / Math.max(1, pinch.distance)));
      const ratio = next / pinch.scale;
      applyZoom(next, middle.x - (pinch.x - pinch.x0) * ratio, middle.y - (pinch.y - pinch.y0) * ratio);
      return;
    }
    if (!drag) return;
    const dx = at.x - drag.x;
    const dy = at.y - drag.y;
    if (scale > 1) {
      applyZoom(scale, drag.x0 + dx, drag.y0 + dy);
    } else if (drag.canSwipe && !motion.matches && Math.abs(dx) > Math.abs(dy)) {
      const edge = dx > 0 ? state.index === 0 : state.index === state.album.length - 1;
      mount.style.transform = `translateX(${dx * (edge ? .18 : .55)}px)`;
    }
  });
  const finish = (event) => {
    if (!pointers.delete(event.pointerId)) return;
    if (pinch) {
      pinch = null;
      const remaining = pointers.values().next().value;
      drag = remaining ? startDrag(remaining, event.timeStamp, false) : null;
      if (remaining) return;
    }
    const release = drag;
    drag = null;
    if (scale > 1) return;
    const displaced = mount.style.transform;
    applyZoom(1, 0, 0);
    if (event.type === "pointerup" && release?.canSwipe) {
      const dx = event.clientX - release.x;
      const dy = event.clientY - release.y;
      const flick = Math.abs(dx) > 24 && Math.abs(dx) / (event.timeStamp - release.time) > .27;
      if (Math.abs(dx) > Math.abs(dy) * 1.25 && (Math.abs(dx) > 48 || flick) && stepViewer(dx < 0 ? 1 : -1)) return;
    }
    if (displaced && !motion.matches) {
      mount.animate([{ transform: displaced }, { transform: "translateX(0)" }], {
        duration: 170, easing: "cubic-bezier(.2,.72,.22,1)",
      });
    }
  };
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) stage.addEventListener(event, finish);
}

function openLetterModal(title, paragraphs, dateLabel = "") {
  byId("openerVideo").pause();
  setOptionalText(byId("letterTitle"), title);
  setOptionalText(byId("letterDate"), dateLabel);
  const body = byId("letterBody");
  body.replaceChildren(...paragraphs.map((text) => {
    const paragraph = document.createElement("p");
    paragraph.textContent = text;
    return paragraph;
  }));
  byId("letterModal").showModal();
}

function setupLetters() {
  const modal = byId("letterModal");
  byId("letterCloseBtn").addEventListener("click", () => modal.close());
  modal.addEventListener("click", (event) => {
    if (event.target === modal) modal.close();
  });

  const final = state.messages.futureLetter;
  const paragraphs = Array.isArray(final?.paragraphs) ? final.paragraphs.filter((text) => String(text).trim()) : [];
  const envelope = byId("finalEnvelopeBtn");
  envelope.hidden = paragraphs.length === 0;
  let opening = false;
  envelope.addEventListener("click", async () => {
    if (opening || modal.open) return;
    opening = true;
    envelope.focus({ preventScroll: true });
    if (!motion.matches) {
      const seal = envelope.querySelector(".final-envelope__seal");
      const fold = envelope.querySelector(".final-envelope__fold");
      const finish = fold.animate([
        { transform: "perspective(420px) rotateX(0)", opacity: 1 },
        { transform: "perspective(420px) rotateX(64deg)", opacity: .72 },
      ], { duration: 200, easing: "cubic-bezier(.2,.72,.22,1)" });
      seal.animate([
        { transform: "translate(-50%, -50%) rotate(-9deg)" },
        { transform: "translate(-50%, -60%) rotate(-5deg) scale(1.05)", opacity: .8 },
      ], { duration: 200, easing: "cubic-bezier(.2,.72,.22,1)" });
      await finish.finished.catch(() => {});
    }
    openLetterModal("", paragraphs);
    opening = false;
  });

  const optional = Array.isArray(state.messages.letters) ? state.messages.letters : [];
  for (const letter of optional) {
    const title = pickMsg(letter.title);
    const body = Array.isArray(letter.paragraphs) ? letter.paragraphs.filter((text) => String(text).trim()) : [];
    if (!title && !body.length) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "envelope-card";
    button.textContent = title || "Open note";
    button.setAttribute("aria-haspopup", "dialog");
    button.addEventListener("click", () => {
      button.focus({ preventScroll: true });
      openLetterModal(title, body, letter.date || "");
    });
    byId("lettersGrid").append(button);
    byId("lettersSection").hidden = false;
  }
  setOptionalText(byId("footerNote"), pickMsg(state.messages.secrets?.footerLine));
}

function setupReveals() {
  if (motion.matches || !("IntersectionObserver" in window)) return;
  const observer = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      if (!motion.matches) {
        target.animate([{ translate: "0 9px" }, { translate: "0 0" }], {
          duration: 370, easing: "cubic-bezier(.2,.72,.22,1)",
        });
      }
      observer.unobserve(target);
    }
  }, { threshold: .13 });
  document.querySelectorAll(".reveal").forEach((element) => observer.observe(element));
}

function boot(vault) {
  const { manifest, messages } = vault;
  state.vault = vault;
  state.manifest = manifest;
  state.messages = messages;
  byId("heroChapterTitle").textContent = manifest.chapters[0].title;
  if (manifest.recipient) {
    const dedication = `For ${manifest.recipient}`;
    document.title = `Memory Lane — ${dedication}`;
    document.querySelectorAll("[data-recipient]").forEach((element) => setOptionalText(element, dedication));
  }
  setupOpener(manifest.chapters[0]);
  renderChapters(manifest.chapters);
  setupNavigation(manifest.chapters);
  setupViewer();
  setupLetters();
  setupReveals();
}

setupEntrance();
