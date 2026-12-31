/* BabKita Admin Console (local working copy):
 * - Pengaturan Aplikasi (storeSettings/app)
 * - Media & Embed (storeSettings/media)
 * - Promosi & Banner (storeSettings/banners)
 * - Pengguna & Penulis (agregasi read-only dari books, ebookAccess, storeOrders, communityPosts)
 * Localhost memakai localStorage untuk dokumen pengaturan agar pratinjau tidak menulis ke produksi.
 */

var BK_PREVIEW_HOST = (function() {
  var host = String((window.location && window.location.hostname) || "").toLowerCase();
  if (host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0" || host === "[::1]" || host === "::1") return true;
  if (host === "app.babkita.com" || host === "www.app.babkita.com" || host === "babkita.com" || host === "www.babkita.com") return false;
  return /(^|\.)(pinggy-free\.link|free\.pinggy\.net|trycloudflare\.com|loca\.lt|localhost\.run|lhr\.life|serveousercontent\.com)$/.test(host);
})();
var BK_LOCAL_PREVIEW = BK_PREVIEW_HOST;

var BK_APP_DEFAULTS = {
  siteName: "BabKita App",
  tagline: "Satu Bab, Sejuta Cerita",
  description: "BabKita App – Satu Bab, Sejuta Cerita. Platform literasi digital untuk membaca, menulis, menerbitkan, dan berbagi cerita.",
  contactEmail: "",
  contactWhatsapp: "",
  enableWriting: true,
  enableCommunity: true,
  enableStore: true,
  enableEperpus: true,
  maintenanceMode: false,
  maintenanceMessage: "Aplikasi BabKita sedang dalam pemeliharaan. Silakan coba beberapa saat lagi."
};

var bkAppSettings = null;
var bkAppSettingsConfigured = false;
var bkMediaSettings = null;
var bkBanners = [];
var bkMediaEmbeds = [];
var bkEditingEmbedId = null;
var bkEditingBannerId = null;
var bkStaticBannersHtml = null;
var bkUsersPromise = null;
var bkUsersCache = null;
var bkStyleInjected = false;

function bkTrim(v, max) {
  return String(v == null ? "" : v).trim().slice(0, max || 500);
}

function bkBool(v, fallback) {
  if (v === undefined || v === null) return fallback;
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  var s = String(v).toLowerCase();
  if (s === "true" || s === "1" || s === "on" || s === "ya") return true;
  if (s === "false" || s === "0" || s === "off" || s === "tidak") return false;
  return fallback;
}

function bkNumber(v) {
  if (typeof v === "number" && isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    var n = Number(v);
    if (isFinite(n)) return n;
  }
  return 0;
}

function bkTimeValue(v) {
  if (typeof v === "number" && isFinite(v)) return v;
  if (v && typeof v.toDate === "function") {
    try { return v.toDate().getTime(); } catch (e) {}
  }
  if (typeof v === "string") {
    var t = Date.parse(v);
    if (isFinite(t)) return t;
  }
  return 0;
}

function bkMaxTime() {
  var max = 0;
  for (var i = 0; i < arguments.length; i++) {
    var t = bkTimeValue(arguments[i]);
    if (t > max) max = t;
  }
  return max;
}

function bkFormatTime(t) {
  if (!t) return "-";
  if (typeof formatDateTime === "function") {
    try { return formatDateTime(t); } catch (e) {}
  }
  try { return new Date(t).toLocaleString("id-ID"); } catch (e) { return "-"; }
}

function bkNormalizeWhatsappInput(raw) {
  var digits = String(raw || "").replace(/[^\d]/g, "");
  if (!digits) return "";
  if (digits.charAt(0) === "0") digits = "62" + digits.slice(1);
  else if (digits.charAt(0) === "8") digits = "62" + digits;
  return digits;
}

function bkNormalizeAppSettings(raw) {
  raw = raw || {};
  return {
    siteName: bkTrim(raw.siteName, 80) || BK_APP_DEFAULTS.siteName,
    tagline: bkTrim(raw.tagline, 120) || BK_APP_DEFAULTS.tagline,
    description: bkTrim(raw.description, 320) || BK_APP_DEFAULTS.description,
    contactEmail: bkTrim(raw.contactEmail, 120),
    contactWhatsapp: bkTrim(raw.contactWhatsapp, 30),
    enableWriting: bkBool(raw.enableWriting, true),
    enableCommunity: bkBool(raw.enableCommunity, true),
    enableStore: bkBool(raw.enableStore, true),
    enableEperpus: bkBool(raw.enableEperpus, true),
    maintenanceMode: bkBool(raw.maintenanceMode, false),
    maintenanceMessage: bkTrim(raw.maintenanceMessage, 300) || BK_APP_DEFAULTS.maintenanceMessage
  };
}

function bkPreviewBypassParam() {
  var host = String((window.location && window.location.hostname) || "").toLowerCase();
  if (/\.serveousercontent\.com$/.test(host)) return "serveo-skip-browser-warning=true";
  return "";
}

function bkDefaultShareUrl(kind) {
  var base = typeof babkitaShareBase === "function" ? babkitaShareBase() : "https://app.babkita.com";
  var params = [];
  var bypass = bkPreviewBypassParam();
  if (bypass) params.push(bypass);
  if (kind === "store") params.push("view=store");
  if (kind === "eperpus") params.push("view=ebook");
  return base + "/" + (params.length ? "?" + params.join("&") : "");
}

function bkNormalizeShareUrlInput(raw) {
  var s = bkTrim(raw, 600);
  if (!s) return "";
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(s)) s = "https://" + s;
  return s;
}

function bkCleanShareUrl(raw) {
  var s = bkTrim(raw, 600);
  return s && typeof safeExternalUrl === "function" && safeExternalUrl(s) ? s : "";
}

function bkNormalizeEmbed(item, index) {
  item = item || {};
  var id = bkTrim(item.id, 80) || ("embed-" + index);
  var type = bkTrim(item.type, 30).toLowerCase() || "other";
  return {
    id: id,
    title: bkTrim(item.title, 120) || "Media BabKita",
    type: type,
    value: String(item.value == null ? "" : item.value).trim().slice(0, 4000),
    enabled: bkBool(item.enabled, true)
  };
}

function bkNormalizeMediaSettings(raw) {
  raw = raw || {};
  var list = Array.isArray(raw.embeds) ? raw.embeds : [];
  var embeds = [];
  list.forEach(function(item, idx) {
    var normalized = bkNormalizeEmbed(item, idx);
    if (normalized.value) embeds.push(normalized);
  });
  return {
    homeShareUrl: bkCleanShareUrl(raw.homeShareUrl),
    storeShareUrl: bkCleanShareUrl(raw.storeShareUrl),
    eperpusShareUrl: bkCleanShareUrl(raw.eperpusShareUrl),
    embeds: embeds
  };
}

function bkSafeBannerImageSrc(raw) {
  var s = bkTrim(raw, 800);
  if (!s) return "";
  if (typeof safeImageSrc === "function") {
    var safe = safeImageSrc(s);
    if (safe) return safe;
  }
  if (/^\/[A-Za-z0-9._/-]+$/.test(s) || /^[A-Za-z0-9][A-Za-z0-9._/-]*\.(png|jpe?g|webp|gif|svg)$/i.test(s)) {
    if (s.indexOf("..") === -1) return s;
  }
  return "";
}

function bkNormalizeBanner(item, index) {
  item = item || {};
  return {
    id: bkTrim(item.id, 80) || ("banner-" + index),
    title: bkTrim(item.title, 120) || "Banner Promosi",
    imageUrl: bkTrim(item.imageUrl, 800),
    linkUrl: bkTrim(item.linkUrl, 500),
    enabled: bkBool(item.enabled, true)
  };
}

function bkNormalizeBanners(list) {
  if (!Array.isArray(list)) return [];
  var out = [];
  list.forEach(function(item, idx) {
    var normalized = bkNormalizeBanner(item, idx);
    if (normalized.imageUrl) out.push(normalized);
  });
  return out;
}

/* ===== Local preview storage adapter (no production writes on localhost) ===== */

function bkPreviewKey(docId) {
  return "babkita_preview_storeSettings_" + docId;
}

function bkReadConfigDoc(docId) {
  if (BK_LOCAL_PREVIEW) {
    try {
      var raw = window.localStorage.getItem(bkPreviewKey(docId));
      return Promise.resolve(raw ? JSON.parse(raw) : null);
    } catch (e) {
      return Promise.resolve(null);
    }
  }
  if (typeof db === "undefined" || !db) return Promise.resolve(null);
  return db.collection("storeSettings").doc(docId).get().then(function(snap) {
    return snap && snap.exists ? (snap.data() || {}) : null;
  }).catch(function(err) {
    console.warn("Gagal membaca storeSettings/" + docId + ":", err && err.message ? err.message : err);
    return null;
  });
}

function bkWriteConfigDoc(docId, data) {
  var payload = Object.assign({}, data || {});
  payload.updatedAt = Date.now();
  payload.updatedByUid = (typeof currentUser !== "undefined" && currentUser) ? currentUser.uid : "";
  if (BK_LOCAL_PREVIEW) {
    try {
      window.localStorage.setItem(bkPreviewKey(docId), JSON.stringify(payload));
      return Promise.resolve(payload);
    } catch (e) {
      return Promise.reject(e);
    }
  }
  return db.collection("storeSettings").doc(docId).set(payload, { merge: true }).then(function() {
    return payload;
  });
}

