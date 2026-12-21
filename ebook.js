/* BabKita Ebook Management: Main Admin manager for digital books shown in E-Perpus.
 * Data stays in the existing `storeProducts` collection with type "digital",
 * so the same Firestore rules and public E-Perpus listener (store.js) are reused.
 */

var adminEbooks = [];
var adminEbooksLoaded = false;
var adminEbookError = null;
var adminEbookSearchTerm = "";
var adminEbookStatusFilter = "semua";
var editingEbookId = null;
var adminEbookAccess = [];
var adminEbookAccessLoaded = false;
var adminEbookAccessError = null;

function ebookFileUrl(item) {
  if (!item || item.type !== "digital") return "";
  return safeExternalUrl(item.fileUrl);
}

function ebookFormatText(item) {
  var format = item && item.format ? String(item.format).trim() : "";
  return format || "Buku digital";
}

function onAdminEbookSearch() {
  var input = document.getElementById("adminEbookSearch");
  adminEbookSearchTerm = input ? input.value.trim().toLowerCase() : "";
  renderAdminEbooks();
}

function onAdminEbookStatusFilterChange() {
  var select = document.getElementById("adminEbookStatusFilter");
  adminEbookStatusFilter = select ? select.value : "semua";
  renderAdminEbooks();
}

function loadAdminEbooks() {
  var container = document.getElementById("adminEbookList");
  var countEl = document.getElementById("adminEbookCount");
  if (!container) return;

  adminEbooksLoaded = false;
  adminEbookError = null;
  container.textContent = "Memuat daftar ebook...";
  if (countEl) countEl.textContent = "";

  if (typeof loadAdminEbookSettings === "function") loadAdminEbookSettings();
  if (typeof loadAdminEbookAccess === "function") loadAdminEbookAccess();

  db.collection("storeProducts").get().then(function(snapshot) {
    adminEbooks = snapshot.docs.map(function(doc) {
      var data = doc.data() || {};
      data.docId = doc.id;
      return data;
    }).filter(function(item) {
      return item.type === "digital";
    });
    adminEbooks.sort(storeSortDesc);
    adminEbooksLoaded = true;
    renderAdminEbooks();
  }).catch(function(err) {
    adminEbooksLoaded = false;
    adminEbookError = firestoreErrorMessage(err);
    container.textContent = "Daftar ebook gagal dimuat: " + adminEbookError +
      " Pastikan aturan Firestore untuk koleksi storeProducts sudah dipublikasikan.";
    if (countEl) countEl.textContent = "";
  });
}

