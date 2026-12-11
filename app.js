const STORAGE_DATA_KEY = "jjk_booth_map_data_v1";
const STORAGE_CHECK_KEY = "jjk_booth_checked_items_v1";
const STORAGE_PRIORITY_KEY = "jjk_booth_priority_v1";
const STORAGE_PICKUP_KEY = "jjk_booth_pickup_info_v1";
let priorityState = {};

let mapData = null;
let checkedState = {};
let selectedBoothId = null;
let isAdminMode = false;
let filterWishOnly = false;
let currentScale = 1;

function ensurePickupInfo(data) {
  if (!data) return;
  if (!data.pickupInfo) {
    let fallback = { name: "", phone: "" };
    try {
      const saved = localStorage.getItem(STORAGE_PICKUP_KEY);
      if (saved) fallback = JSON.parse(saved);
    } catch (_) {}
    data.pickupInfo = {
      name: fallback.name || "",
      phone: fallback.phone || ""
    };
  }
}

function renderPickupInfo() {
  if (!mapData) return;
  ensurePickupInfo(mapData);
  const name = (mapData.pickupInfo.name || "").trim();
  const phone = (mapData.pickupInfo.phone || "").trim();
  document.getElementById("pickup-name-display").textContent = name || "미입력";
  document.getElementById("pickup-phone-display").textContent = phone || "미입력";
  document.getElementById("pickup-name-input").value = name;
  document.getElementById("pickup-phone-input").value = phone;
}

function ensureMdBooth(data) {
  if (!data) return;
  if (!data.mdBooth) {
    data.mdBooth = {
      id: "MD",
      name: "MD 수령",
      deleted: false,
      note: "",
      link: "",
      image: "",
      items: []
    };
  }
}

function initApp() {
  try {
    const savedChecks = localStorage.getItem(STORAGE_CHECK_KEY);
    if (savedChecks) {
      checkedState = JSON.parse(savedChecks);
    }
    const savedPriority = localStorage.getItem(STORAGE_PRIORITY_KEY);
    if (savedPriority) {
      priorityState = JSON.parse(savedPriority);
    }

    const savedData = localStorage.getItem(STORAGE_DATA_KEY);
    if (savedData) {
      mapData = JSON.parse(savedData);
    } else if (window.INITIAL_MAP_DATA) {
      mapData = JSON.parse(JSON.stringify(window.INITIAL_MAP_DATA));
    } else {
      throw new Error("INITIAL_MAP_DATA not found");
    }

    ensureMdBooth(mapData);
    ensurePickupInfo(mapData);
    renderPickupInfo();
    renderMap();
    updateProgressBadge();
    bindGlobalEvents();
  } catch (err) {
    console.error("데이터 로드 실패:", err);
    document.getElementById("map-canvas").innerHTML =
      '<p style="padding:20px;color:#be123c;">data.js 파일을 불러오지 못했습니다. 같은 폴더에 data.js가 있는지 확인해 주세요.</p>';
  }
}

function saveLocalData() {
  localStorage.setItem(STORAGE_DATA_KEY, JSON.stringify(mapData));
}

function saveCheckedState() {
  localStorage.setItem(STORAGE_CHECK_KEY, JSON.stringify(checkedState));
}

function savePriorityState() {
  localStorage.setItem(STORAGE_PRIORITY_KEY, JSON.stringify(priorityState));
}

function getBoothPriority(entry) {
  if (!entry) return null;
  if (Object.prototype.hasOwnProperty.call(priorityState, entry.id)) {
    const v = priorityState[entry.id];
    return v ? Number(v) : null;
  }
  if (entry.ref && entry.ref.priority) {
    return Number(entry.ref.priority);
  }
  return null;
}

function setBoothPriority(entry, rankVal) {
  if (!entry) return;
  const trimmed = String(rankVal ?? "").trim();
  const num = Number(trimmed);
  if (!trimmed || !Number.isFinite(num) || num < 1) {
    clearBoothPriority(entry);
    return;
  }
  const cleanRank = Math.floor(num);
  priorityState[entry.id] = cleanRank;
  if (entry.ref) {
    entry.ref.priority = cleanRank;
  }
  savePriorityState();
  const editPrioVal = document.getElementById("edit-priority").value.trim();
  if (editPrioVal && Number(editPrioVal) >= 1) {
    const cleanPrio = Math.floor(Number(editPrioVal));
    priorityState[entry.id] = cleanPrio;
    entry.ref.priority = cleanPrio;
  } else {
    delete priorityState[entry.id];
    if (entry.ref && Object.prototype.hasOwnProperty.call(entry.ref, "priority")) {
      delete entry.ref.priority;
    }
  }
  savePriorityState();
  saveLocalData();
  renderMap();
  if (selectedBoothId === entry.id) {
    if (isAdminMode) openEditorPanel(findBoothById(entry.id));
    else openViewerPanel(findBoothById(entry.id));
  }
}

