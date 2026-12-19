/* BabKita Toko Buku orders: bank-transfer checkout, proof upload, buyer orders, admin verification. Collections: `storeOrders`, `storeSettings/shipping`. */

var STORE_BANK = {
  name: "Bank BTN",
  account: "0006201500368015",
  holder: "Gatot Susanto"
};
var STORE_DEFAULT_FLAT_SHIPPING = 15000;
var STORE_ORDER_API_BASE = "https://babkita-store.kanalsatu2009.workers.dev";
var STORE_ORDER_STATUS_LABELS = {
  menunggu_pembayaran: "Menunggu pembayaran",
  menunggu_verifikasi: "Menunggu verifikasi admin",
  dibayar: "Dibayar",
  dikirim: "Dikirim",
  ditolak: "Ditolak"
};

var storeShippingSetting = { flatShippingPerBook: STORE_DEFAULT_FLAT_SHIPPING };
var currentStoreCheckoutOrder = null;
var myStoreOrders = [];
var adminStoreOrders = [];
var adminStoreOrdersLoaded = false;

function storeOrderStatusLabel(status) {
  return STORE_ORDER_STATUS_LABELS[status] || "Status tidak diketahui";
}

function storeOrderStatusColors(status) {
  if (status === "dibayar" || status === "dikirim") return ["#15803d", "#dcfce7"];
  if (status === "menunggu_verifikasi") return ["#b45309", "#fef3c7"];
  if (status === "menunggu_pembayaran") return ["#1d4ed8", "#dbeafe"];
  if (status === "ditolak") return ["#b91c1c", "#fee2e2"];
  return ["#475569", "#f1f5f9"];
}

function storeOrderTime(value) {
  if (typeof value === "number" && isFinite(value)) return value;
  if (value && typeof value.toDate === "function") return value.toDate().getTime();
  if (typeof value === "string") {
    var t = new Date(value).getTime();
    return isNaN(t) ? 0 : t;
  }
  return 0;
}

function storeOrderSortDesc(a, b) {
  return storeOrderTime(b.createdAt) - storeOrderTime(a.createdAt);
}

function getStoreFlatShipping() {
  var n = Number(storeShippingSetting.flatShippingPerBook);
  if (!isFinite(n) || n < 0) return STORE_DEFAULT_FLAT_SHIPPING;
  return Math.floor(n);
}

/* ===== Shipping setting ===== */

function loadPublicStoreShippingSetting() {
  return db.collection("storeSettings").doc("shipping").get().then(function(snap) {
    if (snap && snap.exists) {
      var data = snap.data() || {};
      var n = Number(data.flatShippingPerBook);
      if (isFinite(n) && n >= 0) storeShippingSetting.flatShippingPerBook = Math.floor(n);
    }
    return getStoreFlatShipping();
  }).catch(function() {
    return getStoreFlatShipping();
  });
}

function loadAdminStoreShippingSetting() {
  var input = document.getElementById("storeShippingFlatInput");
  var statusEl = document.getElementById("storeShippingStatus");
  if (!input) return;
  if (statusEl) statusEl.textContent = "Memuat pengaturan ongkir...";
  db.collection("storeSettings").doc("shipping").get().then(function(snap) {
    var val = STORE_DEFAULT_FLAT_SHIPPING;
    if (snap && snap.exists) {
      var n = Number((snap.data() || {}).flatShippingPerBook);
      if (isFinite(n) && n >= 0) val = Math.floor(n);
    }
    storeShippingSetting.flatShippingPerBook = val;
    input.value = val;
    if (statusEl) statusEl.textContent = "Ongkir flat aktif: " + rupiahValue(val) + " per buku.";
  }).catch(function(err) {
    input.value = getStoreFlatShipping();
    if (statusEl) statusEl.textContent = "Gagal memuat pengaturan ongkir: " + firestoreErrorMessage(err);
  });
}