function renderAdminEbooks() {
  var container = document.getElementById("adminEbookList");
  var countEl = document.getElementById("adminEbookCount");
  if (!container) return;
  if (!adminEbooksLoaded) return;

  var filter = adminEbookStatusFilter;
  var list = adminEbooks.filter(function(item) {
    if (filter !== "semua" && (item.status === "active" ? "active" : "draft") !== filter) return false;
    if (!adminEbookSearchTerm) return true;
    var haystack = [
      item.title || "",
      item.author || "",
      item.publisher || "",
      item.category || "",
      item.format || ""
    ].join(" ").toLowerCase();
    return haystack.indexOf(adminEbookSearchTerm) !== -1;
  });

  if (countEl) {
    countEl.textContent = "Menampilkan " + list.length + " dari " + adminEbooks.length + " ebook";
  }

  container.innerHTML = "";

  var table = buildAdminTable(["Ebook", "Harga", "File & Penyimpanan", "Status", "Aksi"]);

  if (!list.length) {
    appendEmptyTableRow(table.tbody, 5, adminEbooks.length
      ? "Tidak ada ebook yang cocok dengan pencarian atau filter."
      : "Belum ada ebook. Klik \"Tambah Ebook\" untuk memasang buku digital pertama di E-Perpus.");
    container.appendChild(table.wrap);
    return;
  }

  list.forEach(function(item) {
    var isActive = item.status === "active";
    var isFree = typeof ebookPriceIsFree === "function" ? ebookPriceIsFree(item) : Number(item.price) <= 0;
    var tr = document.createElement("tr");

    var tdBook = document.createElement("td");
    tdBook.appendChild(buildAdminCell("adm-cell-title", item.title || "(Tanpa judul)"));
    var metaParts = [];
    if (item.author) metaParts.push(item.author);
    if (item.publisher && item.publisher !== item.author) metaParts.push(item.publisher);
    if (item.category) metaParts.push(item.category);
    metaParts.push(ebookFormatText(item));
    var adminIsbnLabel = storeIsbnLabel(item);
    if (adminIsbnLabel) metaParts.push(adminIsbnLabel);
    tdBook.appendChild(buildAdminCell("adm-cell-sub", metaParts.join(" · ")));

    var tdPrice = document.createElement("td");
    if (isFree) {
      tdPrice.appendChild(buildAdminStatusPill("Gratis", "#15803d", "#dcfce7"));
    } else {
      tdPrice.appendChild(buildAdminCell("", rupiahValue(item.price)));
      tdPrice.appendChild(buildAdminCell("adm-cell-sub", "Berbayar"));
    }

    var tdFile = document.createElement("td");
    var fileOk = !!ebookFileUrl(item);
    var driveInfo = fileOk && typeof parseGoogleDriveFile === "function" ? parseGoogleDriveFile(item.fileUrl) : null;
    var storageLabel = item.r2Key ? "Cloudflare R2" : (driveInfo && driveInfo.id ? "Google Drive" : (fileOk ? "Tautan langsung" : "Belum ada"));
    var storagePill = item.r2Key
      ? buildAdminStatusPill(storageLabel, "#1d4ed8", "#dbeafe")
      : (fileOk ? buildAdminStatusPill(storageLabel, "#15803d", "#dcfce7") : buildAdminStatusPill("Belum ada", "#b45309", "#fef3c7"));
    tdFile.appendChild(storagePill);
    if (item.r2Key) {
      tdFile.appendChild(buildAdminCell("adm-cell-sub", "R2 siap: " + item.r2Key + (fileOk ? " · Drive tetap tersimpan" : "")));
    } else if (fileOk) {
      tdFile.appendChild(buildAdminCell("adm-cell-sub", "File Drive/link siap"));
    }
    var fileActions = document.createElement("div");
    fileActions.className = "adm-actions";
    fileActions.style.marginTop = "6px";
    if (fileOk) {
      fileActions.appendChild(createActionButton("Buka", "#1d4ed8", "#eff6ff", "#bfdbfe", function() {
        window.open(ebookFileUrl(item), "_blank", "noopener,noreferrer");
      }));
      fileActions.appendChild(createActionButton("Uji", "#475569", "#f1f5f9", "#cbd5e1", function() {
        if (typeof testEbookFile === "function") testEbookFile(item);
      }));
      var migrateBtn = createActionButton("Migrasi", "#7c3aed", "#f5f3ff", "#ddd6fe", function() {
        if (typeof migrateEbookToR2 === "function") migrateEbookToR2(item.docId);
      });
      var r2Ready = typeof ebookIsR2Active === "function" && ebookIsR2Active();
      if (!r2Ready || item.r2Key) {
        migrateBtn.disabled = true;
        migrateBtn.style.opacity = "0.55";
        migrateBtn.style.cursor = "not-allowed";
        migrateBtn.title = item.r2Key ? "File sudah ada di Cloudflare R2" : "Cloudflare R2 belum aktif";
      }
      fileActions.appendChild(migrateBtn);
    }
    if (fileActions.childNodes.length) tdFile.appendChild(fileActions);

    var tdStatus = document.createElement("td");
    tdStatus.appendChild(buildAdminStatusPill(
      storeStatusLabel(item.status),
      isActive ? "#15803d" : "#b45309",
      isActive ? "#dcfce7" : "#fef3c7"
    ));
    var r2ActiveForRow = typeof ebookIsR2Active === "function" && ebookIsR2Active();
    if (isActive && !isFree && (!r2ActiveForRow || !item.r2Key)) {
      tdStatus.appendChild(buildAdminCell("adm-cell-sub", "Disembunyikan dari publik: berbayar menunggu R2 aktif"));
    }

    var tdActions = document.createElement("td");
    var actions = document.createElement("div");
    actions.className = "adm-actions";
    actions.appendChild(createActionButton("Ubah", "#b45309", "#fffbeb", "#fde68a", function() {
      openEbookEditor(item.docId);
    }));
    actions.appendChild(createActionButton("Hapus", "#b91c1c", "#fee2e2", "#fecaca", function() {
      deleteEbook(item.docId);
    }));
    tdActions.appendChild(actions);

    tr.appendChild(tdBook);
    tr.appendChild(tdPrice);
    tr.appendChild(tdFile);
    tr.appendChild(tdStatus);
    tr.appendChild(tdActions);
    table.tbody.appendChild(tr);
  });

  container.appendChild(table.wrap);
}

