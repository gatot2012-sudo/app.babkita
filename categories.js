/* BabKita category management. Firestore `categories` collection is the single source of truth. */

var adminCategories = [];
var categoriesLoaded = false;
var categoriesError = null;
var editingCategoryId = null;

function startCategoriesListener() {
  db.collection("categories").onSnapshot(function(snapshot) {
    categoriesError = null;
    categoriesLoaded = true;
    adminCategories = snapshot.docs.map(function(doc) {
      var data = doc.data() || {};
      return { id: doc.id, name: String(data.name || "").trim() };
    }).filter(function(c) { return c.name.length > 0; });
    adminCategories.sort(function(a, b) { return a.name.localeCompare(b.name); });

    renderCategories();
    if (typeof drawBooks === "function" && booksLoaded) drawBooks();
    if (typeof onCategoriesUpdated === "function") onCategoriesUpdated();
  }, function(err) {
    categoriesError = firestoreErrorMessage(err);
    categoriesLoaded = true;
    renderCategories();
    if (typeof onCategoriesUpdated === "function") onCategoriesUpdated();
  });
}

function hasCategoryName(name, exceptId) {
  var key = String(name || "").trim().toLowerCase();
  return adminCategories.some(function(c) {
    return c.id !== exceptId && c.name.toLowerCase() === key;
  });
}

/* Category labels that already exist on books but are not in the categories collection. */
function legacyUsedCategoryNames() {
  var seen = {};
  var out = [];
  books.forEach(function(b) {
    var c = String(b.category || "").trim();
    if (!c) return;
    var key = c.toLowerCase();
    if (!seen[key]) {
      seen[key] = true;
      out.push(c);
    }
  });
  return out;
}

/*
 * Effective category names for public UI (pills, shelves, writing form).
 * Firestore categories first, then any category label still used by existing
 * novels so no existing novel disappears from its shelf.
 */
function getCategoryNames(includeNews) {
  var names = [];
  var seen = {};
  function pushName(n) {
    var name = String(n || "").trim();
    if (!name) return;
    if (!includeNews && isNewsCategoryName(name)) return;
    var key = name.toLowerCase();
    if (seen[key]) return;
    seen[key] = true;
    names.push(name);
  }
  adminCategories.forEach(function(c) { pushName(c.name); });
  legacyUsedCategoryNames().forEach(pushName);
  return names;
}

function countBooksInCategory(name) {
  var key = String(name || "").trim().toLowerCase();
  return books.filter(function(b) {
    return String(b.category || "").trim().toLowerCase() === key;
  }).length;
}

/* Fill a <select> with category names, keeping the current value selectable. */
function fillCategorySelect(selectEl, selectedValue, placeholderLabel) {
  if (!selectEl) return;
  selectEl.innerHTML = "";
  var names = getCategoryNames();
  var selected = String(selectedValue || "");
  if (placeholderLabel) {
    var ph = document.createElement("option");
    ph.value = "";
    ph.textContent = placeholderLabel;
    selectEl.appendChild(ph);
  }
  var hasSelected = false;
  names.forEach(function(name) {
    var opt = document.createElement("option");
    opt.value = name;
    opt.textContent = name;
    if (name === selected) hasSelected = true;
    selectEl.appendChild(opt);
  });
  if (selected && !hasSelected) {
    var legacy = document.createElement("option");
    legacy.value = selected;
    legacy.textContent = selected;
    selectEl.appendChild(legacy);
  }
  if (selected) selectEl.value = selected;
  else if (placeholderLabel) selectEl.value = "";
}

function renderCategories() {
  var el = document.getElementById("catList");
  if (!el) return;

  var names = getCategoryNames();
  var all = ["Semua"].concat(names);
  if (all.indexOf(selCat) === -1) selCat = "Semua";

  el.innerHTML = "";
  all.forEach(function(name) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cat-pill" + (selCat === name && (name !== "Semua" || !isHomeHidden()) ? " active" : "");
    btn.textContent = name;
    btn.addEventListener("click", function() { pickCat(name); });
    el.appendChild(btn);
  });

  var newsBtn = document.createElement("button");
  newsBtn.type = "button";
  var newsView = document.getElementById("newsView");
  var newsActive = newsView && !newsView.classList.contains("hidden");
  newsBtn.className = "cat-pill cat-pill-news" + (newsActive ? " active" : "");
  newsBtn.textContent = "Berita & Pengumuman";
  newsBtn.addEventListener("click", function() { openNewsList("semua"); });
  el.appendChild(newsBtn);
}