function saveStoreShippingSetting() {
  if (!isMainAdmin(currentUser)) {
    alert("Hanya Main Admin yang dapat menyimpan pengaturan toko buku.");
    return;
  }
  var input = document.getElementById("storeShippingFlatInput");
  var statusEl = document.getElementById("storeShippingStatus");
  var raw = input ? input.value.trim() : "";
  if (raw === "" || isNaN(Number(raw)) || Number(raw) < 0 || Math.floor(Number(raw)) !== Number(raw)) {
    alert("Ongkos kirim flat harus berupa angka bulat 0 atau lebih.");
    return;
  }
  var value = Number(raw);
  db.collection("storeSettings").doc("shipping").set({
    flatShippingPerBook: value,
    updatedAt: Date.now(),
    updatedByUid: currentUser.uid
  }, { merge: true }).then(function() {
    storeShippingSetting.flatShippingPerBook = value;
    if (statusEl) statusEl.textContent = "Tersimpan: ongkir flat " + rupiahValue(value) + " per buku.";
    alert("Pengaturan ongkos kirim berhasil disimpan.");
  }).catch(function(err) {
    alert("Gagal menyimpan pengaturan ongkir: " + firestoreErrorMessage(err));
  });
}

/* ===== Checkout ===== */

function appendStoreOrderLine(container, label, value, strong) {
  var row = document.createElement("div");
  row.className = "store-order-line" + (strong ? " is-total" : "");
  var labelEl = document.createElement("span");
  labelEl.textContent = label;
  var valueEl = document.createElement("strong");
  valueEl.textContent = value;
  row.appendChild(labelEl);
  row.appendChild(valueEl);
  container.appendChild(row);
}

function openStoreCheckout() {
  var item = currentPublicStoreProduct;
  if (!item) return;
  if (item.type !== "physical") {
    alert("Pembayaran buku digital belum dibuka. Saat ini hanya buku fisik yang dapat dibeli.");
    return;
  }
  if (!currentUser) {
    alert("Silakan masuk dengan Google terlebih dahulu untuk membeli buku.");
    openModal("authModal");
    return;
  }
  var stock = Number(item.stock);
  if (!isFinite(stock) || item.stock === "" || item.stock == null || stock <= 0) {
    alert("Stok buku sedang habis.");
    return;
  }

  currentStoreCheckoutOrder = null;
  var titleEl = document.getElementById("storeCheckoutTitle");
  var productTitle = document.getElementById("storeCheckoutProductTitle");
  var productMeta = document.getElementById("storeCheckoutProductMeta");
  var qtyInput = document.getElementById("storeCheckoutQty");
  var nameInput = document.getElementById("storeCheckoutName");
  var phoneInput = document.getElementById("storeCheckoutPhone");
  var addressInput = document.getElementById("storeCheckoutAddress");
  var notesInput = document.getElementById("storeCheckoutNotes");
  var senderInput = document.getElementById("storeCheckoutSenderName");
  var proofInput = document.getElementById("storeCheckoutProof");
  var formStep = document.getElementById("storeCheckoutStepForm");
  var payStep = document.getElementById("storeCheckoutStepPay");
  var doneStep = document.getElementById("storeCheckoutStepDone");

  if (titleEl) titleEl.textContent = "Checkout " + (item.title || "Buku");
  if (productTitle) productTitle.textContent = item.title || "(Tanpa judul)";
  if (productMeta) {
    var metaParts = [];
    if (item.author) metaParts.push(item.author);
    if (item.publisher && item.publisher !== item.author) metaParts.push(item.publisher);
    metaParts.push("Stok tersedia: " + Math.floor(stock));
    productMeta.textContent = metaParts.join(" · ");
  }
  if (qtyInput) {
    qtyInput.max = String(Math.floor(stock));
    qtyInput.value = "1";
  }
  if (nameInput) nameInput.value = currentUser.displayName || "";
  if (phoneInput) phoneInput.value = "";
  if (addressInput) addressInput.value = "";
  if (notesInput) notesInput.value = "";
  if (senderInput) senderInput.value = currentUser.displayName || "";
  if (proofInput) proofInput.value = "";
  if (formStep) formStep.style.display = "block";
  if (payStep) payStep.style.display = "none";
  if (doneStep) doneStep.style.display = "none";

  updateStoreCheckoutSummary();
  closeModal("storeProductModal");
  openModal("storeCheckoutModal");
  loadPublicStoreShippingSetting().then(function() {
    updateStoreCheckoutSummary();
  });
}