function checkAutoClearPriority(entry) {
  if (!entry || !entry.items || entry.items.length === 0) return;
  const allChecked = entry.items.every((_, idx) => !!checkedState[`${entry.id}__${idx}`]);
  if (allChecked && getBoothPriority(entry)) {
    clearBoothPriority(entry);
  }
}

function clearBoothPriority(entry) {
  if (!entry) return;
  delete priorityState[entry.id];
  if (entry.ref && Object.prototype.hasOwnProperty.call(entry.ref, "priority")) {
    delete entry.ref.priority;
  }
  savePriorityState();
  saveLocalData();
  renderMap();
  if (selectedBoothId === entry.id) {
    if (isAdminMode) openEditorPanel(findBoothById(entry.id));
    else openViewerPanel(findBoothById(entry.id));
  }
}

function getAllBoothEntries() {
  const entries = [];
  if (!mapData) return entries;
  ensureMdBooth(mapData);

  mapData.blocks.forEach((block, blockIdx) => {
    mapData.columns.forEach((col) => {
      const colId = col.id;
      const slots = block.cols[colId] || [];
      slots.forEach((slot, slotIdx) => {
        if (!slot) return;
        if (slot.type === "full") {
          const id = `${colId}-${slot.num}`;
          entries.push({
            id,
            colId,
            num: slot.num,
            type: "full",
            name: slot.name,
            deleted: !!slot.deleted,
            note: slot.note || "",
            link: slot.link || "",
            image: slot.image || "",
            items: slot.items || [],
            ref: slot,
            subKey: null,
            blockIdx,
            slotIdx
          });
        } else if (slot.type === "half") {
          ["A", "B"].forEach((sub) => {
            const id = `${colId}-${slot.num}-${sub}`;
            entries.push({
              id,
              colId,
              num: `${slot.num}-${sub}`,
              type: "half",
              name: slot[`sub${sub}`],
              deleted: !!slot[`deleted${sub}`],
              note: slot[`note${sub}`] || "",
              link: slot[`link${sub}`] || "",
              image: slot[`image${sub}`] || "",
              items: slot[`items${sub}`] || [],
              ref: slot,
              subKey: sub,
              blockIdx,
              slotIdx
            });
          });
        }
      });
    });
  });

  const md = mapData.mdBooth;
  entries.push({
    id: "MD",
    colId: "MD",
    num: "MD",
    type: "facility",
    name: md.name || "MD 수령",
    deleted: !!md.deleted,
    note: md.note || "",
    link: md.link || "",
    image: md.image || "",
    items: md.items || [],
    ref: md,
    subKey: null,
    blockIdx: -1,
    slotIdx: -1
  });

  return entries;
}

function findBoothById(boothId) {
  return getAllBoothEntries().find((b) => b.id === boothId) || null;
}