/* ===== Public site config ===== */

function bkInjectConsoleStyles() {
  if (bkStyleInjected) return;
  bkStyleInjected = true;
  var style = document.createElement("style");
  style.id = "bkAdminConsoleStyles";
  style.textContent =
    ".bk-maintenance-banner{background:#fef3c7;border-bottom:1px solid #fcd34d;color:#92400e;padding:10px 14px;font-size:13px;font-weight:700;text-align:center;line-height:1.5;}" +
    ".bk-footer-contact{font-size:12px;color:#64748b;margin:6px 0 10px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap;}" +
    ".bk-footer-contact a{color:#b45309;text-decoration:none;font-weight:700;}" +
    ".bk-embed-section{padding:0 15px;margin:18px auto 8px;max-width:1240px;}" +
    ".bk-embed-section.hidden{display:none;}" +
    ".bk-embed-head{display:flex;justify-content:space-between;align-items:center;gap:10px;margin:0 0 10px;}" +
    ".bk-embed-head h2{font-size:18px;font-weight:800;color:#1e293b;margin:0;}" +
    ".bk-embed-head span{font-size:12px;color:#64748b;}" +
    ".bk-embed-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px;}" +
    ".bk-embed-card{background:#fff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;box-shadow:0 3px 12px rgba(15,23,42,.04);}" +
    ".bk-embed-media{position:relative;width:100%;aspect-ratio:16/9;background:#0f172a;}" +
    ".bk-embed-media iframe{position:absolute;inset:0;width:100%;height:100%;border:0;}" +
    ".bk-embed-media .bk-embed-link{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;text-align:center;padding:18px;color:#f8fafc;font-size:14px;font-weight:700;text-decoration:none;overflow-wrap:anywhere;}" +
    ".bk-embed-body{padding:12px 14px;}" +
    ".bk-embed-title{font-size:14px;font-weight:800;color:#1e293b;line-height:1.35;overflow-wrap:anywhere;}" +
    ".bk-embed-type{font-size:11px;color:#64748b;margin-top:4px;text-transform:uppercase;letter-spacing:.03em;font-weight:700;}" +
    ".adm-console-card{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:16px;margin-bottom:16px;}" +
    ".adm-console-card h3{margin:0 0 6px;font-size:15px;font-weight:800;color:#0f172a;}" +
    ".adm-console-card p.adm-console-help{margin:0 0 12px;font-size:12px;color:#64748b;line-height:1.55;}" +
    ".adm-check-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px;margin:8px 0 12px;}" +
    ".adm-check{display:flex;align-items:flex-start;gap:8px;padding:10px 12px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc;font-size:12px;color:#334155;line-height:1.45;}" +
    ".adm-check input{margin-top:2px;}" +
    ".adm-form-row{display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap;}" +
    ".adm-form-row .form-group{margin-bottom:0;flex:1;min-width:190px;}" +
    ".adm-console-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:12px;}" +
    ".adm-share-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px;margin-top:12px;}" +
    ".adm-share-card{border:1px solid #e2e8f0;border-radius:12px;padding:12px;background:#f8fafc;min-width:0;}" +
    ".adm-share-card-label{font-size:11px;font-weight:800;color:#64748b;text-transform:uppercase;letter-spacing:.04em;}" +
    ".adm-share-card-url{font-size:12px;color:#1d4ed8;margin:6px 0 10px;overflow-wrap:anywhere;}" +
    ".adm-share-card .share-bar{margin-top:0;}" +
    ".adm-banner-thumb{width:100px;height:56px;object-fit:cover;border-radius:8px;border:1px solid #e2e8f0;background:#f8fafc;display:block;margin-bottom:5px;}" +
    ".bk-preview-only-note{background:#eff6ff;border:1px solid #bfdbfe;color:#1e40af;border-radius:10px;padding:10px 12px;font-size:12px;line-height:1.5;margin-bottom:14px;}" +
    ".bk-preview-admin-btn{position:fixed;right:14px;bottom:84px;z-index:9999;border:0;border-radius:999px;background:#b45309;color:#fff;font-size:12px;font-weight:800;padding:10px 14px;box-shadow:0 6px 18px rgba(15,23,42,.25);cursor:pointer;line-height:1.2;}" +
    ".bk-preview-admin-btn:active{transform:scale(.98);}";
  document.head.appendChild(style);
}

function bkApplyAppSettings() {
  var s = bkAppSettings || bkNormalizeAppSettings(null);
  if (!bkAppSettingsConfigured) {
    bkApplyFeatureVisibility(s);
    return;
  }
  var titleEl = document.querySelector("title");
  if (titleEl) titleEl.textContent = s.siteName + " – " + s.tagline;
  var meta = document.querySelector('meta[name="description"]');
  if (meta) meta.setAttribute("content", s.description);

  var footer = document.getElementById("siteFooter");
  if (footer) {
    var contactEl = document.getElementById("bkFooterContact");
    if (!contactEl) {
      contactEl = document.createElement("div");
      contactEl.id = "bkFooterContact";
      contactEl.className = "bk-footer-contact";
      var copyright = footer.querySelector(".site-footer-copyright");
      if (copyright && copyright.parentNode) copyright.parentNode.insertBefore(contactEl, copyright);
      else footer.appendChild(contactEl);
    }
    contactEl.innerHTML = "";
    if (s.contactEmail) {
      var mail = document.createElement("a");
      mail.href = "mailto:" + s.contactEmail;
      mail.textContent = s.contactEmail;
      contactEl.appendChild(document.createTextNode("Kontak: "));
      contactEl.appendChild(mail);
    }
    if (s.contactWhatsapp) {
      if (s.contactEmail) contactEl.appendChild(document.createTextNode(" · "));
      else contactEl.appendChild(document.createTextNode("Kontak: "));
      var wa = document.createElement("a");
      wa.href = "https://wa.me/" + s.contactWhatsapp;
      wa.target = "_blank";
      wa.rel = "noopener noreferrer";
      wa.textContent = "WhatsApp " + s.contactWhatsapp;
      contactEl.appendChild(wa);
    }
    contactEl.style.display = (s.contactEmail || s.contactWhatsapp) ? "flex" : "none";
  }

  var banner = document.getElementById("bkMaintenanceBanner");
  if (!banner) {
    banner = document.createElement("div");
    banner.id = "bkMaintenanceBanner";
    banner.className = "bk-maintenance-banner";
    if (document.body && document.body.firstChild) document.body.insertBefore(banner, document.body.firstChild);
    else if (document.body) document.body.appendChild(banner);
  }
  if (s.maintenanceMode) {
    banner.textContent = s.maintenanceMessage || BK_APP_DEFAULTS.maintenanceMessage;
    banner.style.display = "block";
  } else {
    banner.style.display = "none";
  }

  bkApplyFeatureVisibility(s);
}

function bkApplyFeatureVisibility(s) {
  function hide(el, hidden) {
    if (!el) return;
    el.style.display = hidden ? "none" : "";
    el.setAttribute("aria-hidden", hidden ? "true" : "false");
  }
  hide(document.getElementById("storeNavBtn"), !s.enableStore);
  hide(document.getElementById("eperpusNavBtn"), !s.enableEperpus);
  hide(document.getElementById("writeNavBtn"), !s.enableWriting || s.maintenanceMode);
  Array.prototype.forEach.call(document.querySelectorAll('#bottomNav button[data-view="store"]'), function(el) { hide(el, !s.enableStore); });
  Array.prototype.forEach.call(document.querySelectorAll('#bottomNav button[data-view="ebook"]'), function(el) { hide(el, !s.enableEperpus); });
  Array.prototype.forEach.call(document.querySelectorAll('#bottomNav button[data-view="community"]'), function(el) { hide(el, !s.enableCommunity); });

  var visible = document.querySelector("section[id]:not(.hidden)");
  if (visible && typeof showView === "function") {
    var id = visible.id;
    if ((id === "storeView" && !s.enableStore) || (id === "ebookView" && !s.enableEperpus) || (id === "communityView" && !s.enableCommunity)) {
      showView("home");
    }
  }
}

function bkFeatureEnabledForView(view) {
  var s = bkAppSettings || BK_APP_DEFAULTS;
  if (view === "store") return s.enableStore;
  if (view === "ebook") return s.enableEperpus;
  if (view === "community") return s.enableCommunity;
  return true;
}

function bkEnsurePreviewBypass(url) {
  if (!BK_PREVIEW_HOST) return url;
  var bypass = bkPreviewBypassParam();
  if (!bypass) return url;
  try {
    var u = new URL(url);
    var origin = window.location.origin;
    if (u.origin !== origin) return url;
    var key = bypass.split("=")[0];
    if (!u.searchParams.has(key)) {
      u.searchParams.set(key, "true");
      return u.href;
    }
  } catch (e) {}
  return url;
}