function updateStoreCheckoutSummary() {
  var item = currentPublicStoreProduct;
  var summary = document.getElementById("storeCheckoutSummary");
  if (!item || !summary) return;
  summary.innerHTML = "";

  var qtyInput = document.getElementById("storeCheckoutQty");
  var qtyRaw = qtyInput ? qtyInput.value.trim() : "";
  var qty = Number(qtyRaw);
  if (qtyRaw === "" || !isFinite(qty) || Math.floor(qty) !== qty || qty < 1) {
    var warn = document.createElement("div");
    warn.className = "store-order-warn";
    warn.textContent = "Masukkan jumlah minimal 1 (angka bulat).";
    summary.appendChild(warn);
    return;
  }

  var unitPrice = Number(item.price) || 0;
  var flat = getStoreFlatShipping();
  var subtotal = unitPrice * qty;
  var shipping = flat * qty;
  appendStoreOrderLine(summary, "Harga buku × " + qty, rupiahValue(subtotal));
  appendStoreOrderLine(summary, "Ongkir flat × " + qty + " buku (" + rupiahValue(flat) + "/buku)", rupiahValue(shipping));
  appendStoreOrderLine(summary, "Total pembayaran", rupiahValue(subtotal + shipping), true);

  var stock = Number(item.stock);
  if (isFinite(stock) && qty > stock) {
    var stockWarn = document.createElement("div");
    stockWarn.className = "store-order-warn";
    stockWarn.textContent = "Stok tersedia hanya " + Math.floor(stock) + " buku.";
    summary.appendChild(stockWarn);
  }
}

function readStoreProofBase64(file) {
  return new Promise(function(resolve, reject) {
    var reader = new FileReader();
    reader.onload = function() {
      resolve(String(reader.result).split(",")[1]);
    };
    reader.onerror = function() {
      reject(new Error("Gagal membaca bukti transfer."));
    };
    reader.readAsDataURL(file);
  });
}

async function submitStoreOrder() {
  var item = currentPublicStoreProduct;
  if (!item) return;
  if (!currentUser) {
    alert("Silakan masuk dengan Google terlebih dahulu untuk membeli buku.");
    openModal("authModal");
    return;
  }

  var qtyInput = document.getElementById("storeCheckoutQty");
  var qtyRaw = qtyInput ? qtyInput.value.trim() : "";
  var qty = Number(qtyRaw);
  if (qtyRaw === "" || !isFinite(qty) || Math.floor(qty) !== qty || qty < 1) {
    alert("Jumlah harus berupa angka bulat minimal 1.");
    return;
  }
  var stock = Number(item.stock);
  if (isFinite(stock) && qty > stock) {
    alert("Stok tersedia hanya " + Math.floor(stock) + " buku.");
    return;
  }

  var nameInput = document.getElementById("storeCheckoutName");
  var phoneInput = document.getElementById("storeCheckoutPhone");
  var addressInput = document.getElementById("storeCheckoutAddress");
  var notesInput = document.getElementById("storeCheckoutNotes");
  var buyerName = nameInput ? nameInput.value.trim() : "";
  var buyerPhone = phoneInput ? phoneInput.value.trim() : "";
  var shippingAddress = addressInput ? addressInput.value.trim() : "";
  var notes = notesInput ? notesInput.value.trim() : "";

  if (!buyerName) {
    alert("Nama penerima wajib diisi.");
    return;
  }
  if (!buyerPhone) {
    alert("Nomor HP/WhatsApp wajib diisi.");
    return;
  }
  if (!shippingAddress) {
    alert("Alamat pengiriman wajib diisi.");
    return;
  }

  var btn = document.getElementById("storeCheckoutSubmitBtn");
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Membuat pesanan...";
  }

  try {
    var idToken = await currentUser.getIdToken();
    var response = await fetch(STORE_ORDER_API_BASE + "/order-create", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + idToken
      },
      body: JSON.stringify({
        productId: item.docId,
        qty: qty,
        buyerName: buyerName,
        buyerPhone: buyerPhone,
        shippingAddress: shippingAddress,
        notes: notes
      })
    });
    var result = null;
    try { result = await response.json(); } catch (parseErr) {}
    if (!response.ok || !result || !result.success) {
      throw new Error((result && result.message) ? result.message : "Layanan pesanan belum dapat dihubungi. Silakan coba lagi.");
    }

    currentStoreCheckoutOrder = result;
    var info = document.getElementById("storeCheckoutOrderInfo");
    if (info) {
      info.innerHTML = "";
      var lines = [
        ["Nomor pesanan", result.orderCode || result.orderId || "-"],
        ["Buku", (item.title || "Buku") + " × " + qty],
        ["Harga buku", rupiahValue(result.subtotal)],
        ["Ongkos kirim flat", rupiahValue(result.shippingCost)],
        ["Status", "Menunggu pembayaran"]
      ];
      lines.forEach(function(pair) {
        appendStoreOrderLine(info, pair[0], pair[1], pair[0] === "Nomor pesanan");
      });
    }
    var totalEl = document.getElementById("storeCheckoutTotal");
    if (totalEl) totalEl.textContent = rupiahValue(result.total);
    var senderInput = document.getElementById("storeCheckoutSenderName");
    if (senderInput) senderInput.value = buyerName;
    var proofInput = document.getElementById("storeCheckoutProof");
    if (proofInput) proofInput.value = "";

    var formStep = document.getElementById("storeCheckoutStepForm");
    var payStep = document.getElementById("storeCheckoutStepPay");
    var doneStep = document.getElementById("storeCheckoutStepDone");
    if (formStep) formStep.style.display = "none";
    if (payStep) payStep.style.display = "block";
    if (doneStep) doneStep.style.display = "none";
  } catch (err) {
    console.error("Buat pesanan toko:", err);
    alert("Pesanan belum berhasil dibuat.\n\n" + (err && err.message ? err.message : "Silakan coba kembali."));
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "Buat Pesanan & Lanjut Transfer";
    }
  }
}

