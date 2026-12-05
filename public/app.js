const $ = selector => document.querySelector(selector);
let images = [], collections = [], current = 0, lang = "en", activeCollection = "ALL";
const device = localStorage.getItem("ahp_device") || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());
localStorage.setItem("ahp_device", device);
$("#year").textContent = new Date().getFullYear();

const api = async (path, options = {}) => {
  const response = await fetch("/api/" + path, { credentials: "same-origin", ...options });
  const data = await response.json().catch(() => ({ error: "Server returned an invalid response." }));
  if (!response.ok) throw new Error(data.error || "Request failed (" + response.status + ")");
  return data;
};
const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
}[char]));

async function load() {
  try {
    const data = await api("images");
    images = data.images || [];
    collections = data.collections || [];
    render();
    updateStats();
    const imageId = new URLSearchParams(location.search).get("image");
    if (imageId) {
      const found = images.findIndex(image => String(image.id) === imageId);
      if (found >= 0) { current = found; showCurrent(); $("#viewer").classList.remove("hidden"); }
    }
  } catch (error) {
    console.error(error);
    $("#gallery").innerHTML = '<div class="empty">ARCHIVE TEMPORARILY UNAVAILABLE<small>' + esc(error.message) + '</small></div>';
  }
}
function render() {
  const query = $("#search").value.trim().toLowerCase();
  const visible = images.filter(image =>
    (activeCollection === "ALL" || image.collection === activeCollection) &&
    (String(image.name + " " + image.number + " " + (image.description || "")).toLowerCase().includes(query))
  );
  $("#total").textContent = visible.length + " RECORDS";
  $("#gallery").innerHTML = visible.length ? visible.map(image => {
    const src = image.thumb || image.url;
    return '<article class="tile" data-id="' + image.id + '">' +
      '<img loading="lazy" src="' + esc(src) + '" alt="' + esc(image.name) + '">' +
      '<div class="tile-info"><strong>' + esc(image.name) + '</strong>' +
      '<small>#' + image.number + ' · ' + esc(image.date || "UNDATED") + '</small></div></article>';
  }).join("") : '<div class="empty">NO RECORDS FOUND<small>THE ARCHIVE IS WAITING FOR ITS NEXT IMAGE.</small></div>';
  $("#collection-list").innerHTML = ["ALL", ...new Set(collections)].map(collection =>
    '<button type="button" class="' + (activeCollection === collection ? "active" : "") +
    '" data-col="' + esc(collection) + '">' + esc(collection) + '</button>'
  ).join("");
  $("#gallery").querySelectorAll(".tile").forEach(tile => {
    tile.addEventListener("click", () => openImage(tile.dataset.id));
  });
  $("#collection-list").querySelectorAll("[data-col]").forEach(button => {
    button.addEventListener("click", () => { activeCollection = button.dataset.col; render(); });
  });
}
function updateStats() {
  $("#stat-images").textContent = images.length;
  $("#stat-likes").textContent = images.reduce((total, image) => total + Number(image.likes || 0), 0);
  api("visit", { method: "POST" }).then(data => $("#stat-views").textContent = data.visits).catch(console.error);
}
function openImage(id) {
  current = images.findIndex(image => String(image.id) === String(id));
  if (current < 0) return;
  showCurrent();
  $("#viewer").classList.remove("hidden");
  history.replaceState({}, "", "?image=" + encodeURIComponent(id));
}
function showCurrent() {
  const image = images[current];
  if (!image) return;
  $("#view-img").src = image.url || image.thumb;
  $("#view-img").classList.remove("zoomed");
  $("#view-img").alt = image.name || "";
  $("#view-number").textContent = "#" + image.number;
  $("#view-name").textContent = image.name || "";
  $("#view-desc").textContent = image.description || "";
  $("#view-date").textContent = image.date || "";
  $("#like-count").textContent = image.likes || 0;
}
function closeViewer() {
  $("#viewer").classList.add("hidden");
  history.replaceState({}, "", location.pathname + location.hash);
}
$("#viewer-close").addEventListener("click", closeViewer);
$("#prev").addEventListener("click", () => { if (images.length) { current = (current - 1 + images.length) % images.length; showCurrent(); } });
$("#next").addEventListener("click", () => { if (images.length) { current = (current + 1) % images.length; showCurrent(); } });
$("#view-img").addEventListener("click", () => $("#view-img").classList.toggle("zoomed"));
$("#search").addEventListener("input", render);