function bkShareUrlFor(kind) {
  var m = bkMediaSettings || bkNormalizeMediaSettings(null);
  var url;
  if (kind === "store") url = m.storeShareUrl || bkDefaultShareUrl("store");
  else if (kind === "eperpus") url = m.eperpusShareUrl || bkDefaultShareUrl("eperpus");
  else url = m.homeShareUrl || bkDefaultShareUrl("home");
  return bkEnsurePreviewBypass(url);
}

function bkRenderPublicShareBars() {
  if (typeof renderShareBar !== "function") return;
  var s = bkAppSettings || BK_APP_DEFAULTS;
  var items = [
    { id: "homeShareBar", url: bkShareUrlFor("home"), title: s.siteName, text: "Kunjungi " + s.siteName + " – " + s.tagline, label: "Bagikan beranda:" },
    { id: "storePageShareBar", url: bkShareUrlFor("store"), title: "Toko Buku BabKita", text: "Jelajahi Toko Buku BabKita", label: "Bagikan toko:" },
    { id: "eperpusPageShareBar", url: bkShareUrlFor("eperpus"), title: "E-Perpus BabKita", text: "Jelajahi E-Perpus BabKita", label: "Bagikan E-Perpus:" }
  ];
  items.forEach(function(item) {
    var el = document.getElementById(item.id);
    if (!el) return;
    renderShareBar(el, { url: item.url, title: item.title, text: item.text, label: item.label });
  });
}

function bkYoutubeIdFromUrl(raw) {
  var s = String(raw || "").trim();
  if (!s) return "";
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  var u;
  try { u = new URL(s); } catch (e) { return ""; }
  var host = String(u.hostname || "").toLowerCase().replace(/^www\./, "");
  if (host === "youtu.be") return (u.pathname.split("/")[1] || "").slice(0, 20);
  if (host === "youtube.com" || host === "m.youtube.com" || host === "youtube-nocookie.com") {
    if (u.pathname.indexOf("/embed/") === 0) return (u.pathname.split("/")[2] || "").slice(0, 20);
    if (u.pathname.indexOf("/shorts/") === 0) return (u.pathname.split("/")[2] || "").slice(0, 20);
    if (u.pathname.indexOf("/live/") === 0) return (u.pathname.split("/")[2] || "").slice(0, 20);
    return u.searchParams.get("v") || "";
  }
  return "";
}

function bkExtractIframeSrc(raw) {
  var s = String(raw || "").trim();
  if (s.indexOf("<iframe") === -1) return "";
  try {
    var doc = new DOMParser().parseFromString(s, "text/html");
    var ifr = doc.querySelector("iframe");
    return ifr ? String(ifr.getAttribute("src") || "").trim() : "";
  } catch (e) {
    return "";
  }
}

function bkSocialEmbedSrc(src) {
  var u;
  try { u = new URL(src); } catch (e) { return ""; }
  var host = String(u.hostname || "").toLowerCase().replace(/^www\./, "");
  if (host === "instagram.com" || host === "m.instagram.com") {
    var ig = u.pathname.match(/^\/(p|reel|reels|tv)\/([A-Za-z0-9_-]+)/);
    if (ig) return "https://www.instagram.com/" + (ig[1] === "reels" ? "reel" : ig[1]) + "/" + ig[2] + "/embed";
  }
  if (host === "tiktok.com" || host === "m.tiktok.com") {
    var tt = u.pathname.match(/\/video\/(\d+)/);
    if (tt) return "https://www.tiktok.com/embed/v2/" + tt[1];
  }
  if (host === "facebook.com" || host === "m.facebook.com" || host === "fb.watch") {
    if (host === "fb.watch" || u.pathname.indexOf("/videos/") !== -1 || u.pathname.indexOf("/watch") !== -1) {
      return "https://www.facebook.com/plugins/video.php?href=" + encodeURIComponent(u.href) + "&show_text=false";
    }
  }
  return "";
}