function openEbookEditor(docId) {
  if (!isMainAdmin(currentUser)) {
    alert("Halaman ini khusus administrator.");
    return;
  }

  var item = docId ? adminEbooks.find(function(p) { return p.docId === docId; }) : null;
  editingEbookId = item ? item.docId : null;

  var modalTitle = document.getElementById("ebookModalTitle");
  if (modalTitle) modalTitle.textContent = item ? "Ubah Ebook" : "Tambah Ebook";

  var titleInput = document.getElementById("ebookTitle");
  var authorInput = document.getElementById("ebookAuthor");
  var publisherInput = document.getElementById("ebookPublisher");
  var categoryInput = document.getElementById("ebookCategory");
  var priceInput = document.getElementById("ebookPrice");
  var formatInput = document.getElementById("ebookFormat");
  var eisbnInput = document.getElementById("ebookEisbn");
  var fileUrlInput = document.getElementById("ebookFileUrl");
  var coverUrlInput = document.getElementById("ebookCoverUrl");
  var descInput = document.getElementById("ebookDescription");
  var statusInput = document.getElementById("ebookStatus");
  var submitBtn = document.getElementById("ebookSubmitBtn");

  if (titleInput) titleInput.value = item ? (item.title || "") : "";
  if (authorInput) authorInput.value = item ? (item.author || "") : "";
  if (publisherInput) publisherInput.value = item ? (item.publisher || "") : "";
  if (categoryInput) categoryInput.value = item ? (item.category || "") : "";
  if (priceInput) priceInput.value = item && item.price != null ? item.price : "";
  if (formatInput) formatInput.value = item ? (item.format || "") : "";
  if (eisbnInput) eisbnInput.value = item ? (item.eIsbn || "") : "";
  if (fileUrlInput) fileUrlInput.value = item ? (item.fileUrl || "") : "";
  if (coverUrlInput) coverUrlInput.value = item ? (item.coverUrl || "") : "";
  if (descInput) descInput.value = item ? (item.description || "") : "";
  if (statusInput) statusInput.value = item && item.status === "active" ? "active" : "draft";
  if (submitBtn) submitBtn.textContent = "Simpan";

  var r2FileInput = document.getElementById("ebookR2File");
  if (r2FileInput) r2FileInput.value = "";
  var r2UploadNote = document.getElementById("ebookR2UploadNote");
  if (r2UploadNote) {
    var r2Ready = typeof ebookIsR2Active === "function" && ebookIsR2Active();
    r2UploadNote.textContent = r2Ready
      ? "Cloudflare R2 aktif. Unggah PDF/EPUB (maks 25 MB) untuk menyimpan file di R2."
      : "Cloudflare R2 belum aktif. Aktifkan lewat Pengaturan E-Perpus setelah Worker R2 tersedia.";
    if (r2FileInput) r2FileInput.disabled = !r2Ready;
  }
  var fileStatus = document.getElementById("ebookFileStatus");
  if (fileStatus) {
    if (item && item.r2Key) {
      fileStatus.textContent = "Status file: tersimpan di Cloudflare R2 (" + item.r2Key + ")" +
        (item.fileUrl ? " · cadangan Drive: " + item.fileUrl : "");
    } else if (item && ebookFileUrl(item)) {
      var dinfo = typeof parseGoogleDriveFile === "function" ? parseGoogleDriveFile(item.fileUrl) : null;
      fileStatus.textContent = "Status file: " + (dinfo && dinfo.id ? "Google Drive (ID " + dinfo.id + ")" : "tautan langsung");
    } else {
      fileStatus.textContent = "Status file: belum ada file.";
    }
  }

  openModal("ebookFormModal");
}

