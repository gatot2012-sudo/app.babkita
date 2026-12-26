/* BabKita E-Perpus public reader + storage abstraction.
 * - Free claim and paid WhatsApp purchase requests recorded in `ebookAccess` (new collection,
 *   because no ownership system existed). No payment transaction is faked.
 * - File storage: Google Drive (active) with Cloudflare R2 ready (inactive until configured).
 * - Collection: `ebookAccess`; config doc: `storeSettings/ebook`.
 */

var EBOOK_DEFAULT_WHATSAPP = "6281331304892";
var EBOOK_DEFAULT_STORAGE_PROVIDER = "drive";
var EBOOK_UPLOAD_MAX_BYTES = 25 * 1024 * 1024;

var ebookSettings = {
  whatsappNumber: EBOOK_DEFAULT_WHATSAPP,
  storageProvider: EBOOK_DEFAULT_STORAGE_PROVIDER,
  r2WorkerUrl: ""
};
var publicEbookSettingsLoaded = false;

var myEbookAccess = {};
var myEbookAccessUid = null;
var myEbookAccessLoaded = false;
var myEbookAccessError = null;

var currentEbookReaderItem = null;

/* ===== Settings ===== */

function normalizeWhatsAppNumber(raw) {
  var digits = String(raw || "").replace(/[^\d]/g, "");
  if (!digits) return EBOOK_DEFAULT_WHATSAPP;
  if (digits.charAt(0) === "0") digits = "62" + digits.slice(1);
  else if (digits.charAt(0) === "8") digits = "62" + digits;
  return digits;
}

function ebookWhatsAppNumber() {
  return normalizeWhatsAppNumber(ebookSettings.whatsappNumber);
}

function applyEbookSettingsData(data) {
  data = data || {};
  if (data.whatsappNumber) {
    ebookSettings.whatsappNumber = normalizeWhatsAppNumber(data.whatsappNumber);
  }
  if (data.storageProvider === "r2" || data.storageProvider === "drive") {
    ebookSettings.storageProvider = data.storageProvider;
  }
  ebookSettings.r2WorkerUrl = safeExternalUrl(data.r2WorkerUrl);
}

function ebookIsR2Configured() {
  return !!safeExternalUrl(ebookSettings.r2WorkerUrl);
}

function ebookIsR2Active() {
  return ebookSettings.storageProvider === "r2" && ebookIsR2Configured();
}

function loadPublicEbookSettings() {
  return db.collection("storeSettings").doc("ebook").get().then(function(snap) {
    if (snap && snap.exists) applyEbookSettingsData(snap.data() || {});
    publicEbookSettingsLoaded = true;
    if (typeof refreshEbookAccess === "function") refreshEbookAccess(false);
    if (typeof renderEperpus === "function") renderEperpus();
    return ebookSettings;
  }).catch(function() {
    publicEbookSettingsLoaded = true;
    return ebookSettings;
  });
}

function loadAdminEbookSettings() {
  var waInput = document.getElementById("ebookWhatsappInput");
  var providerInput = document.getElementById("ebookStorageProvider");
  var r2Input = document.getElementById("ebookR2WorkerUrl");
  var statusEl = document.getElementById("ebookSettingsStatus");
  if (statusEl) statusEl.textContent = "Memuat pengaturan E-Perpus...";
  db.collection("storeSettings").doc("ebook").get().then(function(snap) {
    if (snap && snap.exists) applyEbookSettingsData(snap.data() || {});
    if (waInput) waInput.value = ebookWhatsAppNumber();
    if (providerInput) providerInput.value = ebookSettings.storageProvider === "r2" ? "r2" : "drive";
    if (r2Input) r2Input.value = ebookSettings.r2WorkerUrl || "";
    if (statusEl) {
      statusEl.textContent = "Provider aktif: " + (ebookIsR2Active() ? "Cloudflare R2" : "Google Drive") +
        " · Nomor WhatsApp: " + ebookWhatsAppNumber();
    }
  }).catch(function(err) {
    if (waInput) waInput.value = ebookWhatsAppNumber();
    if (providerInput) providerInput.value = "drive";
    if (r2Input) r2Input.value = "";
    if (statusEl) statusEl.textContent = "Gagal memuat pengaturan (memakai default): " + firestoreErrorMessage(err);
  });
}