function bkResolveEmbedSrc(item) {
  var raw = String((item && item.value) || "").trim();
  if (!raw) return "";
  var src = bkExtractIframeSrc(raw) || raw;
  var ytId = bkYoutubeIdFromUrl(src);
  if (ytId && /^[A-Za-z0-9_-]{11}$/.test(ytId)) {
    return "https://www.youtube.com/embed/" + encodeURIComponent(ytId);
  }
  var social = bkSocialEmbedSrc(src);
  if (social) return social;
  var u;
  try { u = new URL(src); } catch (e) { return ""; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return "";
  return u.href;
}

function bkRenderHomeEmbeds() {
  var section = document.getElementById("homeEmbedSection");
  var list = document.getElementById("homeEmbedList");
  if (!section || !list) return;

  var active = (bkMediaSettings && bkMediaSettings.embeds ? bkMediaSettings.embeds : []).filter(function(item) {
    return item && item.enabled && item.value;
  });

  list.innerHTML = "";
  if (!active.length) {
    section.classList.add("hidden");
    return;
  }
  section.classList.remove("hidden");

  active.forEach(function(item) {
    var card = document.createElement("div");
    card.className = "bk-embed-card";

    var media = document.createElement("div");
    media.className = "bk-embed-media";
    var src = bkResolveEmbedSrc(item);
    if (src) {
      var iframe = document.createElement("iframe");
      iframe.src = src;
      iframe.loading = "lazy";
      iframe.allowFullscreen = true;
      iframe.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
      iframe.setAttribute("allow", "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share");
      iframe.title = item.title || "Media BabKita";
      media.appendChild(iframe);
    } else {
      var url = typeof safeExternalUrl === "function" ? safeExternalUrl(item.value) : "";
      if (url) {
        var link = document.createElement("a");
        link.className = "bk-embed-link";
        link.href = url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = "Buka media: " + url;
        media.appendChild(link);
      } else {
        var placeholder = document.createElement("div");
        placeholder.className = "bk-embed-link";
        placeholder.textContent = "Konten embed belum valid.";
        media.appendChild(placeholder);
      }
    }

    var body = document.createElement("div");
    body.className = "bk-embed-body";
    var title = document.createElement("div");
    title.className = "bk-embed-title";
    title.textContent = item.title || "Media BabKita";
    var type = document.createElement("div");
    type.className = "bk-embed-type";
    type.textContent = item.type || "media";
    body.appendChild(title);
    body.appendChild(type);

    card.appendChild(media);
    card.appendChild(body);
    list.appendChild(card);
  });
}

function bkOpenBannerLink(raw) {
  var link = String(raw || "").trim();
  if (!link) return;
  if (link.indexOf("view:") === 0) {
    if (typeof showView === "function") showView(link.slice(5));
    return;
  }
  if (link.charAt(0) === "?" || link.charAt(0) === "/") {
    window.location.href = link;
    return;
  }
  if (/^https?:\/\//i.test(link)) {
    window.open(link, "_blank", "noopener,noreferrer");
    return;
  }
  if (typeof showView === "function") showView(link);
}

function bkCaptureStaticBanners() {
  if (bkStaticBannersHtml !== null) return;
  var track = document.getElementById("bannerCarousel");
  if (track) bkStaticBannersHtml = track.innerHTML;
}

function bkRenderPublicBanners() {
  var track = document.getElementById("bannerCarousel");
  if (!track) return;
  bkCaptureStaticBanners();
  var active = (bkBanners || []).filter(function(item) {
    return item && item.enabled && bkSafeBannerImageSrc(item.imageUrl);
  });
  if (!active.length) {
    if (bkStaticBannersHtml !== null && track.innerHTML !== bkStaticBannersHtml) {
      track.innerHTML = bkStaticBannersHtml;
    }
    return;
  }
  track.innerHTML = "";
  active.forEach(function(item, idx) {
    var slide = document.createElement("div");
    slide.className = "banner-slide";
    if (item.linkUrl) {
      slide.style.cursor = "pointer";
      slide.addEventListener("click", function() { bkOpenBannerLink(item.linkUrl); });
    }
    var img = document.createElement("img");
    img.src = bkSafeBannerImageSrc(item.imageUrl);
    img.alt = item.title || ("Banner " + (idx + 1) + " BabKita");
    img.loading = idx === 0 ? "eager" : "lazy";
    img.addEventListener("error", function() {
      if (slide.parentNode) slide.parentNode.removeChild(slide);
    });
    slide.appendChild(img);
    track.appendChild(slide);
  });
}

function bkLoadPublicSiteConfig() {
  return Promise.all([
    bkReadConfigDoc("app"),
    bkReadConfigDoc("media"),
    bkReadConfigDoc("banners")
  ]).then(function(results) {
    bkAppSettingsConfigured = !!results[0];
    bkAppSettings = bkNormalizeAppSettings(results[0]);
    bkMediaSettings = bkNormalizeMediaSettings(results[1]);
    bkBanners = bkNormalizeBanners(results[2] && results[2].items);
    bkApplyAppSettings();
    bkRenderPublicShareBars();
    bkRenderHomeEmbeds();
    bkRenderPublicBanners();
  }).catch(function(err) {
    console.warn("Konfigurasi situs gagal dimuat:", err && err.message ? err.message : err);
    bkAppSettingsConfigured = false;
    bkAppSettings = bkNormalizeAppSettings(null);
    bkMediaSettings = bkNormalizeMediaSettings(null);
    bkBanners = [];
    bkApplyAppSettings();
    bkRenderPublicShareBars();
    bkRenderHomeEmbeds();
    bkRenderPublicBanners();
  });
}

/* ===== Wrappers: feature gate without modifying production app.js ===== */

function bkWrapGlobalNavigation() {
  if (typeof window.showView === "function" && !window.showView.__bkConsoleWrapped) {
    var originalShowView = window.showView;
    var wrappedShowView = function(v) {
      if (typeof v === "string" && bkFeatureEnabledForView(v) === false) {
        v = "home";
      }
      return originalShowView.apply(this, arguments.length ? [v] : arguments);
    };
    wrappedShowView.__bkConsoleWrapped = true;
    window.showView = wrappedShowView;
  }
  if (typeof window.openModal === "function" && !window.openModal.__bkConsoleWrapped) {
    var originalOpenModal = window.openModal;
    var wrappedOpenModal = function(id) {
      var s = bkAppSettings || BK_APP_DEFAULTS;
      if (id === "writeModal") {
        if (!s.enableWriting) {
          alert("Fitur menulis sedang dinonaktifkan oleh pengelola aplikasi.");
          return;
        }
        if (s.maintenanceMode) {
          alert(s.maintenanceMessage || BK_APP_DEFAULTS.maintenanceMessage);
          return;
        }
      }
      return originalOpenModal.apply(this, arguments);
    };
    wrappedOpenModal.__bkConsoleWrapped = true;
    window.openModal = wrappedOpenModal;
  }
}

function bkHandleInitialViewFromUrl() {
  try {
    var params = new URLSearchParams(window.location.search);
    var v = String(params.get("view") || params.get("halaman") || "").toLowerCase();
    if (v === "toko") v = "store";
    if (v === "eperpus") v = "ebook";
    if (["home", "store", "ebook", "community"].indexOf(v) === -1) return;
    setTimeout(function() {
      if (typeof showView === "function") showView(v);
    }, 0);
  } catch (e) {}
}

/* ===== Admin: Pengaturan Aplikasi ===== */

function bkFillAppSettingsForm(s) {
  function val(id, value) { var el = document.getElementById(id); if (el) el.value = value || ""; }
  function chk(id, value) { var el = document.getElementById(id); if (el) el.checked = !!value; }
  val("appSettingSiteName", s.siteName);
  val("appSettingTagline", s.tagline);
  val("appSettingDescription", s.description);
  val("appSettingContactEmail", s.contactEmail);
  val("appSettingContactWhatsapp", s.contactWhatsapp);
  val("appSettingMaintenanceMessage", s.maintenanceMessage);
  chk("appSettingEnableWriting", s.enableWriting);
  chk("appSettingEnableCommunity", s.enableCommunity);
  chk("appSettingEnableStore", s.enableStore);
  chk("appSettingEnableEperpus", s.enableEperpus);
  chk("appSettingMaintenanceMode", s.maintenanceMode);
}

function loadAdminAppSettings() {
  var status = document.getElementById("appSettingsStatus");
  if (status) status.textContent = "Memuat pengaturan aplikasi...";
  bkReadConfigDoc("app").then(function(raw) {
    bkAppSettingsConfigured = !!raw;
    bkAppSettings = bkNormalizeAppSettings(raw);
    bkFillAppSettingsForm(bkAppSettings);
    bkApplyAppSettings();
    if (status) status.textContent = "Pengaturan aktif dimuat. " + (BK_LOCAL_PREVIEW ? "Mode pratinjau lokal: perubahan disimpan di browser ini." : "Perubahan akan disimpan ke server.");
  }).catch(function(err) {
    if (status) status.textContent = "Gagal memuat pengaturan: " + (err && err.message ? err.message : err);
  });
}

function saveAppSettings() {
  if (typeof isMainAdmin !== "function" || !isMainAdmin(currentUser)) {
    alert("Hanya Main Admin yang dapat mengubah pengaturan aplikasi.");
    return;
  }
  var siteName = bkTrim((document.getElementById("appSettingSiteName") || {}).value, 80);
  var tagline = bkTrim((document.getElementById("appSettingTagline") || {}).value, 120);
  var description = bkTrim((document.getElementById("appSettingDescription") || {}).value, 320);
  var email = bkTrim((document.getElementById("appSettingContactEmail") || {}).value, 120);
  var whatsappRaw = bkTrim((document.getElementById("appSettingContactWhatsapp") || {}).value, 30);
  var whatsapp = bkNormalizeWhatsappInput(whatsappRaw);
  var maintenanceMessage = bkTrim((document.getElementById("appSettingMaintenanceMessage") || {}).value, 300);

  if (!siteName) {
    alert("Nama aplikasi wajib diisi.");
    return;
  }
  if (!tagline) tagline = BK_APP_DEFAULTS.tagline;
  if (!description) description = BK_APP_DEFAULTS.description;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    alert("Format email kontak tidak valid.");
    return;
  }
  if (whatsapp && !/^62\d{8,14}$/.test(whatsapp)) {
    alert("Nomor WhatsApp kontak tidak valid. Gunakan format 62xxxxxxxxxx.");
    return;
  }

  var data = {
    siteName: siteName,
    tagline: tagline,
    description: description,
    contactEmail: email,
    contactWhatsapp: whatsapp,
    enableWriting: !!(document.getElementById("appSettingEnableWriting") || {}).checked,
    enableCommunity: !!(document.getElementById("appSettingEnableCommunity") || {}).checked,
    enableStore: !!(document.getElementById("appSettingEnableStore") || {}).checked,
    enableEperpus: !!(document.getElementById("appSettingEnableEperpus") || {}).checked,
    maintenanceMode: !!(document.getElementById("appSettingMaintenanceMode") || {}).checked,
    maintenanceMessage: maintenanceMessage || BK_APP_DEFAULTS.maintenanceMessage
  };

  var status = document.getElementById("appSettingsStatus");
  if (status) status.textContent = "Menyimpan pengaturan aplikasi...";
  bkWriteConfigDoc("app", data).then(function() {
    bkAppSettingsConfigured = true;
    bkAppSettings = bkNormalizeAppSettings(data);
    bkFillAppSettingsForm(bkAppSettings);
    bkApplyAppSettings();
    if (status) status.textContent = "Pengaturan aplikasi berhasil disimpan.";
    alert("Pengaturan aplikasi berhasil disimpan.");
  }).catch(function(err) {
    if (status) status.textContent = "Gagal menyimpan pengaturan: " + (err && err.message ? err.message : err);
    alert("Gagal menyimpan pengaturan aplikasi: " + (err && err.message ? err.message : err));
  });
}

/* ===== Admin: Media & Embed ===== */

function bkSetMediaInputs(m) {
  var home = document.getElementById("mediaHomeShareUrl");
  var store = document.getElementById("mediaStoreShareUrl");
  var eperpus = document.getElementById("mediaEperpusShareUrl");
  if (home) home.value = m.homeShareUrl || "";
  if (store) store.value = m.storeShareUrl || "";
  if (eperpus) eperpus.value = m.eperpusShareUrl || "";
}

function bkCollectMediaShareInputs() {
  var home = bkNormalizeShareUrlInput((document.getElementById("mediaHomeShareUrl") || {}).value);
  var store = bkNormalizeShareUrlInput((document.getElementById("mediaStoreShareUrl") || {}).value);
  var eperpus = bkNormalizeShareUrlInput((document.getElementById("mediaEperpusShareUrl") || {}).value);
  var fields = [
    ["URL beranda", home],
    ["URL toko buku", store],
    ["URL e-perpus", eperpus]
  ];
  for (var i = 0; i < fields.length; i++) {
    if (fields[i][1] && !safeExternalUrl(fields[i][1])) {
      alert(fields[i][0] + " tidak valid. Contoh: https://app.babkita.com/?view=store");
      return null;
    }
  }
  return { homeShareUrl: home, storeShareUrl: store, eperpusShareUrl: eperpus };
}

function bkSaveMediaDoc(shareOverrides, embeds) {
  var m = bkMediaSettings || bkNormalizeMediaSettings(null);
  var data = {
    homeShareUrl: shareOverrides ? shareOverrides.homeShareUrl : (m.homeShareUrl || ""),
    storeShareUrl: shareOverrides ? shareOverrides.storeShareUrl : (m.storeShareUrl || ""),
    eperpusShareUrl: shareOverrides ? shareOverrides.eperpusShareUrl : (m.eperpusShareUrl || ""),
    embeds: embeds || m.embeds || []
  };
  return bkWriteConfigDoc("media", data).then(function() {
    bkMediaSettings = bkNormalizeMediaSettings(data);
    bkRenderPublicShareBars();
    bkRenderHomeEmbeds();
    return bkMediaSettings;
  });
}