function isHomeHidden() {
  var home = document.getElementById("homeView");
  return !!(home && home.classList.contains("hidden"));
}

/* ===== Admin category management ===== */

function renderAdminCategories() {
  var container = document.getElementById("adminCategoryList");
  if (!container) return;
  container.innerHTML = "";

  if (!categoriesLoaded) {
    container.textContent = "Memuat kategori...";
    return;
  }
  if (categoriesError) {
    var errEl = document.createElement("p");
    errEl.style.cssText = "font-size:13px;color:#b91c1c;padding:12px 0;";
    errEl.textContent = "Kategori gagal dimuat: " + categoriesError;
    container.appendChild(errEl);
    return;
  }

  var table = buildAdminTable(["Kategori", "Dipakai Novel", "Aksi"]);

  if (!adminCategories.length) {
    appendEmptyTableRow(table.tbody, 3, "Belum ada kategori di koleksi categories.");
  } else {
    adminCategories.forEach(function(category, index) {
      var used = countBooksInCategory(category.name);
      var tr = document.createElement("tr");

      var tdName = document.createElement("td");
      tdName.appendChild(buildAdminCell("adm-cell-title", (index + 1) + ". " + category.name));

      var tdUsed = document.createElement("td");
      tdUsed.textContent = used + " novel";

      var tdActions = document.createElement("td");
      var actions = document.createElement("div");
      actions.className = "adm-actions";
      actions.appendChild(createActionButton("Lihat Novel", "#1d4ed8", "#eff6ff", "#bfdbfe", function() {
        openAdminNovelsByCategory(category.name);
      }));
      actions.appendChild(createActionButton("Ubah", "#b45309", "#fffbeb", "#fde68a", function() {
        openEditCategory(category.id);
      }));
      actions.appendChild(createActionButton("Hapus", "#b91c1c", "#fee2e2", "#fecaca", function() {
        deleteAdminCategory(category.id);
      }));
      tdActions.appendChild(actions);

      tr.appendChild(tdName);
      tr.appendChild(tdUsed);
      tr.appendChild(tdActions);
      table.tbody.appendChild(tr);
    });
  }

  container.appendChild(table.wrap);

  var missing = legacyUsedCategoryNames().filter(function(n) { return !hasCategoryName(n); });
  if (missing.length) {
    var noteWrap = document.createElement("div");
    noteWrap.className = "adm-note";
    noteWrap.style.marginTop = "14px";

    var noteTitle = document.createElement("div");
    noteTitle.style.cssText = "font-weight:700;font-size:12.5px;margin-bottom:6px;";
    noteTitle.textContent = "Kategori dipakai novel tetapi belum ada di koleksi categories";
    noteWrap.appendChild(noteTitle);

    missing.forEach(function(name) {
      var line = document.createElement("div");
      line.style.cssText =
        "display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;" +
        "font-size:12.5px;flex-wrap:wrap;";

      var label = document.createElement("span");
      label.textContent = name + " (" + countBooksInCategory(name) + " novel)";

      var addBtn = createActionButton("Tambahkan ke Categories", "#000000", "#f59e0b", "#d97706", function() {
        addMissingCategory(name);
      });

      line.appendChild(label);
      line.appendChild(addBtn);
      noteWrap.appendChild(line);
    });

    container.appendChild(noteWrap);
  }
}

function addAdminCategory() {
  var input = document.getElementById("newCategoryName");
  if (!input) return;

  var name = input.value.trim();
  if (!name) {
    alert("Masukkan nama kategori terlebih dahulu.");
    return;
  }
  if (name.length > 60) {
    alert("Nama kategori maksimal 60 karakter.");
    return;
  }
  if (name.toLowerCase() === "semua") {
    alert('"Semua" adalah filter bawaan dan tidak dapat dipakai sebagai nama kategori.');
    return;
  }
  if (!categoriesLoaded) {
    alert("Daftar kategori belum selesai dimuat. Coba lagi sebentar.");
    return;
  }
  if (hasCategoryName(name)) {
    alert("Kategori tersebut sudah ada.");
    return;
  }

  db.collection("categories").add({
    name: name,
    createdAt: firebase.firestore.FieldValue.serverTimestamp()
  }).then(function() {
    input.value = "";
    alert("Kategori berhasil ditambahkan.");
  }).catch(function(error) {
    alert("Gagal menambahkan kategori: " + firestoreErrorMessage(error));
  });
}