$("#like").addEventListener("click", async () => {
  const image = images[current];
  if (!image) return;
  try {
    const data = await api("like", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: image.id, device })
    });
    image.likes = data.likes;
    $("#like-count").textContent = data.likes;
    $("#stat-likes").textContent = images.reduce((total, item) => total + Number(item.likes || 0), 0);
  } catch (error) { alert(error.message); }
});
$("#share").addEventListener("click", async () => {
  const image = images[current];
  if (!image) return;
  const shareUrl = location.origin + "/?image=" + image.id;
  try {
    await navigator.clipboard.writeText(shareUrl);
    $("#share").textContent = "COPIED";
    setTimeout(() => $("#share").textContent = "SHARE", 1600);
  } catch { prompt("Copy image link", shareUrl); }
});

$("#lang").addEventListener("click", () => {
  lang = lang === "en" ? "ar" : "en";
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  document.documentElement.lang = lang;
  $("#lang").textContent = lang === "ar" ? "English" : "عربي";
  const labels = lang === "ar"
    ? { home:"الرئيسية", latest:"الأحدث", collections:"المجموعات", about:"عن المشروع" }
    : { home:"HOME", latest:"LATEST", collections:"COLLECTIONS", about:"ABOUT" };
  document.querySelectorAll("[data-i]").forEach(element => element.textContent = labels[element.dataset.i]);
});

$("#admin-open").addEventListener("click", () => {
  $("#admin").classList.remove("hidden");
  $("#admin-login").classList.remove("hidden");
  $("#admin-panel").classList.add("hidden");
  $("#login-error").textContent = "";
});
$("#admin-close").addEventListener("click", () => $("#admin").classList.add("hidden"));
$("#login").addEventListener("click", async () => {
  try {
    await api("login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: $("#code").value })
    });
    $("#code").value = "";
    $("#admin-login").classList.add("hidden");
    $("#admin-panel").classList.remove("hidden");
    await adminLoad();
  } catch (error) { $("#login-error").textContent = "ACCESS DENIED"; }
});
$("#logout").addEventListener("click", async () => {
  try { await api("logout", { method: "POST" }); } catch (error) { console.error(error); }
  $("#admin-panel").classList.add("hidden");
  $("#admin-login").classList.remove("hidden");
  $("#admin").classList.add("hidden");
});
async function adminLoad() {
  const data = await api("admin");
  $("#admin-stats").textContent = data.images + " IMAGES · " + data.likes + " LIKES · " + data.visits + " VISITS";
  $("#admin-list").innerHTML = (data.records || []).map(image =>
    '<div class="admin-row"><span>#' + image.number + ' · ' + esc(image.name) +
    ' · ' + Number(image.likes || 0) + ' ♥</span><button type="button" data-del="' +
    image.id + '">DELETE</button></div>'
  ).join("");
  $("#admin-list").querySelectorAll("[data-del]").forEach(button => {
    button.addEventListener("click", async () => {
      if (!confirm("Permanently delete this image?")) return;
      try {
        await api("image/" + button.dataset.del, { method: "DELETE" });
        await load();
        await adminLoad();
      } catch (error) { alert(error.message); }
    });
  });
}
$("#upload-form").addEventListener("submit", async event => {
  event.preventDefault();
  const files = $("#files").files;
  if (!files.length) return;
  const button = event.currentTarget.querySelector("button[type=submit]");
  button.disabled = true;
  button.textContent = "UPLOADING...";
  try {
    for (const file of files) {
      const form = new FormData();
      form.append("file", file);
      form.append("collection", $("#upload-collection").value || "Uncategorized");
      await api("upload", { method: "POST", body: form });
    }
    $("#files").value = "";
    await load();
    await adminLoad();
    alert("UPLOAD COMPLETE");
  } catch (error) { alert(error.message); }
  finally { button.disabled = false; button.textContent = "UPLOAD SELECTED IMAGES"; }
});

load();