function copyStoreText(text, okMessage) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(function() {
      alert(okMessage);
    }).catch(function() {
      alert("Salin secara manual: " + text);
    });
  } else {
    alert("Salin secara manual: " + text);
  }
}

function copyStoreBankAccount() {
  copyStoreText(STORE_BANK.account, "Nomor rekening BTN berhasil disalin.");
}

async function submitStoreOrderProof() {
  if (!currentStoreCheckoutOrder || !currentStoreCheckoutOrder.orderId) {
    alert("Pesanan belum dibuat.");
    return;
  }
  var senderInput = document.getElementById("storeCheckoutSenderName");
  var sender = senderInput ? senderInput.value.trim() : "";
  var proofInput = document.getElementById("storeCheckoutProof");
  var proof = proofInput && proofInput.files ? proofInput.files[0] : null;

  if (!sender) {
    alert("Silakan isi nama pengirim transfer.");
    return;
  }
  if (!proof) {
    alert("Silakan unggah bukti transfer.");
    return;
  }
  var allowedTypes = ["image/jpeg", "image/png", "image/webp"];
  if (allowedTypes.indexOf(proof.type) === -1) {
    alert("Bukti transfer harus berupa JPG, PNG, atau WebP.");
    return;
  }
  if (proof.size > 2 * 1024 * 1024) {
    alert("Ukuran bukti transfer maksimal 2 MB.");
    return;
  }

  var btn = document.getElementById("storeCheckoutProofBtn");
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Mengirim bukti...";
  }

  try {
    var idToken = await currentUser.getIdToken();
    var base64 = await readStoreProofBase64(proof);
    var response = await fetch(STORE_ORDER_API_BASE + "/order-proof", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + idToken
      },
      body: JSON.stringify({
        orderId: currentStoreCheckoutOrder.orderId,
        senderName: sender,
        fileName: proof.name,
        mimeType: proof.type,
        base64: base64
      })
    });
    var result = null;
    try { result = await response.json(); } catch (parseErr) {}
    if (!response.ok || !result || !result.success) {
      throw new Error((result && result.message) ? result.message : "Layanan pesanan belum dapat dihubungi. Silakan coba lagi.");
    }

    var payStep = document.getElementById("storeCheckoutStepPay");
    var doneStep = document.getElementById("storeCheckoutStepDone");
    var doneInfo = document.getElementById("storeCheckoutDoneInfo");
    if (payStep) payStep.style.display = "none";
    if (doneStep) doneStep.style.display = "block";
    if (doneInfo) {
      doneInfo.innerHTML = "";
      var doneTitle = document.createElement("div");
      doneTitle.style.cssText = "font-weight:800;font-size:16px;color:#15803d;margin-bottom:8px;";
      doneTitle.textContent = "Bukti transfer berhasil dikirim";
      doneInfo.appendChild(doneTitle);
      var doneText = document.createElement("p");
      doneText.style.cssText = "font-size:13px;color:#334155;line-height:1.6;margin:0;";
      doneText.textContent = "Pesanan " + (result.orderCode || "") +
        " berstatus menunggu verifikasi admin. Anda dapat memantau status pesanan di menu Saya → Pesanan Toko Buku.";
      doneInfo.appendChild(doneText);
    }
  } catch (err) {
    console.error("Kirim bukti pesanan toko:", err);
    alert("Bukti transfer belum berhasil dikirim.\n\n" + (err && err.message ? err.message : "Silakan coba kembali."));
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "Kirim Bukti Transfer";
    }
  }
}