function renderAdminSharePreviews() {
  var box = document.getElementById("adminMediaSharePreviews");
  if (!box) return;
  box.innerHTML = "";
  var cards = [
    { label: "URL Beranda", kind: "home", url: bkShareUrlFor("home"), text: "Bagikan beranda BabKita" },
    { label: "URL Toko Buku", kind: "store", url: bkShareUrlFor("store"), text: "Bagikan Toko Buku BabKita" },
    { label: "URL E-Perpus", kind: "eperpus", url: bkShareUrlFor("eperpus"), text: "Bagikan E-Perpus BabKita" }
  ];
  cards.forEach(function(card) {
    var boxEl = document.createElement("div");
    boxEl.className = "adm-share-card";
    var label = document.createElement("div");
    label.className = "adm-share-card-label";
    label.textContent = card.label;
    var url = document.createElement("a");
    url.className = "adm-share-card-url";
    url.href = card.url;
    url.target = "_blank";
    url.rel = "noopener noreferrer";
    url.textContent = card.url;
    url.style.textDecoration = "underline";
    boxEl.appendChild(label);
    boxEl.appendChild(url);
    var bar = document.createElement("div");
    bar.className = "share-bar";
    if (typeof renderShareBar === "function") {
      renderShareBar(bar, { url: card.url, text: card.text, label: "Bagikan:" });
    }
    boxEl.appendChild(bar);
    box.appendChild(boxEl);
  });
}

function bkEmbedValuePreview(value) {
  var s = String(value || "").trim();
  if (s.indexOf("<iframe") !== -1) return "Kode embed iframe";
  if (s.length > 110) return s.slice(0, 107) + "...";
  return s || "-";
}

function renderAdminMediaEmbeds() {
  var container = document.getElementById("adminMediaEmbedList");
  if (!container) return;
  container.innerHTML = "";
  var table = buildAdminTable(["Judul", "Jenis", "Status", "Isi / URL", "Aksi"]);
  if (!bkMediaEmbeds.length) {
    appendEmptyTableRow(table.tbody, 5, "Belum ada embed media. Tempel URL YouTube atau kode embed di formulir di atas.");
    container.appendChild(table.wrap);
    return;
  }
  bkMediaEmbeds.forEach(function(item) {
    var tr = document.createElement("tr");
    var tdTitle = document.createElement("td");
    tdTitle.appendChild(buildAdminCell("adm-cell-title", item.title || "(Tanpa judul)"));
    var tdType = document.createElement("td");
    tdType.textContent = item.type || "other";
    var tdStatus = document.createElement("td");
    tdStatus.appendChild(buildAdminStatusPill(
      item.enabled ? "Aktif" : "Nonaktif",
      item.enabled ? "#15803d" : "#b45309",
      item.enabled ? "#dcfce7" : "#fef3c7"
    ));
    var tdValue = document.createElement("td");
    tdValue.appendChild(buildAdminCell("adm-cell-sub", bkEmbedValuePreview(item.value)));
    var tdActions = document.createElement("td");
    var actions = document.createElement("div");
    actions.className = "adm-actions";
    actions.appendChild(createActionButton("Ubah", "#b45309", "#fffbeb", "#fde68a", function() { openMediaEmbedEditor(item.id); }));
    actions.appendChild(createActionButton(item.enabled ? "Nonaktifkan" : "Aktifkan", "#334155", "#f1f5f9", "#cbd5e1", function() { toggleMediaEmbed(item.id); }));
    actions.appendChild(createActionButton("Hapus", "#b91c1c", "#fee2e2", "#fecaca", function() { deleteMediaEmbed(item.id); }));
    tdActions.appendChild(actions);
    tr.appendChild(tdTitle);
    tr.appendChild(tdType);
    tr.appendChild(tdStatus);
    tr.appendChild(tdValue);
    tr.appendChild(tdActions);
    table.tbody.appendChild(tr);
  });
  container.appendChild(table.wrap);
}

function loadAdminMediaSettings() {
  var status = document.getElementById("mediaSettingsStatus");
  if (status) status.textContent = "Memuat Media & Embed...";
  bkReadConfigDoc("media").then(function(raw) {
    bkMediaSettings = bkNormalizeMediaSettings(raw);
    bkMediaEmbeds = bkMediaSettings.embeds.slice();
    bkSetMediaInputs(bkMediaSettings);
    renderAdminSharePreviews();
    renderAdminMediaEmbeds();
    resetMediaEmbedForm();
    if (status) status.textContent = "Pengaturan Media & Embed dimuat. " + (BK_LOCAL_PREVIEW ? "Mode pratinjau lokal: data disimpan di browser ini." : "Data disimpan di storeSettings/media.");
  }).catch(function(err) {
    if (status) status.textContent = "Gagal memuat Media & Embed: " + (err && err.message ? err.message : err);
  });
}

function resetMediaShareUrls() {
  if (!isMainAdmin(currentUser)) {
    alert("Hanya Main Admin yang dapat mengubah URL berbagi.");
    return;
  }
  var status = document.getElementById("mediaSettingsStatus");
  if (status) status.textContent = "Mengembalikan ke URL otomatis...";
  bkSaveMediaDoc({ homeShareUrl: "", storeShareUrl: "", eperpusShareUrl: "" }, bkMediaEmbeds).then(function() {
    bkSetMediaInputs(bkMediaSettings);
    renderAdminSharePreviews();
    if (status) status.textContent = "URL berbagi otomatis aktif (mengikuti alamat situs).";
    alert("URL berbagi dikembalikan ke otomatis.");
  }).catch(function(err) {
    if (status) status.textContent = "Gagal mengembalikan URL otomatis: " + (err && err.message ? err.message : err);
    alert("Gagal mengembalikan URL otomatis: " + (err && err.message ? err.message : err));
  });
}

function saveMediaShareUrls() {
  if (!isMainAdmin(currentUser)) {
    alert("Hanya Main Admin yang dapat mengubah URL berbagi.");
    return;
  }
  var share = bkCollectMediaShareInputs();
  if (!share) return;
  var status = document.getElementById("mediaSettingsStatus");
  if (status) status.textContent = "Menyimpan URL berbagi...";
  bkSaveMediaDoc(share, bkMediaEmbeds).then(function() {
    bkSetMediaInputs(bkMediaSettings);
    renderAdminSharePreviews();
    if (status) status.textContent = "URL berbagi berhasil disimpan.";
    alert("URL berbagi berhasil disimpan.");
  }).catch(function(err) {
    if (status) status.textContent = "Gagal menyimpan URL berbagi: " + (err && err.message ? err.message : err);
    alert("Gagal menyimpan URL berbagi: " + (err && err.message ? err.message : err));
  });
}

function resetMediaEmbedForm() {
  bkEditingEmbedId = null;
  var ids = ["mediaEmbedTitle", "mediaEmbedValue"];
  ids.forEach(function(id) { var el = document.getElementById(id); if (el) el.value = ""; });
  var type = document.getElementById("mediaEmbedType");
  if (type) type.value = "youtube";
  var enabled = document.getElementById("mediaEmbedEnabled");
  if (enabled) enabled.checked = true;
  var btn = document.getElementById("mediaEmbedSaveBtn");
  if (btn) btn.textContent = "+ Tambah Embed";
}

function openMediaEmbedEditor(id) {
  var item = bkMediaEmbeds.find(function(x) { return x.id === id; });
  if (!item) return;
  bkEditingEmbedId = id;
  var title = document.getElementById("mediaEmbedTitle");
  var type = document.getElementById("mediaEmbedType");
  var value = document.getElementById("mediaEmbedValue");
  var enabled = document.getElementById("mediaEmbedEnabled");
  var btn = document.getElementById("mediaEmbedSaveBtn");
  if (title) title.value = item.title || "";
  if (type) type.value = item.type || "other";
  if (value) value.value = item.value || "";
  if (enabled) enabled.checked = !!item.enabled;
  if (btn) btn.textContent = "Perbarui Embed";
  var box = document.getElementById("adminMediaEmbedFormBox");
  if (box && typeof box.scrollIntoView === "function") box.scrollIntoView({ behavior: "smooth", block: "start" });
}

function bkValidateEmbedValue(type, value) {
  var v = String(value || "").trim();
  if (!v) return "Isi URL atau kode embed wajib diisi.";
  if (v.indexOf("<iframe") !== -1) {
    var src = bkExtractIframeSrc(v);
    if (!src || !safeExternalUrl(src)) return "Kode embed iframe harus memiliki atribut src dengan http:// atau https://";
    return "";
  }
  if (type === "youtube" && bkYoutubeIdFromUrl(v)) return "";
  if (!safeExternalUrl(v)) return "Masukkan URL http:// atau https://, atau tempel kode embed <iframe> yang valid.";
  return "";
}

