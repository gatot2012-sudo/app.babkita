/* BabKita Main Admin Dashboard UI helpers: navigation chrome, tables, placeholders. */

var ADMIN_NAV = [
  { view: "admin", label: "Ringkasan", icon: "dashboard" },
  { view: "adminNovels", label: "Novel & Bab", icon: "book-open" },
  { view: "adminKategori", label: "Kategori", icon: "tags" },
  { view: "adminNews", label: "Berita", icon: "newspaper" },
  { view: "adminPages", label: "Halaman Statis", icon: "file-text" },
  { view: "adminUsers", label: "Pengguna & Penulis", icon: "users" },
  { view: "adminReports", label: "Laporan Konten", icon: "flag" },
  { view: "adminDonations", label: "Donasi", icon: "hand-coins" },
  { view: "adminStore", label: "Toko Buku", icon: "store" },
  { view: "adminEbook", label: "Ebook", icon: "book-marked" },
  { view: "adminMedia", label: "Media & Embed", icon: "video" },
  { view: "adminPromotions", label: "Promosi & Banner", icon: "megaphone" },
  { view: "adminSettings", label: "Pengaturan", icon: "settings" }
];

function adminIconSvg(iconName) {
  return '<svg class="adm-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<use href="#ic-' + iconName + '"></use></svg>';
}

function buildAdminChrome() {
  var slots = document.querySelectorAll("[data-admin-chrome]");
  Array.prototype.forEach.call(slots, function(slot) {
    if (slot.getAttribute("data-chrome-built") === "1") return;

    var tabsHtml = ADMIN_NAV.map(function(item) {
      return '<button type="button" class="adm-tab" data-admin-tab="' + item.view + '">' +
        adminIconSvg(item.icon) + "<span>" + item.label + "</span></button>";
    }).join("");

    slot.innerHTML =
      '<div class="adm-topbar">' +
        '<div class="adm-brand">' +
          '<div class="adm-brand-mark">BK</div>' +
          '<div>' +
            '<div class="adm-brand-title">BabKita Admin</div>' +
            '<div class="adm-brand-sub">Panel Pengelolaan Aplikasi</div>' +
          '</div>' +
        '</div>' +
        '<div class="adm-topbar-right">' +
          '<div class="adm-identity">' +
            '<span class="adm-identity-badge">Main Admin</span>' +
            '<div class="adm-identity-text">' +
              '<div class="adm-identity-name"></div>' +
              '<div class="adm-identity-email"></div>' +
            '</div>' +
          '</div>' +
          '<button type="button" class="adm-home-btn" data-admin-home>' +
            adminIconSvg("home") + "<span>Dashboard</span>" +
          '</button>' +
        '</div>' +
      '</div>' +
      '<nav class="adm-tabs" aria-label="Navigasi Admin">' + tabsHtml + '</nav>';

    slot.setAttribute("data-chrome-built", "1");

    var homeBtn = slot.querySelector("[data-admin-home]");
    if (homeBtn) {
      homeBtn.addEventListener("click", function() { showView("admin"); });
    }

    Array.prototype.forEach.call(slot.querySelectorAll("[data-admin-tab]"), function(tab) {
      tab.addEventListener("click", function() {
        var target = tab.getAttribute("data-admin-tab");
        if (target) showView(target);
      });
    });
  });
}

function refreshAdminIdentity() {
  var slots = document.querySelectorAll("[data-admin-chrome]");
  var name = currentUser ? userDisplayName(currentUser) : "Belum masuk";
  var email = currentUser && currentUser.email ? currentUser.email : "";
  Array.prototype.forEach.call(slots, function(slot) {
    var nameEl = slot.querySelector(".adm-identity-name");
    var emailEl = slot.querySelector(".adm-identity-email");
    if (nameEl) nameEl.textContent = name;
    if (emailEl) emailEl.textContent = email;
  });
}

function hydrateAdminStatIcons() {
  var map = {
    iconStatBooks: "book-open",
    iconStatDonations: "hand-coins",
    iconStatUsers: "users",
    iconStatEbooks: "book-marked"
  };
  Object.keys(map).forEach(function(id) {
    var el = document.getElementById(id);
    if (el && !el.innerHTML) el.innerHTML = adminIconSvg(map[id]);
  });
}

function renderAdminChrome(activeView) {
  buildAdminChrome();
  refreshAdminIdentity();
  hydrateAdminStatIcons();

  var slots = document.querySelectorAll("[data-admin-chrome]");
  Array.prototype.forEach.call(slots, function(slot) {
    Array.prototype.forEach.call(slot.querySelectorAll("[data-admin-tab]"), function(tab) {
      var isActive = tab.getAttribute("data-admin-tab") === activeView;
      tab.classList.toggle("active", isActive);
      if (isActive) tab.setAttribute("aria-current", "page");
      else tab.removeAttribute("aria-current");
    });
  });

  var cards = document.querySelectorAll(".adm-menu-card[data-admin-view]");
  Array.prototype.forEach.call(cards, function(card) {
    card.classList.toggle("active", card.getAttribute("data-admin-view") === activeView);
  });
}

/* Builds a scrollable, responsive admin table. Returns { wrap, tbody }. */
function buildAdminTable(headers) {
  var wrap = document.createElement("div");
  wrap.className = "adm-table-wrap";

  var table = document.createElement("table");
  table.className = "adm-table";

  var thead = document.createElement("thead");
  var headRow = document.createElement("tr");
  headers.forEach(function(label) {
    var th = document.createElement("th");
    th.textContent = label;
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);

  var tbody = document.createElement("tbody");

  table.appendChild(thead);
  table.appendChild(tbody);
  wrap.appendChild(table);

  return { wrap: wrap, tbody: tbody };
}

function appendEmptyTableRow(tbody, colSpan, message) {
  var tr = document.createElement("tr");
  var td = document.createElement("td");
  td.colSpan = colSpan;
  td.className = "adm-empty-row";
  td.textContent = message;
  tr.appendChild(td);
  tbody.appendChild(tr);
}

function buildAdminStatusPill(text, color, background) {
  var span = document.createElement("span");
  span.className = "adm-status-pill";
  span.style.color = color;
  span.style.background = background;
  span.textContent = text;
  return span;
}

function buildAdminCell(className, text) {
  var div = document.createElement("div");
  if (className) div.className = className;
  div.textContent = text;
  return div;
}
