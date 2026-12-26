/* BabKita shared helpers. Loaded before app.js and all feature scripts. */

var MAIN_ADMIN_UID = "gB05pcFDETPHtgFM4mQ0ndkAhiy1";

function isMainAdmin(user) {
  return !!(user && user.uid === MAIN_ADMIN_UID);
}

function canManageBook(book, user) {
  if (!user || !book) return false;
  if (isMainAdmin(user)) return true;
  if (book.authorUid && book.authorUid === user.uid) return true;
  var bookEmail = String(book.authorEmail || "").trim().toLowerCase();
  var userEmail = String(user.email || "").trim().toLowerCase();
  return !!(bookEmail && userEmail && bookEmail === userEmail);
}

var NEWS_CATEGORY_KEYS = ["berita", "pengumuman", "berita dan pengumuman", "berita & pengumuman"];

function isNewsCategoryName(name) {
  return NEWS_CATEGORY_KEYS.indexOf(String(name || "").trim().toLowerCase()) !== -1;
}

function safeExternalUrl(url) {
  var s = String(url || "").trim();
  return /^https?:\/\//i.test(s) ? s : "";
}

function userDisplayName(user) {
  if (!user) return "Pengguna";
  if (user.displayName) return user.displayName;
  if (user.email) return user.email.split("@")[0];
  return "Pengguna";
}

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function googleDriveImageSrc(url) {
  var s = String(url || "").trim();
  if (!/^https?:\/\//i.test(s)) return "";
  var u;
  try { u = new URL(s); } catch (e) { return ""; }
  var host = String(u.hostname || "").toLowerCase();
  if (host !== "drive.google.com") return "";
  if (u.pathname.indexOf("/folders/") !== -1) return "";
  var m = u.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  var id = m ? m[1] : "";
  if (!id) id = u.searchParams.get("id") || "";
  if (!id) return "";
  var out = "https://drive.google.com/thumbnail?id=" + encodeURIComponent(id) + "&sz=w1200";
  var resourceKey = u.searchParams.get("resourcekey");
  if (resourceKey) out += "&resourcekey=" + encodeURIComponent(resourceKey);
  return out;
}

function safeImageSrc(url) {
  var s = String(url || "").trim();
  if (/^https?:\/\//i.test(s)) {
    var drive = googleDriveImageSrc(s);
    return drive || s;
  }
  if (/^data:image\/(jpeg|png|webp|gif);base64,/i.test(s)) return s;
  return "";
}

function rupiahValue(value) {
  var n = Number(value) || 0;
  return "Rp" + n.toLocaleString("id-ID");
}

function babkitaShareBase() {
  var origin = window.location && window.location.origin;
  if (!origin || origin === "null" || origin.indexOf("http") !== 0) return "https://app.babkita.com";
  return origin;
}

function buildShareTargets(url, text) {
  var shareUrl = String(url || "");
  var shareText = String(text || "");
  var combined = shareText ? (shareText + " " + shareUrl) : shareUrl;
  return [
    { key: "whatsapp", label: "WhatsApp", url: "https://wa.me/?text=" + encodeURIComponent(combined) },
    { key: "facebook", label: "Facebook", url: "https://www.facebook.com/sharer/sharer.php?u=" + encodeURIComponent(shareUrl) },
    { key: "x", label: "X", url: "https://twitter.com/intent/tweet?text=" + encodeURIComponent(shareText) + "&url=" + encodeURIComponent(shareUrl) },
    { key: "telegram", label: "Telegram", url: "https://t.me/share/url?url=" + encodeURIComponent(shareUrl) + "&text=" + encodeURIComponent(shareText) }
  ];
}

function copyShareLink(url) {
  var text = String(url || "");
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(function() {
      alert("Link berhasil disalin:\n" + text);
    }).catch(function() {
      alert("Salin link secara manual:\n" + text);
    });
  } else {
    alert("Salin link secara manual:\n" + text);
  }
}

function renderShareBar(container, options) {
  if (!container) return;
  options = options || {};
  var url = String(options.url || "");
  var text = String(options.text || "");
  container.innerHTML = "";

  var label = document.createElement("span");
  label.className = "share-label";
  label.textContent = options.label || "Bagikan:";
  container.appendChild(label);

  buildShareTargets(url, text).forEach(function(target) {
    var link = document.createElement("a");
    link.className = "share-btn share-" + target.key;
    link.href = target.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = target.label;
    link.setAttribute("aria-label", "Bagikan ke " + target.label);
    container.appendChild(link);
  });

  var copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "share-btn share-copy";
  copyBtn.textContent = "Salin Link";
  copyBtn.addEventListener("click", function() { copyShareLink(url); });
  container.appendChild(copyBtn);

  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    var nativeBtn = document.createElement("button");
    nativeBtn.type = "button";
    nativeBtn.className = "share-btn share-native";
    nativeBtn.textContent = "Bagikan Lainnya";
    nativeBtn.addEventListener("click", function() {
      navigator.share({ title: options.title || "", text: text, url: url }).catch(function() {});
    });
    container.appendChild(nativeBtn);
  }
}