function saveEbook(e) {
  if (e && typeof e.preventDefault === "function") e.preventDefault();
  if (!isMainAdmin(currentUser)) {
    alert("Hanya Main Admin yang dapat menyimpan ebook.");
    return;
  }

  var titleInput = document.getElementById("ebookTitle");
  var authorInput = document.getElementById("ebookAuthor");
  var publisherInput = document.getElementById("ebookPublisher");
  var categoryInput = document.getElementById("ebookCategory");
  var priceInput = document.getElementById("ebookPrice");
  var formatInput = document.getElementById("ebookFormat");
  var eisbnInput = document.getElementById("ebookEisbn");
  var fileUrlInput = document.getElementById("ebookFileUrl");
  var coverUrlInput = document.getElementById("ebookCoverUrl");
  var descInput = document.getElementById("ebookDescription");
  var statusInput = document.getElementById("ebookStatus");
  var submitBtn = document.getElementById("ebookSubmitBtn");

  var title = titleInput ? titleInput.value.trim() : "";
  var priceRaw = priceInput ? priceInput.value.trim() : "";
  var format = formatInput ? formatInput.value.trim() : "";
  var fileUrl = fileUrlInput ? fileUrlInput.value.trim() : "";
  var coverUrl = coverUrlInput ? coverUrlInput.value.trim() : "";

  if (!title) {
    alert("Judul ebook wajib diisi.");
    return;
  }
  if (priceRaw === "" || isNaN(Number(priceRaw)) || Number(priceRaw) < 0) {
    alert("Harga harus berupa angka 0 atau lebih.");
    return;
  }
  if (!format) {
    alert("Format buku digital wajib diisi (contoh: PDF atau EPUB).");
    return;
  }
  if (fileUrl) {
    var fileValidation = typeof validateEbookFileUrl === "function"
      ? validateEbookFileUrl(fileUrl, format)
      : (safeExternalUrl(fileUrl) ? { ok: true } : { ok: false, message: "URL file ebook harus diawali http:// atau https://" });
    if (!fileValidation.ok) {
      alert(fileValidation.message || "URL file ebook tidak valid.");
      return;
    }
  }

  var desiredStatus = (statusInput && statusInput.value === "active") ? "active" : "draft";
  if (Number(priceRaw) > 0 && desiredStatus === "active" && !(typeof ebookIsR2Active === "function" && ebookIsR2Active())) {
    alert("Ebook berbayar belum dapat diaktifkan. Simpan sebagai Draft terlebih dahulu; ebook berbayar hanya boleh publik setelah Cloudflare R2 aktif dan file tersimpan di R2.");
    return;
  }
  if (coverUrl && !safeExternalUrl(coverUrl)) {
    alert("URL cover harus diawali http:// atau https://");
    return;
  }

  var payload = {
    title: title,
    type: "digital",
    author: authorInput ? authorInput.value.trim() : "",
    publisher: publisherInput ? publisherInput.value.trim() : "",
    category: categoryInput ? categoryInput.value.trim() : "",
    price: Number(priceRaw),
    stock: null,
    format: format,
    isbn: "",
    eIsbn: eisbnInput ? eisbnInput.value.trim() : "",
    shipperType: "",
    shipperName: "",
    originCity: "",
    originProvince: "",
    originAddress: "",
    weightGram: null,
    buyUrl: "",
    fileUrl: fileUrl,
    coverUrl: coverUrl,
    description: descInput ? descInput.value.trim() : "",
    status: desiredStatus,
    updatedAt: Date.now(),
    updatedByUid: currentUser.uid
  };

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = "Menyimpan...";
  }

  var r2FileInput = document.getElementById("ebookR2File");
  var r2File = r2FileInput && r2FileInput.files ? r2FileInput.files[0] : null;
  if (r2File && !(typeof ebookIsR2Active === "function" && ebookIsR2Active())) {
    alert("Cloudflare R2 belum aktif. Hapus pilihan file R2 atau aktifkan R2 terlebih dahulu.");
    return;
  }

  var promise;
  if (editingEbookId) {
    promise = db.collection("storeProducts").doc(editingEbookId).update(payload)
      .then(function() { return editingEbookId; });
  } else {
    payload.createdAt = Date.now();
    payload.createdByUid = currentUser.uid;
    promise = db.collection("storeProducts").add(payload)
      .then(function(ref) { return ref.id; });
  }

  promise.then(function(savedId) {
    if (r2File && typeof uploadEbookFileToR2 === "function") {
      if (submitBtn) submitBtn.textContent = "Mengunggah ke R2...";
      return uploadEbookFileToR2(savedId, r2File).then(function(result) {
        return db.collection("storeProducts").doc(savedId).update({
          r2Key: result.key,
          r2Size: result.size,
          r2MimeType: result.mimeType,
          r2FileName: result.fileName,
          r2UploadedAt: Date.now(),
          updatedAt: Date.now(),
          updatedByUid: currentUser.uid
        });
      });
    }
  }).then(function() {
    editingEbookId = null;
    closeModal("ebookFormModal");
    loadAdminEbooks();
    alert("Ebook berhasil disimpan.");
  }).catch(function(err) {
    alert("Gagal menyimpan ebook: " + firestoreErrorMessage(err));
  }).then(function() {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = "Simpan";
    }
  });
}