function saveMediaEmbedFromForm() {
  if (!isMainAdmin(currentUser)) {
    alert("Hanya Main Admin yang dapat mengelola embed media.");
    return;
  }
  var title = bkTrim((document.getElementById("mediaEmbedTitle") || {}).value, 120) || "Media BabKita";
  var type = bkTrim((document.getElementById("mediaEmbedType") || {}).value, 30) || "other";
  var value = String((document.getElementById("mediaEmbedValue") || {}).value || "").trim().slice(0, 4000);
  var enabled = !!(document.getElementById("mediaEmbedEnabled") || {}).checked;
  var validation = bkValidateEmbedValue(type, value);
  if (validation) {
    alert(validation);
    return;
  }

  var next = bkMediaEmbeds.slice();
  if (bkEditingEmbedId) {
    var found = false;
    next = next.map(function(item) {
      if (item.id !== bkEditingEmbedId) return item;
      found = true;
      return { id: item.id, title: title, type: type, value: value, enabled: enabled };
    });
    if (!found) next.push({ id: bkEditingEmbedId, title: title, type: type, value: value, enabled: enabled });
  } else {
    next.push({
      id: "embed-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7),
      title: title,
      type: type,
      value: value,
      enabled: enabled
    });
  }

  var status = document.getElementById("mediaSettingsStatus");
  if (status) status.textContent = "Menyimpan embed media...";
  bkSaveMediaDoc(null, next).then(function() {
    bkMediaEmbeds = bkMediaSettings.embeds.slice();
    renderAdminMediaEmbeds();
    resetMediaEmbedForm();
    if (status) status.textContent = "Embed media berhasil disimpan.";
    alert("Embed media berhasil disimpan.");
  }).catch(function(err) {
    if (status) status.textContent = "Gagal menyimpan embed: " + (err && err.message ? err.message : err);
    alert("Gagal menyimpan embed: " + (err && err.message ? err.message : err));
  });
}

function toggleMediaEmbed(id) {
  if (!isMainAdmin(currentUser)) return;
  var next = bkMediaEmbeds.map(function(item) {
    if (item.id !== id) return item;
    return { id: item.id, title: item.title, type: item.type, value: item.value, enabled: !item.enabled };
  });
  bkSaveMediaDoc(null, next).then(function() {
    bkMediaEmbeds = bkMediaSettings.embeds.slice();
    renderAdminMediaEmbeds();
  }).catch(function(err) {
    alert("Gagal mengubah status embed: " + (err && err.message ? err.message : err));
  });
}

function deleteMediaEmbed(id) {
  if (!isMainAdmin(currentUser)) return;
  var item = bkMediaEmbeds.find(function(x) { return x.id === id; });
  if (!item) return;
  askConfirm({
    title: "Hapus Embed Media",
    message: 'Hapus embed "' + (item.title || "Media") + '"?',
    confirmLabel: "Hapus",
    danger: true
  }).then(function(ok) {
    if (!ok) return;
    var next = bkMediaEmbeds.filter(function(x) { return x.id !== id; });
    bkSaveMediaDoc(null, next).then(function() {
      bkMediaEmbeds = bkMediaSettings.embeds.slice();
      renderAdminMediaEmbeds();
      if (bkEditingEmbedId === id) resetMediaEmbedForm();
    }).catch(function(err) {
      alert("Gagal menghapus embed: " + (err && err.message ? err.message : err));
    });
  });
}

/* ===== Admin: Promosi & Banner ===== */

function bkSetBannerForm(item) {
  var title = document.getElementById("bannerTitle");
  var image = document.getElementById("bannerImageUrl");
  var link = document.getElementById("bannerLinkUrl");
  var enabled = document.getElementById("bannerEnabled");
  var btn = document.getElementById("bannerSaveBtn");
  if (title) title.value = item ? (item.title || "") : "";
  if (image) image.value = item ? (item.imageUrl || "") : "";
  if (link) link.value = item ? (item.linkUrl || "") : "";
  if (enabled) enabled.checked = item ? !!item.enabled : true;
  if (btn) btn.textContent = item ? "Perbarui Banner" : "+ Tambah Banner";
}

function resetBannerForm() {
  bkEditingBannerId = null;
  bkSetBannerForm(null);
}

function renderAdminBanners() {
  var container = document.getElementById("adminBannerList");
  if (!container) return;
  container.innerHTML = "";
  var table = buildAdminTable(["Urutan", "Banner", "Tautan", "Status", "Aksi"]);
  if (!bkBanners.length) {
    appendEmptyTableRow(table.tbody, 5, "Belum ada banner kustom. Beranda memakai 5 banner statis bawaan sampai Anda menambahkan banner promosi.");
    container.appendChild(table.wrap);
    return;
  }
  bkBanners.forEach(function(item, index) {
    var tr = document.createElement("tr");
    var tdOrder = document.createElement("td");
    tdOrder.textContent = String(index + 1);

    var tdBanner = document.createElement("td");
    var src = bkSafeBannerImageSrc(item.imageUrl);
    if (src) {
      var img = document.createElement("img");
      img.className = "adm-banner-thumb";
      img.src = src;
      img.alt = item.title || "Banner";
      tdTdAppendImage(tdBanner, img);
    }
    tdBanner.appendChild(buildAdminCell("adm-cell-title", item.title || "(Tanpa judul)"));
    tdBanner.appendChild(buildAdminCell("adm-cell-sub", item.imageUrl || ""));

    var tdLink = document.createElement("td");
    tdLink.appendChild(buildAdminCell("adm-cell-sub", item.linkUrl || "-"));

    var tdStatus = document.createElement("td");
    tdStatus.appendChild(buildAdminStatusPill(
      item.enabled ? "Aktif" : "Nonaktif",
      item.enabled ? "#15803d" : "#b45309",
      item.enabled ? "#dcfce7" : "#fef3c7"
    ));

    var tdActions = document.createElement("td");
    var actions = document.createElement("div");
    actions.className = "adm-actions";
    actions.appendChild(createActionButton("Ubah", "#b45309", "#fffbeb", "#fde68a", function() { editBanner(item.id); }));
    var up = createActionButton("↑", "#334155", "#f1f5f9", "#cbd5e1", function() { moveBanner(item.id, -1); });
    var down = createActionButton("↓", "#334155", "#f1f5f9", "#cbd5e1", function() { moveBanner(item.id, 1); });
    if (index === 0) { up.disabled = true; up.style.opacity = "0.45"; up.style.cursor = "not-allowed"; }
    if (index === bkBanners.length - 1) { down.disabled = true; down.style.opacity = "0.45"; down.style.cursor = "not-allowed"; }
    actions.appendChild(up);
    actions.appendChild(down);
    actions.appendChild(createActionButton(item.enabled ? "Nonaktifkan" : "Aktifkan", "#334155", "#f1f5f9", "#cbd5e1", function() { toggleBanner(item.id); }));
    actions.appendChild(createActionButton("Hapus", "#b91c1c", "#fee2e2", "#fecaca", function() { deleteBanner(item.id); }));
    tdActions.appendChild(actions);

    tr.appendChild(tdOrder);
    tr.appendChild(tdBanner);
    tr.appendChild(tdLink);
    tr.appendChild(tdStatus);
    tr.appendChild(tdActions);
    table.tbody.appendChild(tr);
  });
  container.appendChild(table.wrap);
}

function tdTdAppendImage(td, img) {
  td.appendChild(img);
}

function loadAdminPromotionSettings() {
  var status = document.getElementById("bannerSettingsStatus");
  if (status) status.textContent = "Memuat Promosi & Banner...";
  bkReadConfigDoc("banners").then(function(raw) {
    bkBanners = bkNormalizeBanners(raw && raw.items);
    renderAdminBanners();
    resetBannerForm();
    if (status) status.textContent = "Data banner dimuat. " + (BK_LOCAL_PREVIEW ? "Mode pratinjau lokal: data disimpan di browser ini." : "Data disimpan di storeSettings/banners.");
  }).catch(function(err) {
    if (status) status.textContent = "Gagal memuat banner: " + (err && err.message ? err.message : err);
  });
}

function bkSaveBannersDoc() {
  return bkWriteConfigDoc("banners", { items: bkBanners }).then(function() {
    bkRenderPublicBanners();
  });
}

function bkValidateBannerLink(link) {
  var s = String(link || "").trim();
  if (!s) return "";
  if (s.indexOf("view:") === 0) {
    var target = s.slice(5);
    if (["home", "store", "ebook", "community", "news", "bacaan", "saya"].indexOf(target) === -1) {
      return "Target view tidak dikenal. Gunakan view:store, view:ebook, view:home, dll.";
    }
    return "";
  }
  if (s.charAt(0) === "/" || s.charAt(0) === "?") return "";
  if (safeExternalUrl(s)) return "";
  return "Tautan banner harus diawali https://, gunakan view:store / view:ebook, atau path /...";
}

function saveBannerFromForm() {
  if (!isMainAdmin(currentUser)) {
    alert("Hanya Main Admin yang dapat mengelola banner.");
    return;
  }
  var title = bkTrim((document.getElementById("bannerTitle") || {}).value, 120) || "Banner Promosi";
  var imageUrl = bkTrim((document.getElementById("bannerImageUrl") || {}).value, 800);
  var linkUrl = bkTrim((document.getElementById("bannerLinkUrl") || {}).value, 500);
  var enabled = !!(document.getElementById("bannerEnabled") || {}).checked;
  if (!bkSafeBannerImageSrc(imageUrl)) {
    alert("URL gambar banner tidak valid. Gunakan URL gambar https:// atau path aset lokal yang aman.");
    return;
  }
  var linkError = bkValidateBannerLink(linkUrl);
  if (linkError) {
    alert(linkError);
    return;
  }

  var next = bkBanners.slice();
  if (bkEditingBannerId) {
    var found = false;
    next = next.map(function(item) {
      if (item.id !== bkEditingBannerId) return item;
      found = true;
      return { id: item.id, title: title, imageUrl: imageUrl, linkUrl: linkUrl, enabled: enabled };
    });
    if (!found) next.push({ id: bkEditingBannerId, title: title, imageUrl: imageUrl, linkUrl: linkUrl, enabled: enabled });
  } else {
    next.push({
      id: "banner-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7),
      title: title,
      imageUrl: imageUrl,
      linkUrl: linkUrl,
      enabled: enabled
    });
  }

  var status = document.getElementById("bannerSettingsStatus");
  if (status) status.textContent = "Menyimpan banner...";
  var previous = bkBanners;
  bkBanners = next;
  bkSaveBannersDoc().then(function() {
    renderAdminBanners();
    resetBannerForm();
    if (status) status.textContent = "Banner berhasil disimpan.";
    alert("Banner berhasil disimpan.");
  }).catch(function(err) {
    bkBanners = previous;
    if (status) status.textContent = "Gagal menyimpan banner: " + (err && err.message ? err.message : err);
    alert("Gagal menyimpan banner: " + (err && err.message ? err.message : err));
  });
}