function renderMap() {
  const W = 1200;
  const H = 1760;
  const colXs = [215, 375, 535, 695, 855, 1015];
  const colW = 114;
  const cellH = 96;
  const blockYs = [295, 522, 749, 976, 1203, 1430];

  const allEntries = getAllBoothEntries();
  const entryMap = {};
  allEntries.forEach((e) => (entryMap[e.id] = e));

  let svg = [];
  svg.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" height="100%" id="venue-map-svg">`);
  svg.push(`
    <defs>
      <style>
        .bg-outer { fill: #eaf7ef; }
        .bg-inner { fill: #ffffff; stroke: #b7dec6; stroke-width: 3; }
        .title-main { font-family: "Pretendard", "Noto Sans KR", sans-serif; font-weight: 900; font-size: 46px; fill: #143022; letter-spacing: 2px; }
        .title-sub { font-family: "Pretendard", "Noto Sans KR", sans-serif; font-weight: 700; font-size: 16px; fill: #3b7557; letter-spacing: 3px; }
        .col-label { font-family: "Pretendard", "Noto Sans KR", sans-serif; font-weight: 800; font-size: 26px; fill: #11221d; text-anchor: middle; dominant-baseline: central; }
        .row-label { font-family: "Pretendard", "Noto Sans KR", sans-serif; font-weight: 800; font-size: 16px; fill: #11221d; text-anchor: middle; dominant-baseline: central; }
        .booth-box { fill: #f8fcfa; stroke: #84b899; stroke-width: 2.2; }
        .half-header { fill: #dff2e7; }
        .half-header-text { font-family: "Pretendard", "Noto Sans KR", sans-serif; font-weight: 900; font-size: 11px; fill: #1e4d35; text-anchor: middle; dominant-baseline: central; }
        .booth-id-badge { font-family: "Pretendard", "Noto Sans KR", sans-serif; font-weight: 700; font-size: 10.5px; fill: #527d66; }
        .booth-name { font-family: "Pretendard", "Noto Sans KR", sans-serif; font-weight: 700; font-size: 15px; fill: #162e22; text-anchor: middle; dominant-baseline: central; }
        .booth-name-sm { font-family: "Pretendard", "Noto Sans KR", sans-serif; font-weight: 700; font-size: 12.5px; fill: #162e22; text-anchor: middle; dominant-baseline: central; }
        .booth-name-half { font-family: "Pretendard", "Noto Sans KR", sans-serif; font-weight: 700; font-size: 13px; fill: #162e22; text-anchor: middle; dominant-baseline: central; }
        .booth-name-half-sm { font-family: "Pretendard", "Noto Sans KR", sans-serif; font-weight: 700; font-size: 11px; fill: #162e22; text-anchor: middle; dominant-baseline: central; }
        .facility-box { fill: #e3f4ea; stroke: #76b390; stroke-width: 2.2; }
        .facility-text { font-family: "Pretendard", "Noto Sans KR", sans-serif; font-weight: 800; font-size: 18px; fill: #162e22; text-anchor: middle; dominant-baseline: central; }
        .notice-text { font-family: "Pretendard", "Noto Sans KR", sans-serif; font-weight: 600; font-size: 11px; fill: #4a755e; text-anchor: middle; }
      </style>
    </defs>
  `);

  svg.push(`<rect width="${W}" height="${H}" class="bg-outer" />`);
  svg.push(`<rect x="65" y="135" width="${W - 130}" height="${H - 195}" rx="20" class="bg-inner" />`);
  svg.push(`<text x="${W / 2}" y="52" text-anchor="middle" class="title-sub">${escapeHtml(mapData.subtitle)}</text>`);
  svg.push(`<text x="${W / 2}" y="102" text-anchor="middle" class="title-main">${escapeHtml(mapData.title)}</text>`);

  mapData.columns.forEach((col, idx) => {
    const cx = colXs[idx];
    svg.push(`<circle cx="${cx}" cy="212" r="34" fill="${col.color}" stroke="rgba(0,0,0,0.08)" stroke-width="1.5" />`);
    svg.push(`<text x="${cx}" y="212" class="col-label">${col.id}</text>`);
  });

  mapData.blocks.forEach((block, bIdx) => {
    const topY = blockYs[bIdx];
    block.rows.forEach((rNum, rOffset) => {
      const ry = topY + rOffset * cellH + cellH / 2;
      const rc = mapData.rowColors[String(rNum)];
      svg.push(`<circle cx="115" cy="${ry}" r="18" fill="${rc}" stroke="rgba(0,0,0,0.08)" stroke-width="1.5" />`);
      svg.push(`<text x="115" y="${ry}" class="row-label">${rNum}</text>`);
    });
  });

  svg.push(`<g id="booths-layer">`);
  mapData.blocks.forEach((block, bIdx) => {
    const topY = blockYs[bIdx];
    mapData.columns.forEach((col, cIdx) => {
      const colId = col.id;
      const colColor = col.color;
      const cx = colXs[cIdx];
      const x0 = cx - colW / 2;
      const slots = block.cols[colId] || [];

      slots.forEach((slot, sIdx) => {
        if (!slot) return;
        const y0 = topY + sIdx * cellH;
        const num = slot.num;

        if (slot.type === "full") {
          const boothCode = `${colId}-${num}`;
          const entry = entryMap[boothCode];
          const cls = getBoothStatusClass(entry);
          const name = slot.name || "";

          svg.push(`<g class="booth-group ${cls}" data-booth-id="${boothCode}">`);
          svg.push(`<rect x="${x0}" y="${y0}" width="${colW}" height="${cellH}" class="booth-box" />`);
          svg.push(`<rect x="${x0}" y="${y0}" width="5" height="${cellH}" fill="${colColor}" />`);
          svg.push(`<text x="${x0 + 10}" y="${y0 + 15}" class="booth-id-badge">${boothCode}</text>`);
          svg.push(renderFullBoothName(cx + 2, y0 + cellH / 2 + 4, name));
          const prioFull = getBoothPriority(entry);
          if (prioFull) {
            svg.push(`<rect x="${x0 + colW - 34}" y="${y0 + 5}" width="28" height="16" rx="4" fill="#dc2626" />`);
            svg.push(`<text x="${x0 + colW - 20}" y="${y0 + 13.5}" text-anchor="middle" dominant-baseline="central" font-family="Pretendard, Noto Sans KR, sans-serif" font-weight="800" font-size="10" fill="#ffffff">${prioFull}순위</text>`);
          } else if (entry && entry.items.length > 0) {
            svg.push(`<circle cx="${x0 + colW - 12}" cy="${y0 + 13}" r="5" fill="#eab308" />`);
          }
          svg.push(`</g>`);
        } else if (slot.type === "half") {
          const halfH = cellH / 2;
          const headerH = 14;
          const bodyH = halfH - headerH;

          ["A", "B"].forEach((subKey, subIdx) => {
            const sy0 = y0 + subIdx * halfH;
            const boothCode = `${colId}-${num}-${subKey}`;
            const entry = entryMap[boothCode];
            const cls = getBoothStatusClass(entry);
            const name = slot[`sub${subKey}`] || "";
            const txtCls = name.length >= 7 ? "booth-name-half-sm" : "booth-name-half";

            svg.push(`<g class="booth-group ${cls}" data-booth-id="${boothCode}">`);
            svg.push(`<rect x="${x0}" y="${sy0}" width="${colW}" height="${halfH}" class="booth-box" />`);
            svg.push(`<rect x="${x0}" y="${sy0}" width="${colW}" height="${headerH}" class="half-header" />`);
            svg.push(`<text x="${cx}" y="${sy0 + headerH / 2}" class="half-header-text">${subKey}</text>`);
            svg.push(`<rect x="${x0}" y="${sy0}" width="5" height="${halfH}" fill="${colColor}" />`);
            svg.push(`<text x="${cx + 2}" y="${sy0 + headerH + bodyH / 2}" class="${txtCls}">${escapeHtml(name)}</text>`);
            const prioHalf = getBoothPriority(entry);
            if (prioHalf) {
              svg.push(`<rect x="${x0 + colW - 26}" y="${sy0 + 1.5}" width="23" height="11" rx="3" fill="#dc2626" />`);
              svg.push(`<text x="${x0 + colW - 14.5}" y="${sy0 + 7.2}" text-anchor="middle" dominant-baseline="central" font-family="Pretendard, Noto Sans KR, sans-serif" font-weight="800" font-size="8.5" fill="#ffffff">${prioHalf}위</text>`);
            } else if (entry && entry.items.length > 0) {
              svg.push(`<circle cx="${x0 + colW - 10}" cy="${sy0 + 7}" r="3.5" fill="#eab308" />`);
            }
            svg.push(`</g>`);
          });
        }
      });
    });
  });
  svg.push(`</g>`);

  const mdEntry = entryMap["MD"];
  const mdCls = getBoothStatusClass(mdEntry);
  const mdName = mdEntry ? mdEntry.name : "MD 수령";

  svg.push(`
    <g id="facilities-layer">
      <rect x="158" y="1635" width="274" height="48" rx="6" class="facility-box" />
      <text x="295" y="1659" class="facility-text">출입구</text>
      <g class="booth-group ${mdCls}" data-booth-id="MD">
        <rect x="798" y="1635" width="133" height="48" rx="6" class="booth-box" />
        <rect x="798" y="1635" width="5" height="48" fill="#22b567" />
        <text x="866" y="1659" class="facility-text">${escapeHtml(mdName)}</text>
        ${mdEntry && mdEntry.items.length > 0 ? '<circle cx="919" cy="1646" r="4.5" fill="#eab308" />' : ''}
      </g>
      <rect x="939" y="1635" width="133" height="48" rx="6" class="facility-box" />
      <text x="1005.5" y="1659" class="facility-text">본부석</text>
    </g>
  `);
  svg.push(`</svg>`);

  const canvas = document.getElementById("map-canvas");
  canvas.innerHTML = svg.join("");

  canvas.querySelectorAll(".booth-group").forEach((el) => {
    el.addEventListener("click", () => {
      selectBooth(el.dataset.boothId);
    });
  });

  if (currentScale !== 1) {
    canvas.style.transform = `scale(${currentScale})`;
  }
}