function goToMyStoreOrders() {
  closeModal("storeCheckoutModal");
  showView("saya");
  if (typeof showSayaSection === "function") showSayaSection("pesanan");
}

/* ===== Buyer order history ===== */

function loadMyStoreOrders() {
  var container = document.getElementById("myOrdersList");
  if (!container) return;
  if (!currentUser) {
    container.textContent = "Silakan masuk dengan Google untuk melihat pesanan Anda.";
    return;
  }
  container.textContent = "Memuat pesanan...";
  db.collection("storeOrders").where("buyerUid", "==", currentUser.uid).get().then(function(snapshot) {
    myStoreOrders = snapshot.docs.map(function(doc) {
      var data = doc.data() || {};
      data.docId = doc.id;
      return data;
    });
    myStoreOrders.sort(storeOrderSortDesc);
    renderMyStoreOrders();
  }).catch(function(err) {
    container.textContent = "Pesanan gagal dimuat: " + firestoreErrorMessage(err) +
      " Pastikan aturan Firestore koleksi storeOrders sudah dipublikasikan.";
  });
}

function renderMyStoreOrders() {
  var container = document.getElementById("myOrdersList");
  if (!container) return;
  container.innerHTML = "";

  if (!myStoreOrders.length) {
    var empty = document.createElement("p");
    empty.style.cssText = "color:#64748b;padding:15px;background:#f8fafc;border-radius:10px;font-size:13px;";
    empty.textContent = "Belum ada pesanan toko buku.";
    container.appendChild(empty);
    return;
  }

  myStoreOrders.forEach(function(order) {
    var card = document.createElement("div");
    card.className = "store-order-card";
    card.setAttribute("data-order-code", order.orderCode || "");

    var head = document.createElement("div");
    head.className = "store-order-card-head";
    var code = document.createElement("strong");
    code.textContent = order.orderCode || "(Tanpa nomor)";
    var colors = storeOrderStatusColors(order.status);
    head.appendChild(code);
    head.appendChild(buildAdminStatusPill(storeOrderStatusLabel(order.status), colors[0], colors[1]));

    var product = document.createElement("div");
    product.className = "store-order-card-title";
    product.textContent = (order.productTitle || "Buku") + " × " + (Number(order.qty) || 0);

    var lines = document.createElement("div");
    lines.className = "store-order-card-lines";
    appendStoreOrderLine(lines, "Total transfer", rupiahValue(order.total), true);
    appendStoreOrderLine(lines, "Harga buku", rupiahValue(order.subtotal));
    appendStoreOrderLine(lines, "Ongkir flat", rupiahValue(order.shippingCost));
    appendStoreOrderLine(lines, "Tanggal", formatDateTime(order.createdAt));

    var shipTo = document.createElement("div");
    shipTo.className = "store-order-card-meta";
    var shipParts = [];
    if (order.buyerName) shipParts.push("Penerima: " + order.buyerName);
    if (order.buyerPhone) shipParts.push("HP: " + order.buyerPhone);
    if (order.shippingAddress) shipParts.push("Alamat: " + order.shippingAddress);
    shipTo.textContent = shipParts.join(" · ");

    card.appendChild(head);
    card.appendChild(product);
    card.appendChild(lines);
    if (shipTo.textContent) card.appendChild(shipTo);

    if (order.status === "dikirim" && order.receiptNumber) {
      var resi = document.createElement("div");
      resi.className = "store-order-card-meta";
      resi.textContent = "Nomor resi: " + order.receiptNumber;
      card.appendChild(resi);
    }
    if (order.status === "menunggu_pembayaran") {
      var payNote = document.createElement("div");
      payNote.className = "store-order-card-meta";
      payNote.textContent = "Selesaikan transfer ke " + STORE_BANK.name + " " + STORE_BANK.account +
        " a.n. " + STORE_BANK.holder + " lalu unggah bukti melalui tombol Beli di halaman produk.";
      card.appendChild(payNote);
    }
    if (order.status === "ditolak") {
      var rejectNote = document.createElement("div");
      rejectNote.className = "store-order-card-meta";
      rejectNote.textContent = "Pesanan ditolak. Silakan hubungi admin BabKita bila ada pertanyaan.";
      card.appendChild(rejectNote);
    }

    container.appendChild(card);
  });
}