// V2 entrance and complete interface language layer.
const intro = $("#intro");
if (intro) {
  if (sessionStorage.getItem("ahp_entered") === "1") intro.classList.add("intro-leave");
  $("#enter-archive").addEventListener("click", () => {
    sessionStorage.setItem("ahp_entered", "1");
    intro.classList.add("intro-leave");
  });
}
const baseLangClick = $("#lang");
baseLangClick.addEventListener("click", () => {
  const ar = lang === "ar";
  const t = ar ? {
    brand:"أرشيف بصري مستقل", eyebrow:"الأرشيف رقم 001 — تأسس 2026",
    heroSub:"أرشيف بصري مستقل", enter:"ادخل إلى الأرشيف ↓",
    recent:"أضيفت مؤخراً", latest:"أحدث السجلات", search:"ابحث بالاسم أو الرقم...",
    collections:"المجموعات", aboutTitle:"عن المشروع",
    aboutText:"أرشيف بصري مستقل. مجموعة من الشذرات والأماكن واللحظات والأشياء التي ترفض الاختفاء.",
    images:"الصور", likes:"الإعجابات", visits:"الزيارات",
    statement:"بيان / 001", footer:"أرشيف بصري مستقل",
    initializing:"جارٍ تهيئة الأرشيف...", wait:"يرجى الانتظار",
    noRecords:"لا توجد نتائج", waiting:"الأرشيف ينتظر صورته القادمة.",
    admin:"[ الإدارة ]", access:"دخول مقيّد", login:"تسجيل دخول الإدارة",
    code:"رمز الدخول", loginBtn:"دخول", control:"غرفة التحكم",
    management:"إدارة الأرشيف", selectImages:"اختر الصور (10 ميغابايت كحد أقصى لكل صورة)",
    collection:"المجموعة", upload:"رفع الصور المحددة", logout:"تسجيل الخروج",
    share:"مشاركة", copied:"تم النسخ", delete:"حذف"
  } : {
    brand:"INDEPENDENT VISUAL ARCHIVE", eyebrow:"ARCHIVE NO. 001 — EST. 2026",
    heroSub:"AN INDEPENDENT VISUAL ARCHIVE", enter:"ENTER THE ARCHIVE ↓",
    recent:"RECENTLY RECORDED", latest:"LATEST RECORDS", search:"SEARCH BY NAME OR NUMBER...",
    collections:"COLLECTIONS", aboutTitle:"ABOUT THE PROJECT",
    aboutText:"An independent visual archive. A collection of fragments, places, moments and things that refuse to disappear.",
    images:"IMAGES", likes:"LIKES", visits:"VISITS",
    statement:"STATEMENT / 001", footer:"INDEPENDENT VISUAL ARCHIVE",
    initializing:"INITIALIZING ARCHIVE...", wait:"PLEASE WAIT",
    noRecords:"NO RECORDS FOUND", waiting:"THE ARCHIVE IS WAITING FOR ITS NEXT IMAGE.",
    admin:"[ ADMIN ]", access:"RESTRICTED ACCESS", login:"ADMIN LOGIN",
    code:"ACCESS CODE", loginBtn:"ENTER", control:"CONTROL ROOM",
    management:"ARCHIVE MANAGEMENT", selectImages:"SELECT IMAGES (MAX 10 MB EACH)",
    collection:"COLLECTION", upload:"UPLOAD SELECTED IMAGES", logout:"LOG OUT",
    share:"SHARE", copied:"COPIED", delete:"DELETE"
  };
  const set = (selector, value) => { const el=$(selector); if(el) el.textContent=value; };
  set(".wordmark span",t.brand); set(".hero .eyebrow",t.eyebrow);
  set(".hero-bottom span",t.heroSub); set(".hero-bottom a",t.enter);
  set("#latest .eyebrow",t.recent); set("#latest h2",t.latest);
  $("#search").placeholder=t.search; set("#collections h2",t.collections);
  set("#about .eyebrow",t.statement); set("#about h2",t.aboutTitle);
  set("#about > p",t.aboutText);
  const statLabels=document.querySelectorAll(".stats > div");
  if(statLabels.length===3) [t.images,t.likes,t.visits].forEach((v,i)=>{
    const b=statLabels[i].querySelector("b"); statLabels[i].textContent="";
    if(b) statLabels[i].append(b); statLabels[i].append(document.createTextNode(v));
  });
  set("footer span:last-child",t.footer); set("#admin-open",t.admin);
  set("#admin-login .eyebrow",t.access); set("#admin-login h2",t.login);
  $("#code").placeholder=t.code; set("#login",t.loginBtn);
  set("#admin-panel .eyebrow",t.control); set("#admin-panel h2",t.management);
  const uploadLabels=document.querySelectorAll("#upload-form label");
  if(uploadLabels[0] && uploadLabels[0].firstChild) uploadLabels[0].firstChild.nodeValue=t.selectImages;
  if(uploadLabels[1] && uploadLabels[1].firstChild) uploadLabels[1].firstChild.nodeValue=t.collection;
  set("#upload-form button",t.upload); set("#logout",t.logout);
  set("#share",t.share);
  document.documentElement.dir=ar?"rtl":"ltr";
});