function saveEbookSettings() {
  if (!isMainAdmin(currentUser)) {
    alert("Hanya Main Admin yang dapat mengubah pengaturan E-Perpus.");
    return;
  }
  var waInput = document.getElementById("ebookWhatsappInput");
  var providerInput = document.getElementById("ebookStorageProvider");
  var r2Input = document.getElementById("ebookR2WorkerUrl");
  var statusEl = document.getElementById("ebookSettingsStatus");

  var waRaw = waInput ? waInput.value.trim() : "";
  if (!waRaw) {
    alert("Nomor WhatsApp wajib diisi.");
    return;
  }
  var wa = normalizeWhatsAppNumber(waRaw);
  if (!/^62\d{8,14}$/.test(wa)) {
    alert("Nomor WhatsApp tidak valid. Gunakan format 62xxxxxxxxxx (contoh 6281331304892).");
    return;
  }

  var provider = providerInput && providerInput.value === "r2" ? "r2" : "drive";
  var r2Url = r2Input ? r2Input.value.trim() : "";
  if (r2Url && !safeExternalUrl(r2Url)) {
    alert("URL Worker R2 harus diawali https://");
    return;
  }
  if (provider === "r2" && !r2Url) {
    alert("Cloudflare R2 belum dikonfigurasi. Isi URL Worker R2 terlebih dahulu atau pilih Google Drive.");
    return;
  }

  db.collection("storeSettings").doc("ebook").set({
    whatsappNumber: wa,
    storageProvider: provider,
    r2WorkerUrl: r2Url,
    updatedAt: Date.now(),
    updatedByUid: currentUser.uid
  }, { merge: true }).then(function() {
    ebookSettings.whatsappNumber = wa;
    ebookSettings.storageProvider = provider;
    ebookSettings.r2WorkerUrl = safeExternalUrl(r2Url);
    if (statusEl) {
      statusEl.textContent = "Tersimpan. Provider aktif: " +
        (ebookIsR2Active() ? "Cloudflare R2" : "Google Drive") +
        " · Nomor WhatsApp: " + wa;
    }
    alert("Pengaturan E-Perpus berhasil disimpan.");
    renderMyEbookShelf();
    if (typeof renderEperpus === "function") renderEperpus();
    if (typeof renderAdminEbooks === "function") renderAdminEbooks();
  }).catch(function(err) {
    alert("Gagal menyimpan pengaturan E-Perpus: " + firestoreErrorMessage(err));
  });
}

/* ===== File validation (Google Drive / direct / R2) ===== */

function parseGoogleDriveFile(url) {
  var safe = safeExternalUrl(url);
  if (!safe) return null;
  var u;
  try { u = new URL(safe); } catch (e) { return null; }
  var host = String(u.hostname || "").toLowerCase();
  if (host !== "drive.google.com" && host !== "docs.google.com") return null;
  if (u.pathname.indexOf("/folders/") !== -1) return { error: "folder" };
  if (host === "docs.google.com") return { error: "notfile" };
  var match = u.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  var id = match ? match[1] : "";
  if (!id && u.pathname.indexOf("/open") !== -1) id = u.searchParams.get("id") || "";
  if (!id && u.pathname.indexOf("/uc") !== -1) id = u.searchParams.get("id") || "";
  if (!id) id = u.searchParams.get("id") || "";
  if (!id) return { error: "no-id" };
  return { id: id };
}