function deleteEbook(docId) {
  if (!isMainAdmin(currentUser)) return;
  var item = adminEbooks.find(function(p) { return p.docId === docId; });
  if (!item) return;

  askConfirm({
    title: "Hapus Ebook",
    message: 'Hapus "' + (item.title || "(Tanpa judul)") + '" dari E-Perpus?\n\nEbook yang sedang aktif akan langsung hilang dari halaman E-Perpus.',
    confirmLabel: "Hapus",
    danger: true
  }).then(function(ok) {
    if (!ok) return;
    db.collection("storeProducts").doc(docId).delete().then(function() {
      loadAdminEbooks();
    }).catch(function(err) {
      alert("Gagal menghapus ebook: " + firestoreErrorMessage(err));
    });
  });
}

/* ===== Ebook access & purchase requests (Main Admin) ===== */

function ebookAccessStatusLabel(status) {
  if (status === "pending_verification") return "Menunggu verifikasi";
  if (status === "active") return "Aktif";
  if (status === "rejected") return "Ditolak";
  if (status === "revoked") return "Dicabut";
  return "Status tidak diketahui";
}

function ebookAccessStatusColors(status) {
  if (status === "active") return ["#15803d", "#dcfce7"];
  if (status === "pending_verification") return ["#b45309", "#fef3c7"];
  if (status === "rejected" || status === "revoked") return ["#b91c1c", "#fee2e2"];
  return ["#475569", "#f1f5f9"];
}

function ebookAccessTime(access) {
  var candidates = [access && access.updatedAt, access && access.grantedAt, access && access.requestedAt];
  for (var i = 0; i < candidates.length; i++) {
    var v = candidates[i];
    if (typeof v === "number" && isFinite(v)) return v;
    if (v && typeof v.toDate === "function") return v.toDate().getTime();
  }
  return 0;
}

function loadAdminEbookAccess() {
  var container = document.getElementById("adminEbookAccessList");
  if (!container) return;
  container.textContent = "Memuat akses & permintaan ebook...";
  adminEbookAccessLoaded = false;
  adminEbookAccessError = null;
  db.collection("ebookAccess").get().then(function(snapshot) {
    adminEbookAccess = snapshot.docs.map(function(doc) {
      var data = doc.data() || {};
      data.docId = doc.id;
      return data;
    }).sort(function(a, b) {
      return ebookAccessTime(b) - ebookAccessTime(a);
    });
    adminEbookAccessLoaded = true;
    renderAdminEbookAccess();
  }).catch(function(err) {
    adminEbookAccessLoaded = false;
    adminEbookAccessError = firestoreErrorMessage(err);
    container.textContent = "Akses ebook gagal dimuat: " + adminEbookAccessError +
      " Pastikan aturan Firestore mengizinkan Main Admin membaca koleksi ebookAccess.";
  });
}

