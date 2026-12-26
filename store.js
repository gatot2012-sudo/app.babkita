/* BabKita Bookstore: public catalog and Main Admin product management. Collection: `storeProducts`. */

var publicStoreProducts = [];
var publicStoreLoaded = false;
var publicStoreError = null;
var storeFilter = "semua";
var currentPublicStoreProduct = null;

var adminStoreProducts = [];
var adminStoreLoaded = false;
var adminStoreError = null;
var editingStoreProductId = null;

function storeTypeLabel(type) {
  return type === "physical" ? "Buku Fisik" : "Buku Digital";
}

function storeStatusLabel(status) {
  return status === "active" ? "Aktif" : "Draft";
}

function storeShipperLabel(type) {
  if (type === "publisher") return "Penerbit";
  if (type === "author") return "Penulis";
  if (type === "babkita") return "BabKita";
  return "Belum diatur";
}

function storeShipperText(item) {
  if (!item || item.type !== "physical") return "";
  var typeLabel = storeShipperLabel(item.shipperType);
  var name = item.shipperName ? String(item.shipperName).trim() : "";
  if (item.shipperType === "babkita" && !name) name = "BabKita";
  if (item.shipperType && name && name !== typeLabel) return typeLabel + " · " + name;
  return name || typeLabel;
}

function storeOriginText(item) {
  if (!item) return "";
  var parts = [];
  if (item.originCity) parts.push(item.originCity);
  if (item.originProvince) parts.push(item.originProvince);
  return parts.join(", ");
}

function storeWeightLabel(gram) {
  if (gram === null || gram === undefined || gram === "") return "";
  var n = Number(gram);
  if (!isFinite(n) || n <= 0) return "";
  return n + " g";
}

function storeIsbnLabel(item) {
  if (!item) return "";
  if (item.type === "physical") {
    var isbn = item.isbn ? String(item.isbn).trim() : "";
    return isbn ? "ISBN: " + isbn : "";
  }
  var eisbn = item.eIsbn ? String(item.eIsbn).trim() : "";
  return eisbn ? "e-ISBN: " + eisbn : "";
}

function storeDateNumber(item) {
  var candidates = [item.createdAt, item.updatedAt];
  for (var i = 0; i < candidates.length; i++) {
    var v = candidates[i];
    if (typeof v === "number" && isFinite(v)) return v;
    if (v && typeof v.toDate === "function") return v.toDate().getTime();
  }
  return 0;
}

function storeSortDesc(a, b) {
  return storeDateNumber(b) - storeDateNumber(a);
}

/* ===== Public storefront ===== */

var autoOpenedStoreFromUrl = false;

function storeProductShareUrl(docId) {
  return babkitaShareBase() + "/?produk=" + encodeURIComponent(docId);
}

function renderStoreProductShare(item) {
  var bar = document.getElementById("storeShareBar");
  if (!bar) return;
  if (!item || !item.docId) {
    bar.innerHTML = "";
    bar.style.display = "none";
    return;
  }
  bar.style.display = "";
  var text = 'Beli "' + (item.title || "buku") + '" di Toko Buku BabKita';
  if (item.author) text += " karya " + item.author;
  renderShareBar(bar, {
    url: storeProductShareUrl(item.docId),
    text: text,
    title: item.title || "Toko Buku BabKita",
    label: "Bagikan:"
  });
}

function maybeOpenStoreProductFromUrl() {
  if (autoOpenedStoreFromUrl) return;
  var params;
  try {
    params = new URLSearchParams(window.location.search);
  } catch (e) {
    return;
  }
  var pid = params.get("produk");
  if (!pid) return;
  var item = publicStoreProducts.find(function(p) { return p.docId === pid; });
  if (!item) return;
  autoOpenedStoreFromUrl = true;
  showView(item.type === "physical" ? "store" : "ebook");
  openPublicStoreProduct(pid);
}