/* ===== Admin order verification ===== */

function loadAdminStoreOrders() {
  var container = document.getElementById("adminStoreOrderList");
  if (!container) return;
  adminStoreOrdersLoaded = false;
  container.textContent = "Memuat pesanan toko buku...";
  var summary = document.getElementById("adminStoreOrderSummary");
  if (summary) summary.innerHTML = "";

  db.collection("storeOrders").get().then(function(snapshot) {
    adminStoreOrders = snapshot.docs.map(function(doc) {
      var data = doc.data() || {};
      data.docId = doc.id;
      return data;
    });
    adminStoreOrders.sort(storeOrderSortDesc);
    adminStoreOrdersLoaded = true;
    renderAdminStoreOrders();
  }).catch(function(err) {
    container.textContent = "Pesanan toko buku gagal dimuat: " + firestoreErrorMessage(err) +
      " Pastikan aturan Firestore koleksi storeOrders sudah dipublikasikan.";
  });
}

function renderAdminStoreOrders() {
  var container = document.getElementById("adminStoreOrderList");
  var summary = document.getElementById("adminStoreOrderSummary");
  var filterSelect = document.getElementById("adminStoreOrderStatusFilter");
  if (!container || !adminStoreOrdersLoaded) return;

  var filter = filterSelect ? filterSelect.value : "semua";

  if (summary) {
    summary.innerHTML = "";
    var waiting = 0;
    var paidValue = 0;
    var paidCount = 0;
    adminStoreOrders.forEach(function(order) {
      if (order.status === "menunggu_verifikasi") waiting++;
      if (order.status === "dibayar" || order.status === "dikirim") {
        paidCount++;
        paidValue += Number(order.total) || 0;
      }
    });
    var cards = [
      { label: "Total pesanan", value: String(adminStoreOrders.length), color: "#92400e" },
      { label: "Menunggu verifikasi", value: String(waiting), color: "#b45309" },
      { label: "Pesanan dibayar/dikirim", value: paidCount + " · " + rupiahValue(paidValue), color: "#15803d" }
    ];
    cards.forEach(function(card) {
      var box = document.createElement("div");
      box.className = "adm-info-card";
      var label = document.createElement("div");
      label.className = "adm-info-label";
      label.textContent = card.label;
      var value = document.createElement("div");
      value.className = "adm-info-value";
      value.style.color = card.color;
      value.textContent = card.value;
      box.appendChild(label);
      box.appendChild(value);
      summary.appendChild(box);
    });
  }

  var list = adminStoreOrders.filter(function(order) {
    return filter === "semua" || order.status === filter;
  });

  container.innerHTML = "";
  var table = buildAdminTable(["Pesanan", "Pembeli & Pengiriman", "Total", "Bukti", "Status", "Aksi"]);

  if (!list.length) {
    appendEmptyTableRow(table.tbody, 6, adminStoreOrders.length
      ? "Tidak ada pesanan dengan status tersebut."
      : "Belum ada pesanan toko buku di koleksi storeOrders.");
    container.appendChild(table.wrap);
    return;
  }

  list.forEach(function(order) {
    var tr = document.createElement("tr");

    var tdOrder = document.createElement("td");
    tdOrder.appendChild(buildAdminCell("adm-cell-title", order.orderCode || order.docId));
    tdOrder.appendChild(buildAdminCell("adm-cell-sub",
      (order.productTitle || "Buku") + " × " + (Number(order.qty) || 0) + " · " + formatDateTime(order.createdAt)));

    var tdBuyer = document.createElement("td");
    tdBuyer.appendChild(buildAdminCell("", (order.buyerName || "-") + (order.buyerPhone ? " · " + order.buyerPhone : "")));
    if (order.shippingAddress) tdBuyer.appendChild(buildAdminCell("adm-cell-sub", order.shippingAddress));
    if (order.notes) tdBuyer.appendChild(buildAdminCell("adm-cell-sub", "Catatan: " + order.notes));

    var tdTotal = document.createElement("td");
    var totalStrong = document.createElement("strong");
    totalStrong.textContent = rupiahValue(order.total);
    tdTotal.appendChild(totalStrong);
    tdTotal.appendChild(buildAdminCell("adm-cell-sub",
      "Buku " + rupiahValue(order.subtotal) + " · Ongkir " + rupiahValue(order.shippingCost)));

    var tdProof = document.createElement("td");
    var proofUrl = safeExternalUrl(order.proofUrl);
    if (proofUrl) {
      var proofLink = document.createElement("a");
      proofLink.href = proofUrl;
      proofLink.target = "_blank";
      proofLink.rel = "noopener noreferrer";
      proofLink.textContent = "Lihat Bukti";
      proofLink.style.cssText = "font-size:12px;font-weight:700;color:#b45309;";
      tdProof.appendChild(proofLink);
      if (order.senderName) tdProof.appendChild(buildAdminCell("adm-cell-sub", "Pengirim: " + order.senderName));
    } else if (order.senderName) {
      tdProof.appendChild(buildAdminCell("", "Pengirim: " + order.senderName));
    } else {
      tdProof.textContent = "—";
    }

    var tdStatus = document.createElement("td");
    var colors = storeOrderStatusColors(order.status);
    tdStatus.appendChild(buildAdminStatusPill(storeOrderStatusLabel(order.status), colors[0], colors[1]));
    if (order.receiptNumber) tdStatus.appendChild(buildAdminCell("adm-cell-sub", "Resi: " + order.receiptNumber));

    var tdActions = document.createElement("td");
    var actions = document.createElement("div");
    actions.className = "adm-actions";

    if (order.status === "menunggu_verifikasi") {
      actions.appendChild(createActionButton("Setujui", "#15803d", "#dcfce7", "#86efac", function() {
        adminApproveStoreOrder(order.docId);
      }));
      actions.appendChild(createActionButton("Tolak", "#b91c1c", "#fee2e2", "#fecaca", function() {
        adminRejectStoreOrder(order.docId);
      }));
    } else if (order.status === "menunggu_pembayaran") {
      actions.appendChild(createActionButton("Batalkan", "#b91c1c", "#fee2e2", "#fecaca", function() {
        adminRejectStoreOrder(order.docId);
      }));
    } else if (order.status === "dibayar") {
      var receiptInput = document.createElement("input");
      receiptInput.type = "text";
      receiptInput.id = "storeShipReceipt_" + order.docId;
      receiptInput.placeholder = "No. resi";
      receiptInput.style.cssText = "width:110px;padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px;font-size:12px;";
      actions.appendChild(receiptInput);
      actions.appendChild(createActionButton("Kirim", "#1d4ed8", "#dbeafe", "#93c5fd", function() {
        adminShipStoreOrder(order.docId);
      }));
    } else {
      var dash = document.createElement("span");
      dash.style.cssText = "color:#94a3b8;font-size:12px;";
      dash.textContent = "—";
      actions.appendChild(dash);
    }

    tdActions.appendChild(actions);

    tr.appendChild(tdOrder);
    tr.appendChild(tdBuyer);
    tr.appendChild(tdTotal);
    tr.appendChild(tdProof);
    tr.appendChild(tdStatus);
    tr.appendChild(tdActions);
    table.tbody.appendChild(tr);
  });

  container.appendChild(table.wrap);
}