function editBanner(id) {
  var item = bkBanners.find(function(x) { return x.id === id; });
  if (!item) return;
  bkEditingBannerId = id;
  bkSetBannerForm(item);
  var box = document.getElementById("adminBannerFormBox");
  if (box && typeof box.scrollIntoView === "function") box.scrollIntoView({ behavior: "smooth", block: "start" });
}

function moveBanner(id, dir) {
  if (!isMainAdmin(currentUser)) return;
  var index = bkBanners.findIndex(function(x) { return x.id === id; });
  if (index === -1) return;
  var target = index + dir;
  if (target < 0 || target >= bkBanners.length) return;
  var previous = bkBanners.slice();
  var next = bkBanners.slice();
  var tmp = next[index];
  next[index] = next[target];
  next[target] = tmp;
  bkBanners = next;
  bkSaveBannersDoc().then(function() {
    renderAdminBanners();
  }).catch(function(err) {
    bkBanners = previous;
    renderAdminBanners();
    alert("Gagal mengubah urutan banner: " + (err && err.message ? err.message : err));
  });
}

function toggleBanner(id) {
  if (!isMainAdmin(currentUser)) return;
  var previous = bkBanners.slice();
  bkBanners = bkBanners.map(function(item) {
    if (item.id !== id) return item;
    return { id: item.id, title: item.title, imageUrl: item.imageUrl, linkUrl: item.linkUrl, enabled: !item.enabled };
  });
  bkSaveBannersDoc().then(function() {
    renderAdminBanners();
  }).catch(function(err) {
    bkBanners = previous;
    renderAdminBanners();
    alert("Gagal mengubah status banner: " + (err && err.message ? err.message : err));
  });
}

function deleteBanner(id) {
  if (!isMainAdmin(currentUser)) return;
  var item = bkBanners.find(function(x) { return x.id === id; });
  if (!item) return;
  askConfirm({
    title: "Hapus Banner",
    message: 'Hapus banner "' + (item.title || "Banner") + '"?',
    confirmLabel: "Hapus",
    danger: true
  }).then(function(ok) {
    if (!ok) return;
    var previous = bkBanners.slice();
    bkBanners = bkBanners.filter(function(x) { return x.id !== id; });
    bkSaveBannersDoc().then(function() {
      renderAdminBanners();
      if (bkEditingBannerId === id) resetBannerForm();
    }).catch(function(err) {
      bkBanners = previous;
      renderAdminBanners();
      alert("Gagal menghapus banner: " + (err && err.message ? err.message : err));
    });
  });
}

/* ===== Admin: Pengguna & Penulis ===== */

function bkSafeCollectionGet(name) {
  if (typeof db === "undefined" || !db) return Promise.resolve({ rows: [], error: "Database belum siap." });
  return db.collection(name).get().then(function(snapshot) {
    return {
      rows: snapshot.docs.map(function(doc) {
        var data = doc.data() || {};
        data.docId = doc.id;
        return data;
      }),
      error: ""
    };
  }).catch(function(err) {
    return { rows: [], error: firestoreErrorMessage ? firestoreErrorMessage(err) : (err && err.message ? err.message : String(err)) };
  });
}

function bkMergeUser(map, info) {
  info = info || {};
  var uid = bkTrim(info.uid, 160);
  var email = bkTrim(info.email, 320);
  var name = bkTrim(info.name, 200);
  var phone = bkTrim(info.phone, 80);
  var key = uid || (email ? "email:" + email.toLowerCase() : (name ? "name:" + name.toLowerCase() : ""));
  if (!key) return null;
  var entry = map[key];
  if (!entry) {
    entry = map[key] = {
      uid: uid,
      name: name || "(Tanpa nama)",
      email: email,
      phone: phone,
      roles: [],
      novels: 0,
      views: 0,
      subs: 0,
      ebookAccess: 0,
      orders: 0,
      posts: 0,
      lastActivity: 0
    };
  }
  if (uid && !entry.uid) entry.uid = uid;
  if (email && !entry.email) entry.email = email;
  if (phone && !entry.phone) entry.phone = phone;
  if (name && (!entry.name || entry.name === "(Tanpa nama)")) entry.name = name;
  if (info.role && entry.roles.indexOf(info.role) === -1) entry.roles.push(info.role);
  entry.novels += bkNumber(info.novels);
  entry.views += bkNumber(info.views);
  entry.subs += bkNumber(info.subs);
  entry.ebookAccess += bkNumber(info.ebookAccess);
  entry.orders += bkNumber(info.orders);
  entry.posts += bkNumber(info.posts);
  var t = bkNumber(info.lastActivity);
  if (t > entry.lastActivity) entry.lastActivity = t;
  return entry;
}

function bkLoadAdminUsersData(force) {
  if (!force && bkUsersPromise) return bkUsersPromise;
  if (!force && bkUsersCache) return Promise.resolve(bkUsersCache);
  bkUsersPromise = Promise.all([
    bkSafeCollectionGet("ebookAccess"),
    bkSafeCollectionGet("storeOrders"),
    bkSafeCollectionGet("communityPosts")
  ]).then(function(results) {
    var map = {};
    var bookList = (typeof books !== "undefined" && Array.isArray(books)) ? books : [];
    bookList.forEach(function(b) {
      bkMergeUser(map, {
        uid: b.authorUid,
        email: b.authorEmail,
        name: b.author,
        role: "Penulis",
        novels: 1,
        views: Number(b.views) || 0,
        subs: Number(b.subs) || 0,
        lastActivity: bkMaxTime(b.updatedAt, b.createdAt)
      });
    });
    if (typeof currentUser !== "undefined" && currentUser && typeof isMainAdmin === "function" && isMainAdmin(currentUser)) {
      bkMergeUser(map, {
        uid: currentUser.uid,
        email: currentUser.email || "",
        name: typeof userDisplayName === "function" ? userDisplayName(currentUser) : (currentUser.displayName || currentUser.email || "Admin"),
        role: "Admin"
      });
    }
    results[0].rows.forEach(function(a) {
      bkMergeUser(map, {
        uid: a.userUid,
        email: a.userEmail,
        name: a.userName,
        role: "Pembaca",
        ebookAccess: 1,
        lastActivity: bkMaxTime(a.updatedAt, a.grantedAt, a.requestedAt)
      });
    });
    results[1].rows.forEach(function(o) {
      bkMergeUser(map, {
        uid: o.buyerUid,
        email: o.buyerEmail || "",
        name: o.buyerName,
        phone: o.buyerPhone,
        role: "Pembeli",
        orders: 1,
        lastActivity: bkMaxTime(o.updatedAt, o.createdAt)
      });
    });
    results[2].rows.forEach(function(p) {
      bkMergeUser(map, {
        uid: p.authorUid,
        name: p.authorName,
        role: "Anggota Komunitas",
        posts: 1,
        lastActivity: bkMaxTime(p.updatedAt, p.createdAt)
      });
    });
    var rows = Object.keys(map).map(function(k) { return map[k]; });
    rows.sort(function(a, b) {
      if (b.lastActivity !== a.lastActivity) return b.lastActivity - a.lastActivity;
      return String(a.name || "").localeCompare(String(b.name || ""));
    });
    var errors = [];
    if (results[0].error) errors.push("ebookAccess: " + results[0].error);
    if (results[1].error) errors.push("storeOrders: " + results[1].error);
    if (results[2].error) errors.push("communityPosts: " + results[2].error);
    bkUsersCache = { rows: rows, errors: errors };
    bkUsersPromise = null;
    return bkUsersCache;
  }).catch(function(err) {
    bkUsersPromise = null;
    return { rows: [], errors: [firestoreErrorMessage ? firestoreErrorMessage(err) : String(err)] };
  });
  return bkUsersPromise;
}

function bkUserRoleText(user) {
  var order = ["Admin", "Penulis", "Pembaca", "Pembeli", "Anggota Komunitas"];
  var roles = (user.roles || []).slice().sort(function(a, b) {
    var ai = order.indexOf(a);
    var bi = order.indexOf(b);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });
  return roles.length ? roles.join(", ") : "Pengguna";
}