function renderFullBoothName(x, y, name) {
  if (name === "75에 진심이 된 사람") {
    const lines = ["75에", "진심이", "된 사람"];
    return lines
      .map((line, i) => `<text x="${x}" y="${y - 16 + i * 16}" class="booth-name-sm">${escapeHtml(line)}</text>`)
      .join("");
  }
  if (name.length > 8) {
    return `<text x="${x}" y="${y}" class="booth-name-sm">${escapeHtml(name)}</text>`;
  }
  return `<text x="${x}" y="${y}" class="booth-name">${escapeHtml(name)}</text>`;
}

function getBoothStatusClass(entry) {
  if (!entry) return "";
  const classes = [];
  const prio = getBoothPriority(entry);
  if (prio) classes.push("is-priority");
  if (entry.id === selectedBoothId) classes.push("selected");
  if (entry.deleted) classes.push("is-deleted");

  const hasItems = entry.items && entry.items.length > 0;
  if (hasItems) {
    const allChecked = entry.items.every((_, idx) => !!checkedState[`${entry.id}__${idx}`]);
    classes.push(allChecked ? "all-checked" : "has-items");
  } else if (filterWishOnly && !isAdminMode) {
    classes.push("dimmed");
  }
  return classes.join(" ");
}

function selectBooth(boothId) {
  selectedBoothId = boothId;
  renderMap();

  const entry = findBoothById(boothId);
  if (!entry) return;

  document.getElementById("panel-empty").classList.add("hidden");

  if (isAdminMode) {
    document.getElementById("panel-viewer").classList.add("hidden");
    document.getElementById("panel-editor").classList.remove("hidden");
    openEditorPanel(entry);
  } else {
    document.getElementById("panel-editor").classList.add("hidden");
    document.getElementById("panel-viewer").classList.remove("hidden");
    openViewerPanel(entry);
  }

  const ws = document.querySelector(".workspace");
  if (window.innerWidth <= 860 && ws && ws.classList.contains("mview-map")) {
    setMobileViewMode("split");
  }
}