function startStoreListener() {
  if (typeof loadPublicStoreShippingSetting === "function") loadPublicStoreShippingSetting();
  if (typeof loadPublicEbookSettings === "function") loadPublicEbookSettings();
  db.collection("storeProducts").where("status", "==", "active").onSnapshot(function(snapshot) {
    publicStoreError = null;
    publicStoreLoaded = true;
    publicStoreProducts = snapshot.docs.map(function(doc) {
      var data = doc.data() || {};
      data.docId = doc.id;
      return data;
    });
    publicStoreProducts.sort(storeSortDesc);
    renderPublicStore();
    renderEperpus();
    if (typeof maybeOpenStoreProductFromUrl === "function") maybeOpenStoreProductFromUrl();
  }, function(err) {
    publicStoreError = firestoreErrorMessage(err);
    publicStoreLoaded = true;
    renderPublicStore();
    renderEperpus();
  });
}

var storeResizeTimer = null;
window.addEventListener("resize", function() {
  clearTimeout(storeResizeTimer);
  storeResizeTimer = setTimeout(function() {
    renderPublicStore();
  }, 120);
});

function storeShelfColumns() {
  return window.innerWidth > 980 ? 4 : 2;
}

function setStoreFilter(type) {
  storeFilter = type === "physical" ? "physical" : "semua";
  renderPublicStore();
}