function renderAdminEbookAccess() {
  var container = document.getElementById("adminEbookAccessList");
  var countEl = document.getElementById("adminEbookAccessCount");
  if (!container || !adminEbookAccessLoaded) return;

  if (countEl) {
    countEl.textContent = "Menampilkan " + adminEbookAccess.length + " catatan akses ebook";
  }

  container.innerHTML = "";
  var table = buildAdminTable(["Pengguna", "Ebook", "Jenis", "Status", "Waktu", "Aksi"]);

  if (!adminEbookAccess.length) {
    appendEmptyTableRow(table.tbody, 6,
      "Belum ada akses atau permintaan pembelian ebook. Permintaan tercatat saat pembaca menekan Beli via WhatsApp.");
    container.appendChild(table.wrap);
    return;
  }

  adminEbookAccess.forEach(function(access) {
    var tr = document.createElement("tr");

    var tdUser = document.createElement("td");
    tdUser.appendChild(buildAdminCell("adm-cell-title", access.userName || "(Tanpa nama)"));
    var userSub = [access.userEmail || "", access.userUid || ""].filter(Boolean).join(" · ");
    if (userSub) tdUser.appendChild(buildAdminCell("adm-cell-sub", userSub));

    var tdBook = document.createElement("td");
    tdBook.appendChild(buildAdminCell("adm-cell-title", access.ebookTitle || "(Tanpa judul)"));
    tdBook.appendChild(buildAdminCell("adm-cell-sub", "ID: " + (access.ebookId || "-")));

    var tdType = document.createElement("td");
    tdType.textContent = access.accessType === "purchase" ? "Pembelian" : "Gratis";

    var tdStatus = document.createElement("td");
    var colors = ebookAccessStatusColors(access.status);
    tdStatus.appendChild(buildAdminStatusPill(ebookAccessStatusLabel(access.status), colors[0], colors[1]));
    if (Number(access.price) > 0) {
      tdStatus.appendChild(buildAdminCell("adm-cell-sub", rupiahValue(access.price)));
    }

    var tdTime = document.createElement("td");
    tdTime.textContent = formatDateTime(ebookAccessTime(access));

    var tdActions = document.createElement("td");
    var actions = document.createElement("div");
    actions.className = "adm-actions";
    if (access.status === "pending_verification") {
      actions.appendChild(createActionButton("Setujui", "#15803d", "#dcfce7", "#86efac", function() {
        adminUpdateEbookAccess(access.docId, "active");
      }));
      actions.appendChild(createActionButton("Tolak", "#b91c1c", "#fee2e2", "#fecaca", function() {
        adminUpdateEbookAccess(access.docId, "rejected");
      }));
    } else if (access.status === "active" && access.accessType === "purchase") {
      actions.appendChild(createActionButton("Cabut", "#b91c1c", "#fee2e2", "#fecaca", function() {
        adminUpdateEbookAccess(access.docId, "revoked");
      }));
    } else {
      tdActions.textContent = "—";
    }
    tdActions.appendChild(actions);

    tr.appendChild(tdUser);
    tr.appendChild(tdBook);
    tr.appendChild(tdType);
    tr.appendChild(tdStatus);
    tr.appendChild(tdTime);
    tr.appendChild(tdActions);
    table.tbody.appendChild(tr);
  });

  container.appendChild(table.wrap);
}

function adminUpdateEbookAccess(docId, newStatus) {
  if (!isMainAdmin(currentUser)) {
    alert("Hanya Main Admin yang dapat mengelola akses ebook.");
    return;
  }
  if (!docId) return;
  var update = {
    status: newStatus,
    updatedAt: Date.now(),
    verifiedByUid: currentUser.uid,
    verifiedAt: Date.now()
  };
  if (newStatus === "active") update.grantedAt = Date.now();
  db.collection("ebookAccess").doc(docId).update(update).then(function() {
    loadAdminEbookAccess();
  }).catch(function(err) {
    alert("Gagal memperbarui akses ebook: " + firestoreErrorMessage(err));
  });
}