function setMobileViewMode(mode) {
  const ws = document.querySelector(".workspace");
  if (!ws) return;
  ws.classList.remove("mview-split", "mview-map", "mview-detail");
  ws.classList.add(`mview-${mode}`);
  document.querySelectorAll("#mobile-view-modes button").forEach((b) => {
    b.classList.toggle("active", b.dataset.mview === mode);
  });
}

function openViewerPanel(entry) {
  document.getElementById("view-booth-code").textContent = entry.id;
  if (entry.type === "facility") {
    document.getElementById("view-booth-type").textContent = "MD 수령처";
  } else {
    document.getElementById("view-booth-type").textContent =
      entry.type === "half" ? "반칸 부스 (0.5)" : "일반 부스 (1.0)";
  }
  document.getElementById("view-booth-name").textContent = entry.name;

  const delNotice = document.getElementById("view-deleted-notice");
  delNotice.classList.toggle("hidden", !entry.deleted);

  const prio = getBoothPriority(entry);
  const prioInput = document.getElementById("view-priority-input");
  const prioBadge = document.getElementById("view-priority-badge");
  prioInput.value = prio || "";
  if (prio) {
    prioBadge.textContent = `${prio}순위 🔴`;
    prioBadge.classList.remove("hidden");
  } else {
    prioBadge.textContent = "";
    prioBadge.classList.add("hidden");
  }

  const noteWrap = document.getElementById("view-note-wrap");
  if (entry.note) {
    document.getElementById("view-note").textContent = entry.note;
    noteWrap.classList.remove("hidden");
  } else {
    noteWrap.classList.add("hidden");
  }

  const linkWrap = document.getElementById("view-link-wrap");
  if (entry.link) {
    const a = document.getElementById("view-link");
    a.href = entry.link;
    linkWrap.classList.remove("hidden");
  } else {
    linkWrap.classList.add("hidden");
  }

  const imgWrap = document.getElementById("view-image-wrap");
  const imgList = parseImageList(entry.image);
  if (imgList.length > 0) {
    imgWrap.innerHTML = `<span class="meta-label">참고 이미지 (${imgList.length}장 · 클릭 시 원본 보기)</span><div class="ref-images-list"></div>`;
    const listBox = imgWrap.querySelector(".ref-images-list");
    imgList.forEach((src, i) => {
      const img = document.createElement("img");
      img.src = src;
      img.alt = `부스 참고 이미지 ${i + 1}`;
      img.className = "ref-image";
      img.addEventListener("click", () => window.open(src, "_blank", "noopener,noreferrer"));
      listBox.appendChild(img);
    });
    imgWrap.classList.remove("hidden");
  } else {
    imgWrap.classList.add("hidden");
  }

  const listEl = document.getElementById("view-items-list");
  listEl.innerHTML = "";
  let total = 0;

  if (!entry.items || entry.items.length === 0) {
    listEl.innerHTML = '<li style="color:#527363;font-size:13px;">등록된 구매 물품이 없습니다.</li>';
  } else {
    entry.items.forEach((item, idx) => {
      const checkKey = `${entry.id}__${idx}`;
      const isChecked = !!checkedState[checkKey];
      const qty = Number(item.qty) || 1;
      const price = Number(item.price) || 0;
      total += qty * price;

      const li = document.createElement("li");
      li.className = `item-card ${isChecked ? "checked" : ""}`;
      li.innerHTML = `
        <input type="checkbox" class="item-checkbox" ${isChecked ? "checked" : ""} />
        <div class="item-info">
          <div class="item-name">${escapeHtml(item.name)}</div>
          <div class="item-sub">수량: ${qty}개 · 개당 ${price.toLocaleString()}원 (소계 ${(qty * price).toLocaleString()}원)</div>
        </div>
      `;

      li.addEventListener("click", (e) => {
        if (e.target.tagName !== "INPUT") {
          const cb = li.querySelector("input");
          cb.checked = !cb.checked;
        }
        checkedState[checkKey] = li.querySelector("input").checked;
        saveCheckedState();
        checkAutoClearPriority(entry);
        openViewerPanel(findBoothById(entry.id));
        renderMap();
        updateProgressBadge();
      });

      listEl.appendChild(li);
    });
  }

  document.getElementById("view-booth-total").textContent = `합계 ${total.toLocaleString()}원`;
}