function validateEbookFileUrl(url, format) {
  var raw = String(url || "").trim();
  var fmt = String(format || "").trim().toUpperCase();
  if (!raw) {
    return { ok: false, empty: true, message: "URL file ebook belum diisi." };
  }
  if (!safeExternalUrl(raw)) {
    return { ok: false, message: "URL file ebook harus diawali http:// atau https://." };
  }
  var drive = parseGoogleDriveFile(raw);
  if (drive) {
    if (drive.error === "folder") {
      return { ok: false, provider: "drive", message: "Tautan Google Drive berupa folder. Gunakan tautan file PDF/EPUB, bukan folder." };
    }
    if (drive.error === "notfile") {
      return { ok: false, provider: "drive", message: "Tautan Google Docs/Sheets/Slides bukan file PDF/EPUB yang dapat dibaca sebagai ebook." };
    }
    if (drive.error || !drive.id) {
      return { ok: false, provider: "drive", message: "Tautan Google Drive tidak dikenali. Gunakan tautan file seperti https://drive.google.com/file/d/ID_FILE/view" };
    }
    return {
      ok: true,
      provider: "drive",
      driveId: drive.id,
      openUrl: "https://drive.google.com/file/d/" + drive.id + "/view",
      embedUrl: "https://drive.google.com/file/d/" + drive.id + "/preview",
      directUrl: "https://drive.google.com/uc?export=download&id=" + drive.id,
      embeddable: fmt !== "EPUB",
      message: "Tautan Google Drive valid (ID file: " + drive.id + "). File akan dibuka dengan pratinjau Google Drive."
    };
  }
  var isPdf = fmt === "PDF" || /\.pdf(\?|#|$)/i.test(raw);
  var isEpub = fmt === "EPUB" || /\.epub(\?|#|$)/i.test(raw);
  return {
    ok: true,
    provider: "direct",
    openUrl: raw,
    embedUrl: raw,
    directUrl: raw,
    embeddable: isPdf && !isEpub,
    message: "URL file valid." + (fmt && fmt !== "PDF" && fmt !== "EPUB"
      ? " Format " + fmt + " tidak dapat dipratinjau langsung; file akan dibuka di tab baru."
      : "")
  };
}

function resolveEbookFile(item) {
  if (!item || item.type !== "digital") {
    return { ok: false, message: "Data ebook tidak valid." };
  }
  if (ebookIsR2Active() && item.r2Key) {
    var r2Format = String(item.format || "").toUpperCase();
    return {
      ok: true,
      provider: "r2",
      needsR2SignedUrl: true,
      embeddable: r2Format !== "EPUB",
      message: "File tersimpan di Cloudflare R2."
    };
  }
  var result = validateEbookFileUrl(item.fileUrl, item.format);
  if (!result.ok && result.empty) {
    return { ok: false, message: "File ebook belum tersedia. Silakan hubungi Admin BabKita." };
  }
  return result;
}

function testEbookFile(item) {
  if (!item) return { ok: false, message: "Ebook tidak ditemukan." };
  var result = validateEbookFileUrl(item.fileUrl, item.format);
  if (!result.ok) {
    alert("Uji file gagal: " + result.message);
    return result;
  }
  var label = result.provider === "drive" ? "Google Drive" : "tautan langsung";
  var msg = "Uji file berhasil (" + label + ").\n\n" + result.message;
  if (ebookIsR2Active() && item.r2Key) {
    msg += "\n\nCatatan: ebook ini juga memiliki salinan Cloudflare R2 (" + item.r2Key + ").";
  }
  alert(msg);
  return result;
}

function testEbookFileForm() {
  var urlInput = document.getElementById("ebookFileUrl");
  var formatInput = document.getElementById("ebookFormat");
  var raw = urlInput ? urlInput.value.trim() : "";
  var fmt = formatInput ? formatInput.value.trim() : "";
  if (!raw) {
    alert("Uji file: URL file buku masih kosong.");
    return { ok: false, empty: true };
  }
  var result = validateEbookFileUrl(raw, fmt);
  if (!result.ok) {
    alert("Uji file gagal: " + result.message);
    return result;
  }
  var label = result.provider === "drive" ? "Google Drive" : "tautan langsung";
  alert("Uji file berhasil (" + label + ").\n\n" + result.message);
  return result;
}

/* ===== Access / ownership (collection: ebookAccess) ===== */

function ebookAccessDocId(uid, ebookId) {
  return String(uid || "") + "__" + String(ebookId || "");
}

function ebookIsPubliclyAvailable(item) {
  if (!item || item.type !== "digital" || item.status !== "active") return false;
  if (!ebookPriceIsFree(item)) {
    // Ebook berbayar hanya boleh tampil publik setelah R2 aktif dan file punya object key R2.
    if (typeof ebookIsR2Active !== "function" || !ebookIsR2Active() || !item.r2Key) return false;
  }
  return true;
}

function findPublicEbook(ebookId) {
  if (typeof publicStoreProducts === "undefined" || !publicStoreProducts) return null;
  var item = publicStoreProducts.find(function(p) {
    return p.docId === ebookId && p.type === "digital";
  }) || null;
  if (!item) return null;
  if (item.status === "active" && !ebookIsPubliclyAvailable(item)) return null;
  return item;
}

function ebookPriceIsFree(item) {
  if (!item) return false;
  var n = Number(item.price);
  return !isFinite(n) || n <= 0;
}

function isEbookOwned(ebookId) {
  var access = myEbookAccess[ebookId];
  return !!(access && access.status === "active");
}

function refreshEbookAccess(force) {
  if (!currentUser) {
    myEbookAccess = {};
    myEbookAccessUid = null;
    myEbookAccessLoaded = true;
    myEbookAccessError = null;
    renderMyEbookShelf();
    syncEbookDetailButtons();
    return Promise.resolve();
  }
  if (!force && myEbookAccessLoaded && myEbookAccessUid === currentUser.uid) {
    renderMyEbookShelf();
    syncEbookDetailButtons();
    return Promise.resolve();
  }
  var uid = currentUser.uid;
  myEbookAccessUid = uid;
  myEbookAccessLoaded = false;
  myEbookAccessError = null;
  return db.collection("ebookAccess").where("userUid", "==", uid).get().then(function(snap) {
    if (!currentUser || currentUser.uid !== uid) return;
    var map = {};
    snap.forEach(function(doc) {
      var data = doc.data() || {};
      if (data.ebookId && data.status === "active") {
        map[data.ebookId] = data;
      } else if (data.ebookId) {
        data.docId = doc.id;
        map[data.ebookId] = data;
      }
    });
    myEbookAccess = map;
    myEbookAccessLoaded = true;
    myEbookAccessError = null;
    renderMyEbookShelf();
    syncEbookDetailButtons();
    if (typeof renderEperpus === "function") renderEperpus();
  }).catch(function(err) {
    if (!currentUser || currentUser.uid !== uid) return;
    myEbookAccessLoaded = true;
    myEbookAccessError = firestoreErrorMessage(err);
    renderMyEbookShelf();
  });
}

function claimFreeEbook(ebookId) {
  if (!currentUser) {
    alert("Silakan masuk dengan Google terlebih dahulu untuk mengambil ebook gratis.");
    openModal("authModal");
    return;
  }
  var item = findPublicEbook(ebookId);
  if (!item || item.status !== "active") {
    alert("Ebook tidak tersedia untuk diambil. Ebook mungkin berstatus draft atau sudah dihapus.");
    return;
  }
  if (!ebookPriceIsFree(item)) {
    alert("Ebook ini berbayar. Gunakan tombol Beli via WhatsApp.");
    return;
  }
  if (isEbookOwned(ebookId)) {
    openEbookReader(ebookId);
    return;
  }

  var docId = ebookAccessDocId(currentUser.uid, ebookId);
  var payload = {
    userUid: currentUser.uid,
    userEmail: currentUser.email || "",
    userName: userDisplayName(currentUser),
    ebookId: ebookId,
    ebookTitle: item.title || "",
    accessType: "free",
    status: "active",
    price: 0,
    grantedAt: Date.now(),
    requestedAt: Date.now(),
    updatedAt: Date.now()
  };

  return db.collection("ebookAccess").doc(docId).set(payload).then(function() {
    payload.docId = docId;
    myEbookAccess[ebookId] = payload;
    myEbookAccessLoaded = true;
    renderMyEbookShelf();
    syncEbookDetailButtons();
    if (typeof renderEperpus === "function") renderEperpus();
    alert("Ebook berhasil diambil gratis. Selamat membaca!");
    openEbookReader(ebookId);
  }).catch(function(err) {
    alert("Gagal mengambil ebook gratis. Pastikan aturan Firestore mengizinkan pengguna mencatat aksesnya di koleksi ebookAccess.\n\n" +
      firestoreErrorMessage(err));
  });
}

/* ===== WhatsApp purchase request ===== */

function ebookWhatsAppMessage(item) {
  var title = item && item.title ? item.title : "(Tanpa judul)";
  var author = item && item.author ? item.author : "-";
  var priceText = rupiahValue(item ? item.price : 0);
  var ebookId = item && item.docId ? item.docId : "-";
  return "Halo Admin BabKita.\n\n" +
    "Saya ingin membeli ebook berikut:\n\n" +
    "Judul: " + title + "\n" +
    "Penulis: " + author + "\n" +
    "Harga: " + priceText + "\n" +
    "ID Ebook: " + ebookId + "\n\n" +
    "Mohon informasi cara pembayaran dan proses mendapatkan akses membaca ebook.\n\n" +
    "Terima kasih.";
}

function buildEbookWhatsAppUrl(item) {
  return "https://wa.me/" + ebookWhatsAppNumber() + "?text=" + encodeURIComponent(ebookWhatsAppMessage(item));
}

function recordEbookPurchaseRequest(item) {
  if (!item || !currentUser) return Promise.resolve();
  if (isEbookOwned(item.docId)) return Promise.resolve();
  var docId = ebookAccessDocId(currentUser.uid, item.docId);
  var payload = {
    userUid: currentUser.uid,
    userEmail: currentUser.email || "",
    userName: userDisplayName(currentUser),
    ebookId: item.docId,
    ebookTitle: item.title || "",
    accessType: "purchase",
    status: "pending_verification",
    price: Number(item.price) || 0,
    requestedAt: Date.now(),
    updatedAt: Date.now()
  };
  return db.collection("ebookAccess").doc(docId).set(payload, { merge: true }).then(function() {
    var previous = myEbookAccess[item.docId] || {};
    myEbookAccess[item.docId] = Object.assign({}, previous, payload, { docId: docId });
    renderMyEbookShelf();
  }).catch(function(err) {
    console.error("Rekam permintaan ebook:", err);
  });
}

function openEbookWhatsApp(ebookId) {
  var item = findPublicEbook(ebookId);
  if (!item) return;
  if (!ebookPriceIsFree(item) && !isEbookOwned(ebookId)) {
    recordEbookPurchaseRequest(item);
  }
  window.open(buildEbookWhatsAppUrl(item), "_blank", "noopener,noreferrer");
}

/* ===== Reader ===== */

function openEbookReader(ebookId) {
  var item = findPublicEbook(ebookId);
  if (!item) {
    alert("Ebook tidak ditemukan di E-Perpus.");
    return;
  }
  if (item.status !== "active") {
    alert("Ebook ini berstatus draft dan tidak dapat dibaca publik.");
    return;
  }
  if (!currentUser) {
    alert("Silakan masuk dengan Google terlebih dahulu untuk membaca ebook.");
    openModal("authModal");
    return;
  }
  if (!isEbookOwned(ebookId)) {
    alert("Ambil atau beli ebook ini terlebih dahulu.");
    return;
  }
  var resolved = resolveEbookFile(item);
  if (!resolved.ok) {
    alert(resolved.message || "File ebook belum dapat dibaca.");
    return;
  }
  if (resolved.needsR2SignedUrl) {
    requestR2SignedUrl(item).then(function(signedUrl) {
      var r2Resolved = {
        ok: true,
        provider: "r2",
        openUrl: signedUrl,
        embedUrl: signedUrl,
        embeddable: resolved.embeddable,
        message: "File dibaca dari Cloudflare R2 dengan tautan sementara."
      };
      showEbookReaderModal(item, r2Resolved);
    }).catch(function(err) {
      var fallback = validateEbookFileUrl(item.fileUrl, item.format);
      if (fallback.ok) {
        fallback.message = "R2 sedang tidak dapat diakses, beralih ke Google Drive.";
        showEbookReaderModal(item, fallback);
        return;
      }
      alert("Gagal membuka file dari Cloudflare R2.\n\n" + (err && err.message ? err.message : err));
    });
    return;
  }
  showEbookReaderModal(item, resolved);
}

function showEbookReaderModal(item, resolved) {
  currentEbookReaderItem = item;
  var titleEl = document.getElementById("ebookReaderTitle");
  var metaEl = document.getElementById("ebookReaderMeta");
  var providerEl = document.getElementById("ebookReaderProvider");
  var openLink = document.getElementById("ebookReaderOpenLink");
  var frame = document.getElementById("ebookReaderFrame");
  var noteEl = document.getElementById("ebookReaderNote");

  if (titleEl) titleEl.textContent = "Baca: " + (item.title || "Ebook");
  if (metaEl) {
    var parts = [];
    if (item.author) parts.push(item.author);
    if (item.format) parts.push(item.format);
    metaEl.textContent = parts.join(" · ");
  }
  if (providerEl) {
    providerEl.textContent = resolved.provider === "drive" ? "Google Drive" :
      (resolved.provider === "r2" ? "Cloudflare R2" : "Tautan langsung");
  }
  var openUrl = resolved.openUrl || resolved.embedUrl || "";
  if (openLink) {
    openLink.href = openUrl || "#";
    openLink.style.display = openUrl ? "" : "none";
  }
  if (frame) {
    if (resolved.embeddable && resolved.embedUrl) {
      frame.src = resolved.embedUrl;
      frame.style.display = "block";
    } else {
      frame.src = "about:blank";
      frame.style.display = "none";
    }
  }
  if (noteEl) {
    if (resolved.embeddable && resolved.embedUrl) {
      noteEl.textContent = resolved.provider === "drive"
        ? "Pratinjau memakai Google Drive. Jika tampilan kosong, pastikan file dibagikan \"Siapa saja yang memiliki link\" atau klik Buka di Tab Baru."
        : "Jika file tidak tampil di dalam halaman, klik Buka di Tab Baru.";
    } else {
      noteEl.textContent = "Format ini tidak dapat dipratinjau langsung di dalam halaman. Klik Buka di Tab Baru untuk membaca/mengunduh file.";
    }
  }
  openModal("ebookReaderModal");
}

function resetEbookReaderFrame() {
  var frame = document.getElementById("ebookReaderFrame");
  if (frame) frame.src = "about:blank";
  currentEbookReaderItem = null;
}

function closeEbookReader() {
  resetEbookReaderFrame();
  closeModal("ebookReaderModal");
}

/* ===== Public shelf: koleksi ebook milik pengguna ===== */

function buildMyEbookCard(item) {
  var card = document.createElement("div");
  card.className = "store-card";

  var coverWrap = document.createElement("div");
  coverWrap.className = "store-card-cover";
  var coverSrc = safeImageSrc(item.coverUrl);
  if (coverSrc) {
    var img = document.createElement("img");
    img.alt = "Cover " + (item.title || "ebook");
    img.addEventListener("error", function() {
      if (img.parentNode === coverWrap) coverWrap.removeChild(img);
      if (!coverWrap.querySelector(".store-cover-fallback")) {
        var fb = document.createElement("div");
        fb.className = "store-cover-fallback";
        fb.textContent = item.title || "Ebook";
        coverWrap.appendChild(fb);
      }
    });
    img.src = coverSrc;
    coverWrap.appendChild(img);
  } else {
    var fallback = document.createElement("div");
    fallback.className = "store-cover-fallback";
    fallback.textContent = item.title || "Ebook";
    coverWrap.appendChild(fallback);
  }
  var badge = document.createElement("span");
  badge.className = "store-type-badge is-digital";
  badge.textContent = "Dimiliki";
  coverWrap.appendChild(badge);

  var body = document.createElement("div");
  body.className = "store-card-body";

  var title = document.createElement("h3");
  title.className = "store-card-title";
  title.textContent = item.title || "(Tanpa judul)";

  var meta = document.createElement("div");
  meta.className = "store-card-meta";
  var metaParts = [];
  if (item.author) metaParts.push(item.author);
  if (item.format) metaParts.push(item.format);
  meta.textContent = metaParts.join(" · ") || "BabKita";

  var readBtn = createActionButton("Baca Sekarang", "#b45309", "#fef3c7", "#f59e0b", function() {
    openEbookReader(item.docId);
  });
  readBtn.style.width = "100%";
  readBtn.style.padding = "9px 12px";

  body.appendChild(title);
  body.appendChild(meta);
  body.appendChild(readBtn);

  card.appendChild(coverWrap);
  card.appendChild(body);
  return card;
}

function renderMyEbookShelf() {
  var grid = document.getElementById("eperpusMyGrid");
  var statusEl = document.getElementById("eperpusMyStatus");
  if (!grid) return;
  grid.innerHTML = "";
  if (statusEl) statusEl.textContent = "";

  if (!currentUser) {
    if (statusEl) statusEl.textContent = "Masuk dengan akun BabKita untuk melihat koleksi ebook Anda dan membuka buku yang sudah diambil.";
    return;
  }
  if (!myEbookAccessLoaded) {
    if (statusEl) statusEl.textContent = "Memuat koleksi ebook Anda...";
    return;
  }
  if (myEbookAccessError) {
    if (statusEl) statusEl.textContent = "Koleksi ebook belum dapat dimuat: " + myEbookAccessError;
    return;
  }

  var items = [];
  Object.keys(myEbookAccess).forEach(function(ebookId) {
    var access = myEbookAccess[ebookId];
    if (!access || access.status !== "active") return;
    var item = findPublicEbook(ebookId);
    if (item && item.status === "active") items.push(item);
  });

  if (!items.length) {
    var empty = document.createElement("p");
    empty.className = "store-empty";
    empty.textContent = "Belum ada ebook di koleksi Anda. Ambil ebook gratis di bawah untuk mulai membaca.";
    grid.appendChild(empty);
    return;
  }

  if (statusEl) statusEl.textContent = "Koleksi ebook Anda: " + items.length + " buku.";
  items.forEach(function(item) {
    grid.appendChild(buildMyEbookCard(item));
  });
}

/* ===== Detail modal actions ===== */

function ebookPrimaryActionLabel(item) {
  if (isEbookOwned(item.docId)) return "BACA SEKARANG";
  if (ebookPriceIsFree(item)) return "AMBIL GRATIS / BACA SEKARANG";
  return "BELI VIA WHATSAPP";
}

function renderEbookDetailActions(item) {
  if (!item || item.type !== "digital") return;
  var buyBtn = document.getElementById("storeProductBuyBtn");
  var waBtn = document.getElementById("storeEbookWhatsAppBtn");
  var buyNote = document.getElementById("storeBuyNote");
  var owned = isEbookOwned(item.docId);
  var free = ebookPriceIsFree(item);

  if (buyBtn) {
    buyBtn.textContent = ebookPrimaryActionLabel(item);
    buyBtn.disabled = false;
    buyBtn.style.opacity = "";
  }
  if (waBtn) {
    waBtn.style.display = free || owned ? "inline-flex" : "none";
    waBtn.textContent = "Beli via WhatsApp";
    waBtn.title = "Hubungi Admin BabKita via WhatsApp";
  }
  if (buyNote) {
    if (owned) {
      buyNote.textContent = "Ebook ini sudah ada di koleksi Anda. Klik Baca Sekarang untuk membuka file.";
    } else if (free) {
      buyNote.textContent = "Ebook gratis. Klik Ambil Gratis / Baca Sekarang untuk menambahkan ke koleksi Anda. Tombol WhatsApp bersifat pilihan.";
    } else {
      buyNote.textContent = "Ebook berbayar. Tombol WhatsApp membuat permintaan pembelian; akses membaca diberikan setelah Admin memverifikasi pembayaran.";
    }
    var fileInfo = resolveEbookFile(item);
    if (!fileInfo.ok && !owned) {
      buyNote.textContent += " Catatan: file ebook belum tersedia.";
    }
  }
}

function syncEbookDetailButtons() {
  if (typeof currentPublicStoreProduct === "undefined" || !currentPublicStoreProduct) return;
  if (currentPublicStoreProduct.type !== "digital") return;
  var modal = document.getElementById("storeProductModal");
  if (!modal || modal.classList.contains("hidden")) return;
  if (typeof renderEbookDetailActions === "function") renderEbookDetailActions(currentPublicStoreProduct);
}

function handleEbookPrimaryAction(ebookId) {
  var item = findPublicEbook(ebookId);
  if (!item) return;
  if (isEbookOwned(ebookId)) {
    openEbookReader(ebookId);
    return;
  }
  if (ebookPriceIsFree(item)) {
    claimFreeEbook(ebookId);
    return;
  }
  openEbookWhatsApp(ebookId);
}

/* ===== Cloudflare R2 client (inactive until configured) ===== */

function readFileBase64(file) {
  return new Promise(function(resolve, reject) {
    var reader = new FileReader();
    reader.onload = function() {
      resolve(String(reader.result).split(",")[1]);
    };
    reader.onerror = function() {
      reject(new Error("Gagal membaca file."));
    };
    reader.readAsDataURL(file);
  });
}

function ebookWorkerBase() {
  return String(ebookSettings.r2WorkerUrl || "").replace(/\/+$/, "");
}

function requestR2SignedUrl(item) {
  return new Promise(function(resolve, reject) {
    if (!ebookIsR2Active()) { reject(new Error("Cloudflare R2 belum aktif.")); return; }
    if (!currentUser) { reject(new Error("Silakan masuk terlebih dahulu.")); return; }
    currentUser.getIdToken().then(function(idToken) {
      fetch(ebookWorkerBase() + "/access", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": "Bearer " + idToken
        },
        body: JSON.stringify({ ebookId: item.docId, key: item.r2Key })
      }).then(function(res) {
        return res.json().catch(function() { return {}; }).then(function(data) {
          if (!res.ok || !data || !data.success || !data.url) {
            throw new Error((data && data.message) ? data.message : "Akses file R2 ditolak.");
          }
          resolve(data.url);
        });
      }).catch(reject);
    }).catch(reject);
  });
}