function bukaStoreDigital() {
  showView("ebook");
  var grid = document.getElementById("eperpusGrid");
  if (grid && typeof grid.scrollIntoView === "function") {
    grid.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function buildStoreProductCard(item) {
  var card = document.createElement("div");
  card.className = "store-card";

  var coverWrap = document.createElement("div");
  coverWrap.className = "store-card-cover";
  var coverSrc = safeImageSrc(item.coverUrl);
  if (coverSrc) {
    var img = document.createElement("img");
    img.alt = "Cover " + (item.title || "produk");
    img.addEventListener("error", function() {
      if (img.parentNode === coverWrap) coverWrap.removeChild(img);
      if (!coverWrap.querySelector(".store-cover-fallback")) {
        var fb = document.createElement("div");
        fb.className = "store-cover-fallback";
        fb.textContent = item.title || "Buku";
        coverWrap.appendChild(fb);
      }
    });
    img.src = coverSrc;
    coverWrap.appendChild(img);
  } else {
    var fallback = document.createElement("div");
    fallback.className = "store-cover-fallback";
    fallback.textContent = item.title || "Buku";
    coverWrap.appendChild(fallback);
  }

  var badge = document.createElement("span");
  badge.className = "store-type-badge " + (item.type === "physical" ? "is-physical" : "is-digital");
  badge.textContent = storeTypeLabel(item.type);
  coverWrap.appendChild(badge);

  var body = document.createElement("div");
  body.className = "store-card-body";

  var title = document.createElement("h3");
  title.className = "store-card-title";
  title.textContent = item.title || "(Tanpa judul)";

  var metaParts = [];
  if (item.author) metaParts.push(item.author);
  if (item.publisher && item.publisher !== item.author) metaParts.push(item.publisher);
  if (item.category) metaParts.push(item.category);
  var meta = document.createElement("div");
  meta.className = "store-card-meta";
  meta.textContent = metaParts.join(" · ") || "BabKita";

  var cardDesc = null;
  if (item.type === "digital" && item.description) {
    cardDesc = document.createElement("div");
    cardDesc.className = "store-card-desc";
    cardDesc.textContent = item.description;
  }

  var info = document.createElement("div");
  info.className = "store-card-info";
  if (item.type === "physical") {
    var stock = Number(item.stock);
    info.textContent = isFinite(stock) && item.stock !== "" && item.stock != null
      ? ("Stok: " + stock)
      : "Stok: tersedia";
  } else {
    var infoParts = [item.format || "Buku digital"];
    if (typeof isEbookOwned === "function" && isEbookOwned(item.docId)) infoParts.push("Sudah di koleksi Anda");
    var cardFileUrl = safeExternalUrl(item.fileUrl);
    if (cardFileUrl || item.r2Key) infoParts.push("Tersedia dibaca");
    info.textContent = infoParts.join(" · ");
  }

  var price = document.createElement("div");
  price.className = "store-card-price";
  price.textContent = (item.type === "digital" && typeof ebookPriceIsFree === "function" && ebookPriceIsFree(item))
    ? "Gratis"
    : rupiahValue(item.price);

  var detailBtn = createActionButton("Lihat Detail", "#ffffff", "#d97706", "#d97706", function() {
    openPublicStoreProduct(item.docId);
  });
  detailBtn.style.width = "100%";
  detailBtn.style.padding = "9px 12px";

  body.appendChild(title);
  body.appendChild(meta);
  if (cardDesc) body.appendChild(cardDesc);
  body.appendChild(info);
  body.appendChild(price);
  body.appendChild(detailBtn);

  card.appendChild(coverWrap);
  card.appendChild(body);
  return card;
}

function renderPublicStore() {
  var grid = document.getElementById("storeGrid");
  var statusEl = document.getElementById("storePublicStatus");
  var filterBar = document.getElementById("storeFilterBar");
  if (!grid) return;

  if (filterBar) {
    Array.prototype.forEach.call(filterBar.querySelectorAll("button"), function(btn) {
      btn.classList.toggle("active", btn.dataset.storeFilter === storeFilter);
    });
  }

  grid.innerHTML = "";
  if (statusEl) statusEl.textContent = "";

  if (!publicStoreLoaded) {
    if (statusEl) statusEl.textContent = "Memuat produk toko buku...";
    return;
  }
  if (publicStoreError) {
    if (statusEl) {
      statusEl.textContent = "Toko Buku belum dapat dimuat: " + publicStoreError +
        " Pastikan aturan Firestore untuk koleksi storeProducts sudah dipublikasikan.";
    }
    return;
  }

  var list = publicStoreProducts.filter(function(item) {
    return item.type === "physical";
  });
  if (statusEl && list.length) {
    statusEl.textContent = "Menampilkan " + list.length + " buku fisik di Toko Buku.";
  }

  if (!list.length) {
    var empty = document.createElement("p");
    empty.className = "store-empty";
    empty.textContent = "Belum ada buku fisik yang dijual di Toko Buku.";
    grid.appendChild(empty);
    return;
  }

  var cols = storeShelfColumns();
  for (var i = 0; i < list.length; i += cols) {
    var row = document.createElement("div");
    row.className = "store-shelf-row";

    var books = document.createElement("div");
    books.className = "store-shelf-books";
    list.slice(i, i + cols).forEach(function(item) {
      books.appendChild(buildStoreProductCard(item));
    });

    var board = document.createElement("div");
    board.className = "store-shelf-board";

    row.appendChild(books);
    row.appendChild(board);
    grid.appendChild(row);
  }
}

function renderEperpus() {
  var grid = document.getElementById("eperpusGrid");
  var statusEl = document.getElementById("eperpusStatus");
  if (!grid) return;

  grid.innerHTML = "";
  if (statusEl) statusEl.textContent = "";

  if (!publicStoreLoaded) {
    if (statusEl) statusEl.textContent = "Memuat koleksi buku digital...";
    return;
  }
  if (publicStoreError) {
    if (statusEl) {
      statusEl.textContent = "E-Perpus belum dapat dimuat: " + publicStoreError +
        " Pastikan aturan Firestore untuk koleksi storeProducts sudah dipublikasikan.";
    }
    return;
  }

  var list = publicStoreProducts.filter(function(item) {
    if (typeof ebookIsPubliclyAvailable === "function") return ebookIsPubliclyAvailable(item);
    return item.type === "digital";
  });

  if (!list.length) {
    var empty = document.createElement("p");
    empty.className = "store-empty";
    empty.textContent = "Belum ada buku digital di E-Perpus.";
    grid.appendChild(empty);
    return;
  }

  if (statusEl) statusEl.textContent = "Menampilkan " + list.length + " buku digital.";
  list.forEach(function(item) {
    grid.appendChild(buildStoreProductCard(item));
  });
}

function openPublicStoreProduct(docId) {
  var item = publicStoreProducts.find(function(p) { return p.docId === docId; });
  if (!item) return;
  if (typeof ebookIsPubliclyAvailable === "function" && item.type === "digital" && !ebookIsPubliclyAvailable(item)) {
    alert("Ebook ini belum tersedia untuk publik (menunggu penyimpanan berlapis aktif).");
    return;
  }
  currentPublicStoreProduct = item;

  var titleEl = document.getElementById("storeProductTitle");
  var metaEl = document.getElementById("storeProductMeta");
  var priceEl = document.getElementById("storeProductPrice");
  var infoEl = document.getElementById("storeProductInfo");
  var descEl = document.getElementById("storeProductDesc");
  var coverEl = document.getElementById("storeProductCover");
  var buyBtn = document.getElementById("storeProductBuyBtn");

  if (titleEl) titleEl.textContent = item.title || "(Tanpa judul)";
  if (metaEl) {
    var parts = [storeTypeLabel(item.type)];
    if (item.author) parts.push(item.author);
    if (item.publisher && item.publisher !== item.author) parts.push(item.publisher);
    if (item.category) parts.push(item.category);
    metaEl.textContent = parts.join(" · ");
  }
  if (priceEl) priceEl.textContent = rupiahValue(item.price);
  if (infoEl) {
    var isbnLabel = storeIsbnLabel(item);
    if (item.type === "physical") {
      var infoParts = [];
      var stock = Number(item.stock);
      infoParts.push("Stok: " + ((isFinite(stock) && item.stock !== "" && item.stock != null) ? stock : "tersedia"));
      infoParts.push("Pengirim: " + storeShipperText(item));
      var origin = storeOriginText(item);
      if (origin) infoParts.push("Asal: " + origin);
      var weight = storeWeightLabel(item.weightGram);
      if (weight) infoParts.push("Berat: " + weight);
      if (isbnLabel) infoParts.push(isbnLabel);
      infoEl.textContent = infoParts.join(" · ");
    } else {
      var digitalParts = [item.format || "Buku digital", isbnLabel];
      var digitalFileUrl = safeExternalUrl(item.fileUrl);
      if (digitalFileUrl || item.r2Key) digitalParts.push("Tersedia dibaca");
      infoEl.textContent = digitalParts.filter(Boolean).join(" · ");
    }
  }
  if (descEl) descEl.textContent = item.description || "Belum ada deskripsi produk.";

  if (coverEl) {
    var src = safeImageSrc(item.coverUrl);
    if (src) {
      coverEl.onerror = function() {
        coverEl.onerror = null;
        coverEl.removeAttribute("src");
        coverEl.style.display = "none";
      };
      coverEl.src = src;
      coverEl.style.display = "block";
    } else {
      coverEl.onerror = null;
      coverEl.removeAttribute("src");
      coverEl.style.display = "none";
    }
  }

  var waBtn = document.getElementById("storeEbookWhatsAppBtn");
  if (buyBtn) {
    if (item.type === "physical") {
      var stock = Number(item.stock);
      var inStock = isFinite(stock) && item.stock !== "" && item.stock != null && stock > 0;
      buyBtn.textContent = inStock ? "Beli via Transfer Bank" : "Stok Habis";
      buyBtn.disabled = !inStock;
      buyBtn.style.opacity = inStock ? "" : "0.65";
      if (waBtn) waBtn.style.display = "none";
    } else if (typeof renderEbookDetailActions === "function") {
      renderEbookDetailActions(item);
    } else if (safeExternalUrl(item.fileUrl)) {
      buyBtn.textContent = "Baca Buku Digital";
      buyBtn.disabled = false;
      buyBtn.style.opacity = "";
    } else {
      buyBtn.textContent = "Pembayaran Belum Tersedia";
      buyBtn.disabled = true;
      buyBtn.style.opacity = "0.65";
    }
  }

  var buyNote = document.getElementById("storeBuyNote");
  if (buyNote && (item.type === "physical" || typeof renderEbookDetailActions !== "function")) {
    if (item.type === "physical") {
      buyNote.textContent = "Pembayaran melalui transfer bank BTN. Ongkos kirim flat per buku; bukti transfer diverifikasi Main Admin.";
    } else if (safeExternalUrl(item.fileUrl)) {
      buyNote.textContent = "File buku digital dikelola Main Admin. Klik \"Baca Buku Digital\" untuk membuka file di tab baru.";
    } else {
      buyNote.textContent = "Pembayaran buku digital belum dibuka pada tahap ini.";
    }
  }

  renderStoreProductShare(item);
  openModal("storeProductModal");
  if (typeof syncEbookDetailButtons === "function") syncEbookDetailButtons();
}

function buyCurrentStoreProduct() {
  if (!currentPublicStoreProduct) return;
  if (currentPublicStoreProduct.type === "digital") {
    if (typeof handleEbookPrimaryAction === "function") {
      handleEbookPrimaryAction(currentPublicStoreProduct.docId);
      return;
    }
    var ebookFileUrl = safeExternalUrl(currentPublicStoreProduct.fileUrl);
    if (ebookFileUrl) {
      window.open(ebookFileUrl, "_blank", "noopener,noreferrer");
      return;
    }
  }
  if (typeof openStoreCheckout === "function") {
    openStoreCheckout();
    return;
  }
  alert("Checkout belum tersedia.");
}

/* ===== Admin product management ===== */

function loadAdminStoreProducts() {
  var container = document.getElementById("adminStoreList");
  if (!container) return;
  container.textContent = "Memuat produk toko buku...";
  adminStoreLoaded = false;
  adminStoreError = null;

  db.collection("storeProducts").get().then(function(snapshot) {
    adminStoreProducts = snapshot.docs.map(function(doc) {
      var data = doc.data() || {};
      data.docId = doc.id;
      return data;
    });
    adminStoreProducts.sort(storeSortDesc);
    adminStoreLoaded = true;
    renderAdminStoreProducts();
  }).catch(function(err) {
    adminStoreLoaded = false;
    adminStoreError = firestoreErrorMessage(err);
    container.textContent = "Produk toko gagal dimuat: " + adminStoreError;
  });
}

function renderAdminStoreProducts() {
  var container = document.getElementById("adminStoreList");
  if (!container) return;
  container.innerHTML = "";
  if (!adminStoreLoaded) return;

  var table = buildAdminTable(["Produk", "Jenis", "Harga", "Stok", "Pengirim", "Status", "Aksi"]);

  if (!adminStoreProducts.length) {
    appendEmptyTableRow(table.tbody, 7, "Belum ada produk toko buku. Klik \"Tambah Produk\" untuk mulai menjual.");
    container.appendChild(table.wrap);
    return;
  }

  adminStoreProducts.forEach(function(item) {
    var isActive = item.status === "active";
    var tr = document.createElement("tr");

    var tdProduct = document.createElement("td");
    tdProduct.appendChild(buildAdminCell("adm-cell-title", item.title || "(Tanpa judul)"));
    var metaParts = [];
    if (item.author) metaParts.push(item.author);
    if (item.publisher && item.publisher !== item.author) metaParts.push(item.publisher);
    if (item.category) metaParts.push(item.category);
    var adminIsbnLabel = storeIsbnLabel(item);
    if (adminIsbnLabel) metaParts.push(adminIsbnLabel);
    if (metaParts.length) tdProduct.appendChild(buildAdminCell("adm-cell-sub", metaParts.join(" · ")));

    var tdType = document.createElement("td");
    tdType.textContent = storeTypeLabel(item.type);

    var tdPrice = document.createElement("td");
    tdPrice.textContent = rupiahValue(item.price);

    var tdStock = document.createElement("td");
    if (item.type === "physical") {
      var stock = Number(item.stock);
      tdStock.textContent = (isFinite(stock) && item.stock !== "" && item.stock != null)
        ? String(stock)
        : "Belum diatur";
    } else {
      tdStock.textContent = "—";
    }

    var tdShipper = document.createElement("td");
    if (item.type === "physical") {
      tdShipper.appendChild(buildAdminCell("", storeShipperText(item)));
      var shipMeta = [];
      var origin = storeOriginText(item);
      if (origin) shipMeta.push(origin);
      var weight = storeWeightLabel(item.weightGram);
      if (weight) shipMeta.push(weight);
      if (shipMeta.length) tdShipper.appendChild(buildAdminCell("adm-cell-sub", shipMeta.join(" · ")));
    } else {
      tdShipper.textContent = "—";
    }

    var tdStatus = document.createElement("td");
    tdStatus.appendChild(buildAdminStatusPill(
      storeStatusLabel(item.status),
      isActive ? "#15803d" : "#b45309",
      isActive ? "#dcfce7" : "#fef3c7"
    ));

    var tdActions = document.createElement("td");
    var actions = document.createElement("div");
    actions.className = "adm-actions";
    actions.appendChild(createActionButton("Ubah", "#b45309", "#fffbeb", "#fde68a", function() {
      openStoreProductEditor(item.docId);
    }));
    actions.appendChild(createActionButton("Hapus", "#b91c1c", "#fee2e2", "#fecaca", function() {
      deleteStoreProduct(item.docId);
    }));
    tdActions.appendChild(actions);

    tr.appendChild(tdProduct);
    tr.appendChild(tdType);
    tr.appendChild(tdPrice);
    tr.appendChild(tdStock);
    tr.appendChild(tdShipper);
    tr.appendChild(tdStatus);
    tr.appendChild(tdActions);
    table.tbody.appendChild(tr);
  });

  container.appendChild(table.wrap);
}

function onStoreShipperChange() {
  var shipperTypeInput = document.getElementById("storeShipperType");
  var shipperNameInput = document.getElementById("storeShipperName");
  if (!shipperTypeInput || !shipperNameInput) return;
  if (shipperTypeInput.value === "babkita") {
    shipperNameInput.placeholder = "BabKita (default jika dikosongkan)";
  } else if (shipperTypeInput.value === "author") {
    shipperNameInput.placeholder = "Nama penulis pengirim";
  } else {
    shipperNameInput.placeholder = "Nama penerbit pengirim";
  }
}

function onStoreTypeChange() {
  var typeInput = document.getElementById("storeType");
  var physicalWrap = document.getElementById("storePhysicalFields");
  var digitalWrap = document.getElementById("storeDigitalFields");
  var isPhysical = !typeInput || typeInput.value === "physical";
  if (physicalWrap) physicalWrap.style.display = isPhysical ? "" : "none";
  if (digitalWrap) digitalWrap.style.display = isPhysical ? "none" : "";
  if (isPhysical) onStoreShipperChange();
}

function openStoreProductEditor(docId) {
  if (!isMainAdmin(currentUser)) {
    alert("Halaman ini khusus administrator.");
    return;
  }

  var item = docId ? adminStoreProducts.find(function(p) { return p.docId === docId; }) : null;
  editingStoreProductId = item ? item.docId : null;

  var modalTitle = document.getElementById("storeModalTitle");
  if (modalTitle) modalTitle.textContent = item ? "Ubah Produk Toko Buku" : "Tambah Produk Toko Buku";

  var titleInput = document.getElementById("storeTitle");
  var typeInput = document.getElementById("storeType");
  var authorInput = document.getElementById("storeAuthor");
  var publisherInput = document.getElementById("storePublisher");
  var categoryInput = document.getElementById("storeCategory");
  var priceInput = document.getElementById("storePrice");
  var stockInput = document.getElementById("storeStock");
  var formatInput = document.getElementById("storeFormat");
  var isbnInput = document.getElementById("storeIsbn");
  var eisbnInput = document.getElementById("storeEisbn");
  var shipperTypeInput = document.getElementById("storeShipperType");
  var shipperNameInput = document.getElementById("storeShipperName");
  var originCityInput = document.getElementById("storeOriginCity");
  var originProvinceInput = document.getElementById("storeOriginProvince");
  var originAddressInput = document.getElementById("storeOriginAddress");
  var weightInput = document.getElementById("storeWeightGram");
  var buyUrlInput = document.getElementById("storeBuyUrl");
  var coverUrlInput = document.getElementById("storeCoverUrl");
  var descInput = document.getElementById("storeDescription");
  var statusInput = document.getElementById("storeStatus");

  if (titleInput) titleInput.value = item ? (item.title || "") : "";
  if (typeInput) typeInput.value = item && item.type === "physical" ? "physical" : "digital";
  if (authorInput) authorInput.value = item ? (item.author || "") : "";
  if (publisherInput) publisherInput.value = item ? (item.publisher || "") : "";
  if (categoryInput) categoryInput.value = item ? (item.category || "") : "";
  if (priceInput) priceInput.value = item && item.price != null ? item.price : "";
  if (stockInput) stockInput.value = item && item.stock != null ? item.stock : "";
  if (formatInput) formatInput.value = item ? (item.format || "") : "";
  if (isbnInput) isbnInput.value = item ? (item.isbn || "") : "";
  if (eisbnInput) eisbnInput.value = item ? (item.eIsbn || "") : "";
  if (shipperTypeInput) {
    shipperTypeInput.value = item && ["publisher", "author", "babkita"].indexOf(item.shipperType) !== -1
      ? item.shipperType
      : "babkita";
  }
  if (shipperNameInput) shipperNameInput.value = item ? (item.shipperName || "") : "";
  if (originCityInput) originCityInput.value = item ? (item.originCity || "") : "";
  if (originProvinceInput) originProvinceInput.value = item ? (item.originProvince || "") : "";
  if (originAddressInput) originAddressInput.value = item ? (item.originAddress || "") : "";
  if (weightInput) weightInput.value = item && item.weightGram != null ? item.weightGram : "";
  if (buyUrlInput) buyUrlInput.value = item ? (item.buyUrl || "") : "";
  if (coverUrlInput) coverUrlInput.value = item ? (item.coverUrl || "") : "";
  if (descInput) descInput.value = item ? (item.description || "") : "";
  if (statusInput) statusInput.value = item && item.status === "active" ? "active" : "draft";

  var submitBtn = document.getElementById("storeSubmitBtn");
  if (submitBtn) submitBtn.textContent = "Simpan";

  onStoreTypeChange();
  openModal("storeFormModal");
}

function saveStoreProduct(e) {
  e.preventDefault();
  if (!isMainAdmin(currentUser)) {
    alert("Hanya Main Admin yang dapat menyimpan produk toko buku.");
    return;
  }

  var titleInput = document.getElementById("storeTitle");
  var typeInput = document.getElementById("storeType");
  var authorInput = document.getElementById("storeAuthor");
  var publisherInput = document.getElementById("storePublisher");
  var categoryInput = document.getElementById("storeCategory");
  var priceInput = document.getElementById("storePrice");
  var stockInput = document.getElementById("storeStock");
  var formatInput = document.getElementById("storeFormat");
  var isbnInput = document.getElementById("storeIsbn");
  var eisbnInput = document.getElementById("storeEisbn");
  var shipperTypeInput = document.getElementById("storeShipperType");
  var shipperNameInput = document.getElementById("storeShipperName");
  var originCityInput = document.getElementById("storeOriginCity");
  var originProvinceInput = document.getElementById("storeOriginProvince");
  var originAddressInput = document.getElementById("storeOriginAddress");
  var weightInput = document.getElementById("storeWeightGram");
  var buyUrlInput = document.getElementById("storeBuyUrl");
  var coverUrlInput = document.getElementById("storeCoverUrl");
  var descInput = document.getElementById("storeDescription");
  var statusInput = document.getElementById("storeStatus");
  var submitBtn = document.getElementById("storeSubmitBtn");

  var title = titleInput ? titleInput.value.trim() : "";
  var type = typeInput && typeInput.value === "physical" ? "physical" : "digital";
  var buyUrl = buyUrlInput ? buyUrlInput.value.trim() : "";
  var coverUrl = coverUrlInput ? coverUrlInput.value.trim() : "";
  var priceRaw = priceInput ? priceInput.value.trim() : "";
  var publisher = publisherInput ? publisherInput.value.trim() : "";
  var isbn = type === "physical" && isbnInput ? isbnInput.value.trim() : "";
  var eisbn = type === "digital" && eisbnInput ? eisbnInput.value.trim() : "";

  if (!title) {
    alert("Judul produk wajib diisi.");
    return;
  }
  if (priceRaw === "" || isNaN(Number(priceRaw)) || Number(priceRaw) < 0) {
    alert("Harga harus berupa angka 0 atau lebih.");
    return;
  }
  if (buyUrl && !safeExternalUrl(buyUrl)) {
    alert("Link pembelian harus diawali http:// atau https://");
    return;
  }
  if (coverUrl && !safeExternalUrl(coverUrl)) {
    alert("URL cover harus diawali http:// atau https://");
    return;
  }

  var stockVal = null;
  var shipperType = "";
  var shipperName = "";
  var originCity = "";
  var originProvince = "";
  var originAddress = "";
  var weightVal = null;
  if (type === "physical") {
    var shipperTypeRaw = shipperTypeInput ? shipperTypeInput.value : "";
    if (["publisher", "author", "babkita"].indexOf(shipperTypeRaw) === -1) {
      alert("Pilih pihak pengirim: penerbit, penulis, atau BabKita.");
      return;
    }
    shipperType = shipperTypeRaw;
    shipperName = shipperNameInput ? shipperNameInput.value.trim() : "";
    if (shipperType !== "babkita" && !shipperName) {
      alert("Nama pengirim wajib diisi untuk penerbit atau penulis.");
      return;
    }
    if (shipperType === "babkita" && !shipperName) shipperName = "BabKita";

    originCity = originCityInput ? originCityInput.value.trim() : "";
    if (!originCity) {
      alert("Kota asal pengiriman wajib diisi.");
      return;
    }
    originProvince = originProvinceInput ? originProvinceInput.value.trim() : "";
    originAddress = originAddressInput ? originAddressInput.value.trim() : "";
    if (!originAddress) {
      alert("Alamat asal pengiriman wajib diisi.");
      return;
    }
    var weightRaw = weightInput ? weightInput.value.trim() : "";
    if (weightRaw === "" || isNaN(Number(weightRaw)) || Number(weightRaw) < 1 || Math.floor(Number(weightRaw)) !== Number(weightRaw)) {
      alert("Berat buku wajib berupa angka bulat minimal 1 gram.");
      return;
    }
    weightVal = Math.floor(Number(weightRaw));

    var stockRaw = stockInput ? stockInput.value.trim() : "";
    if (stockRaw === "" || isNaN(Number(stockRaw)) || Number(stockRaw) < 0) {
      alert("Stok buku fisik wajib diisi berupa angka 0 atau lebih.");
      return;
    }
    stockVal = Math.floor(Number(stockRaw));
  } else {
    var formatRaw = formatInput ? formatInput.value.trim() : "";
    if (!formatRaw) {
      alert("Format buku digital wajib diisi.");
      return;
    }
  }

  var payload = {
    title: title,
    type: type,
    author: authorInput ? authorInput.value.trim() : "",
    publisher: publisher,
    category: categoryInput ? categoryInput.value.trim() : "",
    price: Number(priceRaw),
    stock: stockVal,
    format: formatInput ? formatInput.value.trim() : "",
    isbn: isbn,
    eIsbn: eisbn,
    shipperType: shipperType,
    shipperName: shipperName,
    originCity: originCity,
    originProvince: originProvince,
    originAddress: originAddress,
    weightGram: weightVal,
    buyUrl: buyUrl,
    coverUrl: coverUrl,
    description: descInput ? descInput.value.trim() : "",
    status: (statusInput && statusInput.value === "active") ? "active" : "draft",
    updatedAt: Date.now(),
    updatedByUid: currentUser.uid
  };

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = "Menyimpan...";
  }

  var promise;
  if (editingStoreProductId) {
    promise = db.collection("storeProducts").doc(editingStoreProductId).update(payload);
  } else {
    payload.createdAt = Date.now();
    payload.createdByUid = currentUser.uid;
    promise = db.collection("storeProducts").add(payload);
  }

  promise.then(function() {
    editingStoreProductId = null;
    closeModal("storeFormModal");
    loadAdminStoreProducts();
    alert("Produk toko buku berhasil disimpan.");
  }).catch(function(err) {
    alert("Gagal menyimpan produk: " + firestoreErrorMessage(err));
  }).then(function() {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = "Simpan";
    }
  });
}

function deleteStoreProduct(docId) {
  if (!isMainAdmin(currentUser)) return;
  var item = adminStoreProducts.find(function(p) { return p.docId === docId; });
  if (!item) return;

  askConfirm({
    title: "Hapus Produk Toko Buku",
    message: 'Hapus "' + (item.title || "(Tanpa judul)") + '" dari Toko Buku?\n\nProduk yang sedang aktif akan langsung hilang dari halaman toko.',
    confirmLabel: "Hapus",
    danger: true
  }).then(function(ok) {
    if (!ok) return;
    db.collection("storeProducts").doc(docId).delete().then(function() {
      loadAdminStoreProducts();
    }).catch(function(err) {
      alert("Gagal menghapus produk: " + firestoreErrorMessage(err));
    });
  });
}