function openEditorPanel(entry) {
  document.getElementById("edit-booth-code").textContent = entry.id;
  document.getElementById("edit-name").value = entry.name;
  document.getElementById("edit-note").value = entry.note;
  document.getElementById("edit-link").value = entry.link;
  document.getElementById("edit-image").value = Array.isArray(entry.image) ? entry.image.join("\n") : (entry.image || "");
  const pVal = getBoothPriority(entry);
  document.getElementById("edit-priority").value = pVal || "";

  const delBtn = document.getElementById("btn-toggle-delete");
  delBtn.textContent = entry.deleted ? "부스 복구하기" : "부스 제외(삭제)";

  const container = document.getElementById("edit-items-container");
  container.innerHTML = "";
  (entry.items || []).forEach((item) => addItemEditorRow(item));
}

function addItemEditorRow(item = { name: "", qty: 1, price: 0 }) {
  const container = document.getElementById("edit-items-container");
  const row = document.createElement("div");
  row.className = "edit-item-row";
  row.innerHTML = `
    <div class="edit-item-top">
      <input type="text" class="inp-item-name" placeholder="물품명 (예: 회지, 아크릴 스탠드)" value="${escapeHtml(item.name)}" required />
    </div>
    <div class="edit-item-bottom">
      <input type="number" class="inp-item-qty" min="1" placeholder="수량" value="${item.qty || 1}" required />
      <input type="number" class="inp-item-price" min="0" step="100" placeholder="가격(원)" value="${item.price || 0}" required />
      <button type="button" class="btn btn-sm btn-danger btn-remove-item">삭제</button>
    </div>
  `;
  row.querySelector(".btn-remove-item").addEventListener("click", () => row.remove());
  container.appendChild(row);
}

function saveCurrentBoothEdit(e) {
  e.preventDefault();
  if (!selectedBoothId) return;
  const entry = findBoothById(selectedBoothId);
  if (!entry) return;

  const newName = document.getElementById("edit-name").value.trim();
  const newNote = document.getElementById("edit-note").value.trim();
  const newLink = document.getElementById("edit-link").value.trim();
  const newImage = document.getElementById("edit-image").value.trim();

  const newItems = [];
  document.querySelectorAll("#edit-items-container .edit-item-row").forEach((row) => {
    const name = row.querySelector(".inp-item-name").value.trim();
    const qty = Number(row.querySelector(".inp-item-qty").value) || 1;
    const price = Number(row.querySelector(".inp-item-price").value) || 0;
    if (name) {
      newItems.push({ name, qty, price });
    }
  });

  if (entry.type === "full" || entry.type === "facility") {
    entry.ref.name = newName;
    entry.ref.note = newNote;
    entry.ref.link = newLink;
    entry.ref.image = newImage;
    entry.ref.items = newItems;
  } else {
    const s = entry.subKey;
    entry.ref[`sub${s}`] = newName;
    entry.ref[`note${s}`] = newNote;
    entry.ref[`link${s}`] = newLink;
    entry.ref[`image${s}`] = newImage;
    entry.ref[`items${s}`] = newItems;
  }

  saveLocalData();
  renderMap();
  updateProgressBadge();
  alert(`[${entry.id}] 정보가 저장되었습니다.`);
}

function toggleDeleteCurrentBooth() {
  if (!selectedBoothId) return;
  const entry = findBoothById(selectedBoothId);
  if (!entry) return;

  if (entry.type === "full" || entry.type === "facility") {
    entry.ref.deleted = !entry.ref.deleted;
  } else {
    const key = `deleted${entry.subKey}`;
    entry.ref[key] = !entry.ref[key];
  }

  saveLocalData();
  renderMap();
  openEditorPanel(findBoothById(selectedBoothId));
}

function handleAddBooth(e) {
  e.preventDefault();
  const colId = document.getElementById("add-col").value;
  const rowNum = Number(document.getElementById("add-row").value);
  const type = document.getElementById("add-type").value;

  const blockIdx = Math.floor((rowNum - 1) / 2);
  const slotIdx = (rowNum - 1) % 2;
  const block = mapData.blocks[blockIdx];
  if (!block) return;

  if (type === "full") {
    const name = document.getElementById("add-name-full").value.trim() || "신규 부스";
    block.cols[colId][slotIdx] = {
      type: "full",
      num: String(rowNum),
      name,
      unclear: false,
      deleted: false,
      note: "",
      link: "",
      image: "",
      items: []
    };
    selectedBoothId = `${colId}-${rowNum}`;
  } else {
    const subA = document.getElementById("add-name-a").value.trim() || "신규 A";
    const subB = document.getElementById("add-name-b").value.trim() || "신규 B";
    block.cols[colId][slotIdx] = {
      type: "half",
      num: String(rowNum),
      subA,
      subB,
      unclearA: false,
      unclearB: false,
      deletedA: false,
      deletedB: false,
      noteA: "",
      noteB: "",
      linkA: "",
      linkB: "",
      imageA: "",
      imageB: "",
      itemsA: [],
      itemsB: []
    };
    selectedBoothId = `${colId}-${rowNum}-A`;
  }

  saveLocalData();
  renderMap();
  selectBooth(selectedBoothId);
  document.getElementById("modal-add-booth").classList.add("hidden");
}