function uploadEbookFileToR2(ebookId, file) {
  return new Promise(function(resolve, reject) {
    if (!ebookIsR2Active()) { reject(new Error("Cloudflare R2 belum aktif.")); return; }
    if (!currentUser || !isMainAdmin(currentUser)) { reject(new Error("Hanya Main Admin yang dapat mengunggah file.")); return; }
    if (!file) { reject(new Error("Pilih file PDF/EPUB terlebih dahulu.")); return; }
    var name = String(file.name || "");
    var lower = name.toLowerCase();
    if (!/\.(pdf|epub)$/.test(lower)) {
      reject(new Error("File harus berformat PDF atau EPUB."));
      return;
    }
    if (file.size > EBOOK_UPLOAD_MAX_BYTES) {
      reject(new Error("Ukuran file maksimal 25 MB."));
      return;
    }
    var mime = file.type || (lower.slice(-4) === ".pdf" ? "application/pdf" : "application/epub+zip");
    currentUser.getIdToken().then(function(idToken) {
      return readFileBase64(file).then(function(base64) {
        return fetch(ebookWorkerBase() + "/upload", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + idToken
          },
          body: JSON.stringify({
            ebookId: ebookId,
            fileName: name,
            mimeType: mime,
            base64: base64
          })
        });
      }).then(function(res) {
        return res.json().catch(function() { return {}; }).then(function(data) {
          if (!res.ok || !data || !data.success) {
            throw new Error((data && data.message) ? data.message : "Unggah ke R2 gagal.");
          }
          resolve(data);
        });
      });
    }).catch(reject);
  });
}