function bkUserInteractionText(user) {
  var parts = [];
  if (user.novels) parts.push(user.novels + " novel");
  if (user.ebookAccess) parts.push(user.ebookAccess + " akses ebook");
  if (user.orders) parts.push(user.orders + " pesanan");
  if (user.posts) parts.push(user.posts + " postingan");
  return parts.length ? parts.join(" · ") : "-";
}

function bkUpdateUsersSummary(result) {
  var box = document.getElementById("adminUsersSummary");
  if (!box) return;
  var rows = result.rows || [];
  var authors = rows.filter(function(u) { return u.roles.indexOf("Penulis") !== -1; }).length;
  var readers = rows.filter(function(u) { return u.roles.indexOf("Pembaca") !== -1 || u.roles.indexOf("Pembeli") !== -1; }).length;
  var admins = rows.filter(function(u) { return u.roles.indexOf("Admin") !== -1; }).length;
  var cards = [
    { label: "Total akun terdeteksi", value: String(rows.length), color: "#1d4ed8" },
    { label: "Penulis", value: String(authors), color: "#15803d" },
    { label: "Pembaca / Pembeli", value: String(readers), color: "#b45309" },
    { label: "Admin", value: String(admins), color: "#7c3aed" }
  ];
  box.innerHTML = "";
  cards.forEach(function(card) {
    var el = document.createElement("div");
    el.className = "adm-info-card";
    var label = document.createElement("div");
    label.className = "adm-info-label";
    label.textContent = card.label;
    var value = document.createElement("div");
    value.className = "adm-info-value";
    value.style.color = card.color;
    value.textContent = card.value;
    el.appendChild(label);
    el.appendChild(value);
    box.appendChild(el);
  });
}

function bkUpdateDashboardUsersStat(result) {
  var el = document.getElementById("adminTotalUsers");
  if (!el) return;
  var rows = result && result.rows ? result.rows : [];
  if (rows.length || !(result && result.errors && result.errors.length)) {
    el.textContent = String(rows.length);
  } else {
    el.textContent = "Tidak tersedia";
  }
  var stat = el.closest ? el.closest(".adm-stat") : null;
  var hint = stat ? stat.querySelector(".adm-stat-hint") : null;
  if (hint) hint.textContent = "Dari penulis, pembaca ebook, pesanan, dan komunitas";
}

function bkRefreshDashboardUsersStat() {
  if (typeof booksLoaded !== "undefined" && !booksLoaded) {
    setTimeout(bkRefreshDashboardUsersStat, 600);
    return;
  }
  bkLoadAdminUsersData(false).then(function(result) {
    bkUpdateDashboardUsersStat(result);
  });
}

function renderAdminUsers() {
  var container = document.getElementById("adminUsersList");
  var status = document.getElementById("adminUsersStatus");
  if (!container) return;
  if (typeof booksLoaded !== "undefined" && !booksLoaded) {
    container.textContent = "Memuat data penulis...";
  } else {
    container.textContent = "Memuat daftar pengguna dan penulis...";
  }
  if (status) status.textContent = "";

  bkLoadAdminUsersData(true).then(function(result) {
    var rows = result.rows || [];
    bkUpdateUsersSummary(result);
    bkUpdateDashboardUsersStat(result);
    if (status) {
      if (result.errors && result.errors.length) {
        status.textContent = "Sebagian sumber data belum dapat dibaca (mode baca-saja): " + result.errors.join(" | ");
      } else {
        status.textContent = "Data pengguna dan penulis dimuat dari koleksi yang diizinkan untuk Main Admin.";
      }
    }

    container.innerHTML = "";
    var table = buildAdminTable(["#", "Nama", "Email / Kontak", "UID", "Peran", "Novel", "Interaksi", "Terakhir Aktif"]);
    if (!rows.length) {
      appendEmptyTableRow(table.tbody, 8, "Belum ada pengguna atau penulis yang dapat ditampilkan.");
      container.appendChild(table.wrap);
      return;
    }
    rows.forEach(function(user, index) {
      var tr = document.createElement("tr");
      var tdNo = document.createElement("td");
      tdNo.textContent = String(index + 1);

      var tdName = document.createElement("td");
      tdName.appendChild(buildAdminCell("adm-cell-title", user.name || "(Tanpa nama)"));

      var tdContact = document.createElement("td");
      var contact = user.email || user.phone || "-";
      tdContact.appendChild(buildAdminCell("adm-cell-sub", contact));

      var tdUid = document.createElement("td");
      tdUid.textContent = user.uid ? shortenUid(user.uid) : "-";

      var tdRole = document.createElement("td");
      tdRole.appendChild(buildAdminStatusPill(
        bkUserRoleText(user),
        "#334155",
        "#f1f5f9"
      ));

      var tdNovels = document.createElement("td");
      tdNovels.textContent = String(user.novels || 0);

      var tdInteract = document.createElement("td");
      tdInteract.appendChild(buildAdminCell("adm-cell-sub", bkUserInteractionText(user)));

      var tdLast = document.createElement("td");
      tdLast.textContent = user.lastActivity ? bkFormatTime(user.lastActivity) : "-";

      tr.appendChild(tdNo);
      tr.appendChild(tdName);
      tr.appendChild(tdContact);
      tr.appendChild(tdUid);
      tr.appendChild(tdRole);
      tr.appendChild(tdNovels);
      tr.appendChild(tdInteract);
      tr.appendChild(tdLast);
      table.tbody.appendChild(tr);
    });
    container.appendChild(table.wrap);
  }).catch(function(err) {
    container.textContent = "Daftar pengguna gagal dimuat: " + (err && err.message ? err.message : err);
  });
}

/* ===== Route hooks (wrap existing admin-dashboard onViewShown) ===== */

function bkWrapAdminRouting() {
  if (typeof window.onViewShown === "function" && !window.onViewShown.__bkConsoleWrapped) {
    var original = window.onViewShown;
    var wrapped = function(v) {
      original(v);
      if (v === "admin") {
        bkRefreshDashboardUsersStat();
      } else if (v === "adminSettings") {
        loadAdminAppSettings();
      } else if (v === "adminMedia") {
        loadAdminMediaSettings();
      } else if (v === "adminPromotions") {
        loadAdminPromotionSettings();
      }
    };
    wrapped.__bkConsoleWrapped = true;
    window.onViewShown = wrapped;
  }
}

function bkPreviewAdminUser() {
  var uid = (typeof MAIN_ADMIN_UID !== "undefined" && MAIN_ADMIN_UID) ? MAIN_ADMIN_UID : "gB05pcFDETPHtgFM4mQ0ndkAhiy1";
  return { uid: uid, email: "preview@babkita.local", displayName: "Admin Pratinjau", photoURL: "" };
}

function bkBindPreviewAdminAuth() {
  if (!BK_PREVIEW_HOST) return;
  if (typeof auth === "undefined" || !auth || typeof auth.onAuthStateChanged !== "function") return;
  if (window.__bkPreviewAdminAuthBound) return;
  window.__bkPreviewAdminAuthBound = true;
  auth.onAuthStateChanged(function(user) {
    if (!window.__bkPreviewAdminActive) return;
    if (user && typeof isMainAdmin === "function" && isMainAdmin(user)) return;
    window.currentUser = bkPreviewAdminUser();
    var adminNavBtn = document.getElementById("adminNavBtn");
    if (adminNavBtn) adminNavBtn.style.display = "";
  });
}

function bkActivatePreviewAdmin() {
  if (!BK_PREVIEW_HOST) return;
  window.__bkPreviewAdminActive = true;
  window.currentUser = bkPreviewAdminUser();
  var adminNavBtn = document.getElementById("adminNavBtn");
  if (adminNavBtn) adminNavBtn.style.display = "";
  if (typeof showView === "function") {
    showView("admin");
  } else {
    window.location.hash = "#admin";
  }
}

function bkEnsurePreviewAdminButton() {
  if (!BK_PREVIEW_HOST) return;
  var btn = document.getElementById("bkPreviewAdminBtn");
  if (btn) return;
  if (!document.body) return;
  btn = document.createElement("button");
  btn.id = "bkPreviewAdminBtn";
  btn.type = "button";
  btn.className = "bk-preview-admin-btn";
  btn.textContent = "Mode Admin Pratinjau";
  btn.setAttribute("aria-label", "Buka dashboard Main Admin pada pratinjau lokal");
  btn.addEventListener("click", function() {
    bkActivatePreviewAdmin();
  });
  document.body.appendChild(btn);
}

function bkHandlePreviewAdminParam() {
  if (!BK_PREVIEW_HOST) return;
  try {
    var params = new URLSearchParams(window.location.search);
    var flag = String(params.get("admin") || params.get("previewAdmin") || "").toLowerCase();
    if (flag === "1" || flag === "true" || flag === "ya") {
      setTimeout(bkActivatePreviewAdmin, 0);
    }
  } catch (e) {}
}

function bkInitAdminConsole() {
  bkInjectConsoleStyles();
  bkCaptureStaticBanners();
  bkWrapGlobalNavigation();
  bkWrapAdminRouting();
  bkHandleInitialViewFromUrl();
  bkLoadPublicSiteConfig();
  bkEnsurePreviewAdminButton();
  bkBindPreviewAdminAuth();
  bkHandlePreviewAdminParam();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bkInitAdminConsole);
} else {
  bkInitAdminConsole();
}