function exportDataJsFile() {
  const fileText = "window.INITIAL_MAP_DATA = " + JSON.stringify(mapData, null, 2) + ";\n";
  const blob = new Blob([fileText], { type: "application/javascript;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "data.js";
  a.click();
  URL.revokeObjectURL(url);
}

function updateProgressBadge() {
  const entries = getAllBoothEntries().filter((e) => !e.deleted);
  let totalItems = 0;
  let checkedItems = 0;

  entries.forEach((entry) => {
    (entry.items || []).forEach((_, idx) => {
      totalItems++;
      if (checkedState[`${entry.id}__${idx}`]) {
        checkedItems++;
      }
    });
  });

  document.getElementById("progress-badge").textContent = `구매 ${checkedItems} / ${totalItems}`;
}

function openAllItemsModal() {
  const entries = getAllBoothEntries().filter((e) => !e.deleted && e.items && e.items.length > 0);
  const container = document.getElementById("all-items-container");
  const summary = document.getElementById("all-items-summary");
  container.innerHTML = "";

  let grandTotal = 0;
  let totalCount = 0;

  if (entries.length === 0) {
    container.innerHTML = '<p style="color:#527363;">아직 등록된 구매 물품이 없습니다. 관리자 편집에서 부스나 MD 수령 칸을 클릭해 물품을 추가해 보세요.</p>';
  } else {
    entries.forEach((entry) => {
      const card = document.createElement("div");
      card.className = "summary-booth-card";

      const title = document.createElement("div");
      title.className = "summary-booth-title";
      title.textContent = `[${entry.id}] ${entry.name} (지도에서 보기 →)`;
      title.addEventListener("click", () => {
        document.getElementById("modal-list").classList.add("hidden");
        selectBooth(entry.id);
      });
      card.appendChild(title);

      entry.items.forEach((item, idx) => {
        const key = `${entry.id}__${idx}`;
        const isChecked = !!checkedState[key];
        const qty = Number(item.qty) || 1;
        const price = Number(item.price) || 0;
        grandTotal += qty * price;
        totalCount++;

        const row = document.createElement("label");
        row.style.display = "flex";
        row.style.alignItems = "center";
        row.style.gap = "8px";
        row.style.padding = "4px 0";
        row.style.fontSize = "13px";
        row.style.cursor = "pointer";
        row.innerHTML = `
          <input type="checkbox" ${isChecked ? "checked" : ""} />
          <span style="${isChecked ? "text-decoration:line-through;opacity:0.6;" : ""}">
            ${escapeHtml(item.name)} (${qty}개 · ${(qty * price).toLocaleString()}원)
          </span>
        `;
        row.querySelector("input").addEventListener("change", (ev) => {
          checkedState[key] = ev.target.checked;
          saveCheckedState();
          checkAutoClearPriority(entry);
          renderMap();
          updateProgressBadge();
          openAllItemsModal();
        });
        card.appendChild(row);
      });

      container.appendChild(card);
    });
  }

  summary.textContent = `총 ${entries.length}개 부스/수령처 · ${totalCount}개 품목 · 예상 합계 ${grandTotal.toLocaleString()}원`;
  document.getElementById("modal-list").classList.remove("hidden");
}

function parseImageList(val) {
  if (!val) return [];
  if (Array.isArray(val)) {
    return val.map((s) => String(s).trim()).filter(Boolean);
  }
  return String(val)
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function bindGlobalEvents() {
  const canvas = document.getElementById("map-canvas");
  document.getElementById("btn-zoom-in").addEventListener("click", () => {
    currentScale = Math.min(2.6, +(currentScale + 0.2).toFixed(1));
    canvas.style.transform = `scale(${currentScale})`;
  });
  document.getElementById("btn-zoom-out").addEventListener("click", () => {
    currentScale = Math.max(0.6, +(currentScale - 0.2).toFixed(1));
    canvas.style.transform = `scale(${currentScale})`;
  });
  document.getElementById("btn-zoom-reset").addEventListener("click", () => {
    currentScale = 1;
    canvas.style.transform = "scale(1)";
  });

  const btnFilter = document.getElementById("btn-filter-wish");
  btnFilter.addEventListener("click", () => {
    filterWishOnly = !filterWishOnly;
    btnFilter.classList.toggle("active", filterWishOnly);
    renderMap();
  });

  document.getElementById("btn-list-view").addEventListener("click", openAllItemsModal);
  document.getElementById("btn-close-modal-list").addEventListener("click", () => {
    document.getElementById("modal-list").classList.add("hidden");
  });

  const btnAdmin = document.getElementById("btn-admin-toggle");
  const adminBanner = document.getElementById("admin-banner");
  btnAdmin.addEventListener("click", () => {
    isAdminMode = !isAdminMode;
    btnAdmin.classList.toggle("active", isAdminMode);
    btnAdmin.textContent = isAdminMode ? "편집 종료" : "관리자 편집";
    adminBanner.classList.toggle("hidden", !isAdminMode);
    renderMap();
    if (selectedBoothId) {
      selectBooth(selectedBoothId);
    }
  });

  document.getElementById("btn-close-panel").addEventListener("click", () => {
    selectedBoothId = null;
    document.getElementById("panel-viewer").classList.add("hidden");
    document.getElementById("panel-empty").classList.remove("hidden");
    renderMap();
  });
  document.getElementById("btn-close-editor").addEventListener("click", () => {
    selectedBoothId = null;
    document.getElementById("panel-editor").classList.add("hidden");
    document.getElementById("panel-empty").classList.remove("hidden");
    renderMap();
  });

  document.getElementById("btn-add-item").addEventListener("click", () => addItemEditorRow());
  document.getElementById("editor-form").addEventListener("submit", saveCurrentBoothEdit);
  document.getElementById("btn-toggle-delete").addEventListener("click", toggleDeleteCurrentBooth);

  document.getElementById("btn-add-booth").addEventListener("click", () => {
    document.getElementById("modal-add-booth").classList.remove("hidden");
  });
  document.getElementById("btn-close-modal-add").addEventListener("click", () => {
    document.getElementById("modal-add-booth").classList.add("hidden");
  });
  document.getElementById("add-type").addEventListener("change", (e) => {
    const isHalf = e.target.value === "half";
    document.getElementById("add-full-fields").classList.toggle("hidden", isHalf);
    document.getElementById("add-half-fields").classList.toggle("hidden", !isHalf);
  });
  document.getElementById("add-booth-form").addEventListener("submit", handleAddBooth);

  document.getElementById("btn-export-data").addEventListener("click", exportDataJsFile);
  document.getElementById("btn-reset-local").addEventListener("click", () => {
    if (confirm("브라우저에 임시 저장된 편집 내용을 지우고 원본 data.js 상태로 되돌릴까요?")) {
      localStorage.removeItem(STORAGE_DATA_KEY);
      location.reload();
    }
  });

  const viewPrioInput = document.getElementById("view-priority-input");
  viewPrioInput.addEventListener("change", (e) => {
    if (!selectedBoothId) return;
    const entry = findBoothById(selectedBoothId);
    setBoothPriority(entry, e.target.value);
  });
  viewPrioInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (!selectedBoothId) return;
      const entry = findBoothById(selectedBoothId);
      setBoothPriority(entry, viewPrioInput.value);
    }
  });
  document.getElementById("btn-clear-priority").addEventListener("click", () => {
    if (!selectedBoothId) return;
    const entry = findBoothById(selectedBoothId);
    clearBoothPriority(entry);
  });
  document.getElementById("btn-edit-clear-priority").addEventListener("click", () => {
    document.getElementById("edit-priority").value = "";
    if (!selectedBoothId) return;
    const entry = findBoothById(selectedBoothId);
    clearBoothPriority(entry);
  });

  document.querySelectorAll("#mobile-view-modes button").forEach((btn) => {
    btn.addEventListener("click", () => {
      setMobileViewMode(btn.dataset.mview);
    });
  });

  const btnTogglePickup = document.getElementById("btn-toggle-pickup-edit");
  const pickupView = document.getElementById("pickup-id-view");
  const pickupForm = document.getElementById("pickup-id-form");
  btnTogglePickup.addEventListener("click", () => {
    const isEditing = !pickupForm.classList.contains("hidden");
    if (isEditing) {
      pickupForm.classList.add("hidden");
      pickupView.classList.remove("hidden");
      btnTogglePickup.textContent = "수정";
    } else {
      pickupView.classList.add("hidden");
      pickupForm.classList.remove("hidden");
      btnTogglePickup.textContent = "취소";
      document.getElementById("pickup-name-input").focus();
    }
  });

  pickupForm.addEventListener("submit", (e) => {
    e.preventDefault();
    ensurePickupInfo(mapData);
    mapData.pickupInfo.name = document.getElementById("pickup-name-input").value.trim();
    mapData.pickupInfo.phone = document.getElementById("pickup-phone-input").value.trim();
    localStorage.setItem(STORAGE_PICKUP_KEY, JSON.stringify(mapData.pickupInfo));
    saveLocalData();
    renderPickupInfo();
    pickupForm.classList.add("hidden");
    pickupView.classList.remove("hidden");
    btnTogglePickup.textContent = "수정";
  });
}

initApp();