function formatDateTime(value) {
  if (value == null) return "-";
  var date = null;
  if (typeof value === "number") date = new Date(value);
  else if (typeof value === "object" && typeof value.toDate === "function") date = value.toDate();
  else if (typeof value === "string") date = new Date(value);
  if (!date || isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
}

function firestoreErrorMessage(err) {
  var code = err && err.code ? String(err.code) : "";
  if (code.indexOf("permission-denied") !== -1) {
    return "Akses ditolak oleh aturan keamanan Firestore.";
  }
  if (code.indexOf("unavailable") !== -1) {
    return "Server sedang tidak dapat dijangkau. Periksa koneksi internet.";
  }
  if (code.indexOf("not-found") !== -1) return "Data tidak ditemukan.";
  if (code.indexOf("unauthenticated") !== -1) return "Sesi Anda telah berakhir. Silakan masuk kembali.";
  return (err && err.message) ? err.message : "Terjadi kesalahan.";
}

var ALLOWED_EDITOR_TAGS = ["P", "BR", "B", "STRONG", "I", "EM", "U", "UL", "OL", "LI", "H2", "H3", "BLOCKQUOTE", "DIV"];
var DROPPED_EDITOR_TAGS = ["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "SVG", "MATH", "LINK", "META", "BASE", "FORM", "INPUT", "BUTTON", "TEXTAREA", "SELECT", "OPTION", "IMG", "VIDEO", "AUDIO", "SOURCE", "CANVAS", "NOSCRIPT", "TEMPLATE"];

/*
 * Rebuilds HTML from an explicit allowlist. Parsing happens in an inert
 * DOMParser document so embedded <img onerror=...> payloads are never loaded
 * or executed during sanitization. Unwrapped elements (for example <span>)
 * have their children walked recursively, so nested payloads are also removed.
 * All attributes are dropped except a safe text-align value.
 */
function sanitizeHtml(html) {
  var parsed = new DOMParser().parseFromString(String(html == null ? "" : html), "text/html");
  var out = document.createElement("div");

  function walk(source, target) {
    Array.prototype.forEach.call(source.childNodes, function(child) {
      if (child.nodeType === 3) {
        target.appendChild(document.createTextNode(child.nodeValue));
        return;
      }
      if (child.nodeType !== 1) return;
      var tag = child.tagName;
      if (DROPPED_EDITOR_TAGS.indexOf(tag) !== -1) return;
      if (ALLOWED_EDITOR_TAGS.indexOf(tag) === -1) {
        walk(child, target);
        return;
      }
      var cleanEl = document.createElement(tag.toLowerCase());
      var align = child.style ? child.style.textAlign : "";
      if (align && ["left", "center", "right", "justify"].indexOf(align) !== -1) {
        cleanEl.style.textAlign = align;
      }
      walk(child, cleanEl);
      target.appendChild(cleanEl);
    });
  }

  walk(parsed.body, out);
  return out.innerHTML;
}

function createActionButton(label, color, bg, border, handler) {
  var btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = label;
  btn.style.cssText =
    "padding:7px 12px;border-radius:8px;border:1px solid " + border +
    ";background:" + bg + ";color:" + color + ";font-size:12px;font-weight:700;cursor:pointer;";
  btn.addEventListener("click", handler);
  return btn;
}

/* Promise-based confirmation modal (#confirmModal in index.html). */
function askConfirm(options) {
  options = options || {};
  return new Promise(function(resolve) {
    var modal = document.getElementById("confirmModal");
    var titleEl = document.getElementById("confirmTitle");
    var msgEl = document.getElementById("confirmMessage");
    var okBtn = document.getElementById("confirmOkBtn");
    var cancelBtn = document.getElementById("confirmCancelBtn");

    if (!modal || !titleEl || !msgEl || !okBtn || !cancelBtn) {
      resolve(window.confirm(options.message || ""));
      return;
    }

    titleEl.textContent = options.title || "Konfirmasi";
    msgEl.textContent = options.message || "";
    okBtn.textContent = options.confirmLabel || "Lanjutkan";
    okBtn.style.background = options.danger ? "#dc2626" : "#f59e0b";
    okBtn.style.color = options.danger ? "#ffffff" : "#000000";

    function cleanup(result) {
      modal.classList.add("hidden");
      okBtn.onclick = null;
      cancelBtn.onclick = null;
      resolve(result);
    }

    okBtn.onclick = function() { cleanup(true); };
    cancelBtn.onclick = function() { cleanup(false); };
    modal.classList.remove("hidden");
  });
}

function shortenUid(uid) {
  var s = String(uid || "");
  if (s.length <= 14) return s || "-";
  return s.slice(0, 8) + "..." + s.slice(-4);
}
