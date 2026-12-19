/* BabKita Static Pages Management. Collection: `pages` with fixed document IDs. */

var PAGE_DEFS = [
  { id: "about", label: "Tentang Kami" },
  { id: "privacy-policy", label: "Kebijakan Privasi" },
  { id: "terms-conditions", label: "Syarat dan Ketentuan" },
  { id: "author-guidelines", label: "Panduan Penulis" },
  { id: "contact-us", label: "Hubungi Kami" }
];

var adminPagesData = {};
var adminPagesLoaded = false;
var editingPageId = null;

function findPageDef(id) {
  for (var i = 0; i < PAGE_DEFS.length; i++) {
    if (PAGE_DEFS[i].id === id) return PAGE_DEFS[i];
  }
  return null;
}

/* ===== Public side ===== */

function openPublicPage(id) {
  var def = findPageDef(id);
  if (!def) return;

  var titleEl = document.getElementById("pgTitle");
  var metaEl = document.getElementById("pgMeta");
  var contentEl = document.getElementById("pgContent");

  if (titleEl) titleEl.textContent = def.label;
  if (metaEl) metaEl.textContent = "";
  if (contentEl) contentEl.textContent = "Memuat halaman...";

  showView("page");

  db.collection("pages").doc(id).get().then(function(doc) {
    var data = doc.exists ? (doc.data() || {}) : null;
    if (!data || data.status !== "published") {
      if (titleEl) titleEl.textContent = def.label;
      if (contentEl) contentEl.textContent = "Halaman ini belum tersedia.";
      return;
    }
    if (titleEl) titleEl.textContent = data.title || def.label;
    if (metaEl) {
      metaEl.textContent = data.updatedAt ? ("Terakhir diperbarui: " + formatDateTime(data.updatedAt)) : "";
    }
    if (contentEl) contentEl.innerHTML = sanitizeHtml(data.content || "");
  }).catch(function(err) {
    if (contentEl) {
      contentEl.textContent = "Halaman belum dapat dimuat: " + firestoreErrorMessage(err);
    }
  });
}

/* ===== Admin side ===== */

function loadAdminPages() {
  var container = document.getElementById("adminPagesList");
  if (!container) return;
  container.textContent = "Memuat halaman statis...";
  adminPagesLoaded = false;

  Promise.all(PAGE_DEFS.map(function(def) {
    return db.collection("pages").doc(def.id).get().then(function(doc) {
      return { id: def.id, exists: doc.exists, data: doc.exists ? (doc.data() || {}) : null };
    });
  })).then(function(results) {
    adminPagesData = {};
    results.forEach(function(r) { adminPagesData[r.id] = r; });
    adminPagesLoaded = true;
    renderAdminPages();
  }).catch(function(err) {
    adminPagesLoaded = false;
    container.textContent = "Halaman statis gagal dimuat: " + firestoreErrorMessage(err);
  });
}

function renderAdminPages() {
  var container = document.getElementById("adminPagesList");
  if (!container) return;
  container.innerHTML = "";
  var table = buildAdminTable(["Halaman", "Status", "Diperbarui", "Aksi"]);

  PAGE_DEFS.forEach(function(def) {
    var entry = adminPagesData[def.id];
    var data = entry && entry.exists ? entry.data : null;
    var status = !data ? "Belum dibuat" : (data.status === "published" ? "Dipublikasikan" : "Draft");

    var tr = document.createElement("tr");

    var tdTitle = document.createElement("td");
    tdTitle.appendChild(buildAdminCell("adm-cell-title", (data && data.title) ? data.title : def.label));
    tdTitle.appendChild(buildAdminCell("adm-cell-sub", "ID dokumen: " + def.id));

    var tdStatus = document.createElement("td");
    var statusColors = !data
      ? ["#64748b", "#f1f5f9"]
      : data.status === "published"
        ? ["#15803d", "#dcfce7"]
        : ["#b45309", "#fef3c7"];
    tdStatus.appendChild(buildAdminStatusPill(status, statusColors[0], statusColors[1]));

    var tdDate = document.createElement("td");
    tdDate.textContent = data && data.updatedAt ? formatDateTime(data.updatedAt) : "-";

    var tdActions = document.createElement("td");
    var actions = document.createElement("div");
    actions.className = "adm-actions";
    actions.appendChild(createActionButton(data ? "Ubah" : "Buat", "#b45309", "#fffbeb", "#fde68a", function() {
      openPageEditor(def.id);
    }));
    tdActions.appendChild(actions);

    tr.appendChild(tdTitle);
    tr.appendChild(tdStatus);
    tr.appendChild(tdDate);
    tr.appendChild(tdActions);
    table.tbody.appendChild(tr);
  });

  container.appendChild(table.wrap);
}

function openPageEditor(id) {
  if (!isMainAdmin(currentUser)) {
    alert("Halaman ini khusus administrator.");
    return;
  }
  var def = findPageDef(id);
  if (!def) return;

  var entry = adminPagesData[id];
  var data = entry && entry.exists ? entry.data : null;
  editingPageId = id;

  var modalTitle = document.getElementById("pageModalTitle");
  if (modalTitle) modalTitle.textContent = "Ubah Halaman: " + def.label;

  var titleInput = document.getElementById("pageTitle");
  var contentInput = document.getElementById("pageContent");
  var statusInput = document.getElementById("pageStatus");

  if (titleInput) titleInput.value = data && data.title ? data.title : def.label;
  if (contentInput) contentInput.innerHTML = data ? sanitizeHtml(data.content || "") : "";
  if (statusInput) statusInput.value = data && data.status === "published" ? "published" : "draft";

  openModal("pageModal");
}

function savePage(e) {
  e.preventDefault();
  if (!isMainAdmin(currentUser)) {
    alert("Hanya Main Admin yang dapat menyimpan halaman statis.");
    return;
  }
  var id = editingPageId;
  var def = findPageDef(id);
  if (!id || !def) return;

  var titleInput = document.getElementById("pageTitle");
  var contentInput = document.getElementById("pageContent");
  var statusInput = document.getElementById("pageStatus");
  var submitBtn = document.getElementById("pageSubmitBtn");

  var title = titleInput ? titleInput.value.trim() : "";
  var rawText = contentInput ? contentInput.innerText.trim() : "";
  var contentHtml = contentInput ? sanitizeHtml(contentInput.innerHTML) : "";

  if (!title) {
    alert("Judul halaman wajib diisi.");
    return;
  }
  if (!rawText) {
    alert("Isi halaman wajib diisi.");
    return;
  }

  var payload = {
    title: title,
    content: contentHtml,
    status: (statusInput && statusInput.value === "published") ? "published" : "draft",
    updatedAt: Date.now(),
    updatedByUid: currentUser.uid,
    updatedByName: userDisplayName(currentUser)
  };

  var entry = adminPagesData[id];
  if (!entry || !entry.exists) payload.createdAt = Date.now();

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = "Menyimpan...";
  }

  db.collection("pages").doc(id).set(payload, { merge: true }).then(function() {
    editingPageId = null;
    closeModal("pageModal");
    loadAdminPages();
    alert("Halaman berhasil disimpan.");
  }).catch(function(err) {
    alert("Gagal menyimpan halaman: " + firestoreErrorMessage(err));
  }).then(function() {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = "Simpan";
    }
  });
}