function adminApproveStoreOrder(orderId) {
  if (!isMainAdmin(currentUser)) {
    alert("Halaman ini khusus administrator.");
    return;
  }
  var order = adminStoreOrders.find(function(o) { return o.docId === orderId; });
  if (!order) return;
  if (order.status !== "menunggu_verifikasi") {
    alert("Pesanan ini tidak sedang menunggu verifikasi.");
    return;
  }
  askConfirm({
    title: "Setujui Pembayaran Pesanan",
    message: 'Pesanan ' + (order.orderCode || order.docId) + ' sebesar ' + rupiahValue(order.total) +
      ' akan ditandai sudah dibayar.\n\nPastikan dana sudah masuk ke rekening ' + STORE_BANK.name +
      ' ' + STORE_BANK.account + '.',
    confirmLabel: "Setujui Pembayaran"
  }).then(function(ok) {
    if (!ok) return;
    db.collection("storeOrders").doc(orderId).update({
      status: "dibayar",
      verifiedAt: Date.now(),
      verifiedByUid: currentUser.uid,
      updatedAt: Date.now()
    }).then(function() {
      loadAdminStoreOrders();
    }).catch(function(err) {
      alert("Gagal menyetujui pesanan: " + firestoreErrorMessage(err));
    });
  });
}