function migrateEbookToR2(docId) {
  if (!isMainAdmin(currentUser)) return;
  if (!ebookIsR2Active()) {
    alert("Cloudflare R2 belum aktif. Isi URL Worker R2 dan pilih provider R2 terlebih dahulu.");
    return;
  }
  var item = (typeof adminEbooks !== "undefined" ? adminEbooks : []).find(function(p) { return p.docId === docId; });
  if (!item) return;
  var validated = validateEbookFileUrl(item.fileUrl, item.format);
  if (!validated.ok) {
    alert("File sumber tidak valid: " + validated.message);
    return;
  }
  askConfirm({
    title: "Migrasi ke Cloudflare R2",
    message: 'Salin "' + (item.title || "(Tanpa judul)") + '" ke Cloudflare R2?\n\nFile di Google Drive tidak akan dihapus otomatis. Setelah berhasil, pilih provider R2 di Pengaturan E-Perpus.',
    confirmLabel: "Migrasi"
  }).then(function(ok) {
    if (!ok) return;
    currentUser.getIdToken().then(function(idToken) {
      return fetch(ebookWorkerBase() + "/migrate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": "Bearer " + idToken
        },
        body: JSON.stringify({ ebookId: docId, sourceUrl: item.fileUrl })
      }).then(function(res) {
        return res.json().catch(function() { return {}; }).then(function(data) {
          if (!res.ok || !data || !data.success) {
            throw new Error((data && data.message) ? data.message : "Migrasi ke R2 gagal.");
          }
          return data;
        });
      });
    }).then(function(data) {
      return db.collection("storeProducts").doc(docId).update({
        r2Key: data.key,
        r2Size: data.size,
        r2MimeType: data.mimeType,
        r2FileName: data.fileName || item.title || "ebook",
        r2UploadedAt: Date.now(),
        migratedFrom: "drive",
        updatedAt: Date.now(),
        updatedByUid: currentUser.uid
      });
    }).then(function() {
      alert("Migrasi ke Cloudflare R2 berhasil. File Drive tidak dihapus.");
      if (typeof loadAdminEbooks === "function") loadAdminEbooks();
    }).catch(function(err) {
      alert("Migrasi ke R2 gagal: " + (err && err.message ? err.message : err));
    });
  });
}