function addMissingCategory(name) {
  if (!categoriesLoaded) {
    alert("Daftar kategori belum selesai dimuat. Coba lagi sebentar.");
    return;
  }
  if (hasCategoryName(name)) {
    alert("Kategori tersebut sudah ada di koleksi categories.");
    return;
  }
  db.collection("categories").add({
    name: name,
    createdAt: firebase.firestore.FieldValue.serverTimestamp()
  }).then(function() {
    alert('Kategori "' + name + '" berhasil ditambahkan ke koleksi categories.');
  }).catch(function(error) {
    alert("Gagal menambahkan kategori: " + firestoreErrorMessage(error));
  });
}

function openEditCategory(id) {
  var category = adminCategories.find(function(c) { return c.id === id; });
  if (!category) return;

  editingCategoryId = id;
  var input = document.getElementById("editCategoryName");
  var note = document.getElementById("editCategoryUsageNote");
  if (input) input.value = category.name;

  var used = countBooksInCategory(category.name);
  if (note) {
    note.textContent = used > 0
      ? "Kategori ini dipakai oleh " + used + " novel. Mengganti nama hanya mengubah nama di koleksi categories; novel yang sudah ada tidak diubah otomatis (tidak ada pembaruan massal) dan tetap memakai label lamanya sampai Anda memutuskan migrasi."
      : "Mengganti nama kategori akan memperbarui daftar kategori, filter beranda, dan formulir tulis.";
  }

  openModal("editCategoryModal");
}

function saveEditCategory(e) {
  if (e && e.preventDefault) e.preventDefault();
  if (!editingCategoryId) return;

  var nameInput = document.getElementById("editCategoryName");
  if (!nameInput) return;

  var newName = nameInput.value.trim();
  if (!newName) {
    alert("Nama kategori tidak boleh kosong.");
    return;
  }
  if (newName.length > 60) {
    alert("Nama kategori maksimal 60 karakter.");
    return;
  }
  if (newName.toLowerCase() === "semua") {
    alert('"Semua" adalah filter bawaan dan tidak dapat dipakai sebagai nama kategori.');
    return;
  }
  if (hasCategoryName(newName, editingCategoryId)) {
    alert("Kategori tersebut sudah ada.");
    return;
  }

  var id = editingCategoryId;
  db.collection("categories").doc(id).update({
    name: newName,
    updatedAt: firebase.firestore.FieldValue.serverTimestamp()
  }).then(function() {
    editingCategoryId = null;
    closeModal("editCategoryModal");
    alert("Nama kategori berhasil diperbarui.");
  }).catch(function(error) {
    alert("Gagal memperbarui kategori: " + firestoreErrorMessage(error));
  });
}

function deleteAdminCategory(id) {
  var category = adminCategories.find(function(c) { return c.id === id; });
  if (!category) return;

  if (!booksLoaded) {
    alert("Daftar novel belum selesai dimuat. Coba lagi sebentar agar keamanan penghapusan dapat diverifikasi.");
    return;
  }

  var used = countBooksInCategory(category.name);
  if (used > 0) {
    alert('Kategori "' + category.name + '" tidak dapat dihapus karena masih digunakan oleh ' +
      used + " novel. Pindahkan novel tersebut ke kategori lain terlebih dahulu.");
    return;
  }

  // Extra server-side check for exact-name usage before deleting.
  db.collection("books").where("category", "==", category.name).limit(1).get()
    .then(function(snapshot) {
      if (!snapshot.empty) {
        alert('Kategori "' + category.name + '" masih digunakan oleh novel sehingga tidak dapat dihapus.');
        return;
      }
      return askConfirm({
        title: "Hapus Kategori",
        message: 'Hapus kategori "' + category.name + '"?\n\nKategori tidak sedang dipakai oleh novel mana pun.',
        confirmLabel: "Hapus",
        danger: true
      }).then(function(ok) {
        if (!ok) return;
        return db.collection("categories").doc(id).delete().then(function() {
          alert("Kategori berhasil dihapus.");
        });
      });
    })
    .catch(function(error) {
      alert("Gagal menghapus kategori: " + firestoreErrorMessage(error));
    });
}