function adminRejectStoreOrder(orderId) {
  if (!isMainAdmin(currentUser)) {
    alert("Halaman ini khusus administrator.");
    return;
  }
  var order = adminStoreOrders.find(function(o) { return o.docId === orderId; });
  if (!order) return;
  if (order.status !== "menunggu_pembayaran" && order.status !== "menunggu_verifikasi") {
    alert("Pesanan ini tidak dapat ditolak.");
    return;
  }

  askConfirm({
    title: order.status === "menunggu_pembayaran" ? "Batalkan Pesanan" : "Tolak Pesanan",
    message: 'Pesanan ' + (order.orderCode || order.docId) + ' akan ditolak dan stok buku "' +
      (order.productTitle || "Buku") + '" dikembalikan sebanyak ' + (Number(order.qty) || 0) + '.',
    confirmLabel: "Tolak Pesanan",
    danger: true
  }).then(function(ok) {
    if (!ok) return;
    var orderRef = db.collection("storeOrders").doc(orderId);
    var productRef = db.collection("storeProducts").doc(order.productId);
    db.runTransaction(function(tx) {
      return tx.get(orderRef).then(function(snap) {
        if (!snap.exists) throw new Error("Pesanan tidak ditemukan.");
        var current = snap.data() || {};
        if (current.status !== "menunggu_pembayaran" && current.status !== "menunggu_verifikasi") {
          throw new Error("Status pesanan sudah berubah.");
        }
        return tx.get(productRef).then(function(pSnap) {
          if (pSnap.exists && !current.stockRestored) {
            var p = pSnap.data() || {};
            var currentStock = Number(p.stock);
            var nextStock = (isFinite(currentStock) ? currentStock : 0) + (Number(current.qty) || 0);
            tx.update(productRef, { stock: nextStock, updatedAt: Date.now() });
          }
          tx.update(orderRef, {
            status: "ditolak",
            rejectedAt: Date.now(),
            rejectedByUid: currentUser.uid,
            stockRestored: true,
            updatedAt: Date.now()
          });
        });
      });
    }).then(function() {
      loadAdminStoreOrders();
    }).catch(function(err) {
      alert("Gagal menolak pesanan: " + (err && err.message ? err.message : firestoreErrorMessage(err)));
    });
  });
}

function adminShipStoreOrder(orderId) {
  if (!isMainAdmin(currentUser)) {
    alert("Halaman ini khusus administrator.");
    return;
  }
  var order = adminStoreOrders.find(function(o) { return o.docId === orderId; });
  if (!order) return;
  if (order.status !== "dibayar") {
    alert("Pesanan ini belum berstatus dibayar.");
    return;
  }
  var input = document.getElementById("storeShipReceipt_" + orderId);
  var receipt = input ? input.value.trim() : "";
  if (!receipt) {
    alert("Nomor resi pengiriman wajib diisi.");
    return;
  }
  db.collection("storeOrders").doc(orderId).update({
    status: "dikirim",
    receiptNumber: receipt,
    shippedAt: Date.now(),
    shippedByUid: currentUser.uid,
    updatedAt: Date.now()
  }).then(function() {
    loadAdminStoreOrders();
  }).catch(function(err) {
    alert("Gagal menyimpan pengiriman: " + firestoreErrorMessage(err));
  });
}
