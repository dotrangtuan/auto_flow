// ============================================================
//  Flow Batch — sidepanel.js
//  Fixed groups: submit up to 10, finish/retry the entire group, then advance.
// ============================================================

const $ = (id) => document.getElementById(id);
const els = {
  prompts: $("prompts"),
  count: $("count"),
  firstPrompt: $("firstPrompt"),
  loadTxt: $("loadTxt"),
  txtFile: $("txtFile"),
  folder: $("folder"),
  serial: $("serial"),
  serialStart: $("serialStart"),
  serialRandom: $("serialRandom"),
  concurrency: $("concurrency"),
  delayMin: $("delayMin"),
  delayMax: $("delayMax"),
  start: $("start"),
  stop: $("stop"),
  rescan: $("rescan"),
  testNotification: $("testNotification"),
  notificationStatus: $("notificationStatus"),
  queue: $("queue"),
  progress: $("progress"),
  pfill: $("pfill"),
  conn: $("conn"),
  connText: $("connText"),
  checkUpdate: $("checkUpdate"),
  updateStatus: $("updateStatus"),
  updateBanner: $("updateBanner"),
  updateVersion: $("updateVersion"),
  updateDate: $("updateDate"),
  updateTitle: $("updateTitle"),
  updateNotes: $("updateNotes"),
  updateDownload: $("updateDownload"),
  updateReleaseNotes: $("updateReleaseNotes"),
  updateDismiss: $("updateDismiss"),
  snowCanvas: $("snowCanvas"),
  xmasToggle: $("xmasToggle"),
  accentPicker: $("accentPicker"),
  themeDefault: $("themeDefault"),
  themeChristmas: $("themeChristmas"),
  themeWinter: $("themeWinter"),
  themeViolet: $("themeViolet"),
  themeAmber: $("themeAmber"),
};

let running = false;
let currentRun = null;
let items = []; // [{prompt, status}]
let latestUpdate = null;
const THEME_ACCENTS = {
  default: "#79eed7",
  christmas: "#ef5350",
  winter: "#7dd3fc",
  violet: "#c084fc",
  amber: "#fbbf24",
};
const appearance = { theme: "default", accentColor: "", christmasEffect: false };
let snowRaf = null;
let snowFlakes = [];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Lưu / khôi phục cài đặt ----------
function getSerialStart() {
  const n = Math.trunc(Number(els.serialStart?.value));
  return Number.isFinite(n) && n >= 1 ? n : 1;
}
function syncSerialControls() {
  const disabled = running || !els.serial?.checked;
  if (els.serialStart) els.serialStart.disabled = disabled;
  if (els.serialRandom) els.serialRandom.disabled = disabled;
}
function saveSettings() {
  chrome.storage.local.set({
    prompts: els.prompts.value,
    firstPrompt: els.firstPrompt.value,
    folder: els.folder.value,
    serial: els.serial.checked,
    serialStart: String(getSerialStart()),
    batchSize: els.concurrency.value,
    delayMin: els.delayMin.value,
    delayMax: els.delayMax.value,
    delayDefaultsVersion: 1,
  });
}
async function loadSettings() {
  const s = await chrome.storage.local.get();
  if (s.prompts != null) els.prompts.value = s.prompts;
  if (s.folder) els.folder.value = s.folder;
  if (s.serial != null) els.serial.checked = s.serial;
  const savedSerialStart = Math.trunc(Number(s.serialStart));
  if (els.serialStart) els.serialStart.value = String(Number.isFinite(savedSerialStart) && savedSerialStart >= 1 ? savedSerialStart : 1);
  syncSerialControls();
  // Upgrade the old 0–0 default once. Later explicit 0–0 choices remain valid.
  const legacyZero = !s.delayDefaultsVersion && s.delayMin != null && s.delayMax != null
    && Number(s.delayMin) === 0 && Number(s.delayMax) === 0;
  els.delayMin.value = String(legacyZero ? 1 : s.delayMin ?? 1);
  els.delayMax.value = String(legacyZero ? 3 : s.delayMax ?? 3);
  if (!s.delayDefaultsVersion) await chrome.storage.local.set({
    delayMin: els.delayMin.value, delayMax: els.delayMax.value, delayDefaultsVersion: 1,
  });
  els.concurrency.value = String(Math.min(10, Math.max(1, Number(s.batchSize) || 10)));
  const first = Number(s.firstPrompt);
  els.firstPrompt.value = String(Number.isInteger(first) && first >= 1 && first <= parsePrompts().length ? first : 1);
  applyAppearance({
    theme: THEME_ACCENTS[s.theme] ? s.theme : "default",
    accentColor: typeof s.accentColor === "string" ? s.accentColor : "",
    christmasEffect: !!s.christmasEffect,
  }, false);
  refreshCount();
}

// ---------- Đếm prompt ----------
function parsePrompts() {
  return els.prompts.value
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
}
function refreshCount() {
  els.count.textContent = `${parsePrompts().length} prompt`;
}

// ---------- Tìm tab Google Flow ----------
function isFlowProject(rawUrl) {
  return !!FlowProtocol.projectKey(rawUrl);
}
async function getFlowTab() {
  const tabs = await chrome.tabs.query({ url: ['https://flow.google.com/*', 'https://flow.google/*', 'https://labs.google/fx/*'] });
  const projects = tabs.filter(t => isFlowProject(t.url || ''));
  const active = await chrome.tabs.query({ active: true, currentWindow: true });
  const selected = projects.find(t => active.some(a => a.id === t.id));
  if (selected) return selected;
  if (projects.length === 1) return projects[0];
  if (projects.length > 1) throw new Error('Đang mở nhiều project Flow. Chọn tab project muốn chạy rồi bấm Bắt đầu.');
  return null;
}

// ---------- Gửi tin nhắn tới content script ----------
function sendToTab(tabId, msg) {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, msg, (resp) => {
      if (chrome.runtime.lastError) resolve(null);
      else resolve(resp);
    });
  });
}

// gửi cho background (nơi điều khiển chrome.debugger)
function sendToBg(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (resp) => {
      if (chrome.runtime.lastError) resolve(null);
      else resolve(resp);
    });
  });
}

// ---------- Kiểm tra kết nối ----------
async function checkConnection() {
  let tab;
  try { tab = await getFlowTab(); }
  catch (e) { setConn(false, e.message); return null; }
  if (!tab) return setConn(false, "Hãy mở project trên flow.google.com hoặc labs.google rồi bấm Bắt đầu");

  // thử ping
  let resp = await sendToTab(tab.id, { type: "PING" });

  // không thấy content script -> tự tiêm lại rồi ping lần nữa (tự chữa)
  if (!resp) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["notice.js", "content.js"],
      });
      await new Promise((r) => setTimeout(r, 400));
      resp = await sendToTab(tab.id, { type: "PING" });
    } catch (e) {
      console.warn("[auto_flow] Không tiêm được content script:", e);
    }
  }

  if (!resp?.ok) return setConn(false, "Không kết nối được. Tải lại extension, cho phép truy cập Flow và F5 trang rồi thử lại.");
  if (resp.protocol !== 4) return setConn(false, 'Trang Flow còn mã cũ. Tải lại extension và F5 Flow trước khi chạy nhóm.');
  // PING ok => coi như đã kết nối (lúc chạy bot sẽ focus để ô prompt hiện ra)
  if (resp.hasInput) setConn(true, "Đã kết nối với Google Flow");
  else setConn(true, "Đã kết nối (ô prompt sẽ nhận diện khi chạy)");
  return tab;
}
function setConn(on, text) {
  els.conn.className = "conn " + (on ? "conn--on" : "conn--off");
  els.connText.textContent = text;
}

// ---------- Vẽ hàng đợi ----------
function renderQueue() {
  els.queue.innerHTML = "";
  items.forEach((it) => {
    const li = document.createElement("li");
    li.className = "qitem " + it.status;
    li.innerHTML = `
      <span class="num">${it.serial}</span>
      <span class="txt">${escapeHtml(it.prompt)}</span>
      <span class="tag ${it.status}">${statusLabel(it.status)}${it.attempts > 1 ? " · lần " + it.attempts : ""}</span>`;
    li.title = it.error || it.filename || it.prompt;
    if (it.error || it.filename || it.status === "retry_wait" || (['submitting', 'generating'].includes(it.status) && it.note)) {
      const detail = document.createElement('small');
      detail.className = 'qdetail';
      detail.textContent = it.status === 'retry_wait'
        ? `Lỗi tạo ảnh: ${it.error || 'Flow báo thất bại'}. Thử lại sau ít nhất ${Math.max(0, Math.ceil((it.retryAt - Date.now()) / 1000))} giây; giữ nguyên nhóm này.`
        : (it.error || (it.filename ? it.filename.split(/[\\/]/).pop() : it.note || ''));
      li.appendChild(detail);
    }
    els.queue.appendChild(li);
  });
  const done = items.filter((i) => i.status === "done").length;
  const finished = items.filter((i) =>
    ["done", "error", "timeout"].includes(i.status)
  ).length;
  const q = currentRun?.queue;
  els.progress.textContent = !items.length ? '—' : q
    ? `Nhóm ${q.groupNumber}/${q.groupCount} · ${q.group.filter(i => i.generated).length}/${q.group.length} ảnh · ${done}/${items.length} đã tải`
    : `${done}/${items.length} đã tải`;
  if (els.pfill) {
    els.pfill.style.width = items.length
      ? Math.round((finished / items.length) * 100) + "%"
      : "0%";
  }
}
function statusLabel(s) {
  return {
    pending: "Chờ nhóm",
    retry_wait: "Chờ thử lại",
    submitting: "Đang gửi",
    generating: "Đang tạo",
    downloading: "Đang tải",
    uncertain: "Cần kiểm tra",
    done: "Xong",
    error: "Lỗi",
    timeout: "Quá giờ",
  }[s] || s;
}
function escapeHtml(s) {
  return s.replace(/[&<>"]/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])
  );
}

// ---------- Tên file ----------
function safeName(s) {
  return s
    .replace(/[\\/:*?"<>|]/g, "")
    .replace(/\s+/g, "-")
    .slice(0, 50)
    .replace(/[-. ]+$/, "")
    .replace(/^\.+/, "");
}
function buildFilename(serial, prompt) {
  const folder = safeName(els.folder.value || "auto_flow") || "auto_flow";
  const snippet = safeName(prompt) || "image";
  const num = els.serial.checked ? String(serial).padStart(3, "0") + "_" : "";
  return `${folder}/${num}${snippet}.png`;
}

// ---------- Tải ảnh ----------
async function downloadImage(src, serial, prompt, tabId) {
  let url = src;
  // blob: thì nhờ content script đổi sang dataURL
  if (!/^https?:/i.test(src)) {
    const r = await sendToTab(tabId, { type: "TODATAURL", src });
    if (r && r.dataUrl) url = r.dataUrl;
    else throw new Error("Không tải được ảnh blob");
  }
  const started = await sendToBg({ type: 'DOWNLOAD_IMAGE', url,
    filename: buildFilename(serial, prompt) });
  if (!started?.ok) throw new Error(started?.error || 'Không khởi tạo được lượt tải ảnh.');
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    const result = await sendToBg({ type: 'DOWNLOAD_STATUS', downloadId: started.downloadId });
    if (!result?.ok) throw new Error(result?.error || 'Không kiểm tra được file tải về.');
    if (result.state === 'complete') return result.filename;
    await sleep(500);
  }
  throw new Error('Tải ảnh quá 2 phút. Kiểm tra Downloads; tool không tự tải lại để tránh trùng file.');
}

// ---------- Delay ngẫu nhiên ----------
function randDelay() {
  const a = Math.max(0, parseInt(els.delayMin.value) || 0);
  const b = Math.max(a, parseInt(els.delayMax.value) || 0);
  return (a + Math.random() * (b - a)) * 1000;
}

// ---------- Fixed groups with a completion barrier and unlimited confirmed-failure retries ----------
function updateResumeFromErrors(ctx) {
  if (!ctx || currentRun !== ctx) return;
  ctx.resumeFailures ||= new Set();
  for (const item of ctx.queue.items) {
    if (item.error && ['error', 'uncertain', 'retry_wait'].includes(item.status)) ctx.resumeFailures.add(item.id);
    else if (item.generated && item.status !== 'error') ctx.resumeFailures.delete(item.id);
  }
  // Keep a failed prompt selected while its automatic retry is in flight.
  const failed = ctx.queue.items.find(item => ctx.resumeFailures.has(item.id));
  if (!failed && !ctx.autoResumeSet) return;
  // serial is the original list position, including when this run starts at 41, etc.
  const value = String(failed ? failed.serial : ctx.offset + 1);
  ctx.autoResumeSet = !!failed;
  if (els.firstPrompt.value === value) return;
  els.firstPrompt.value = value;
  // Persist just this field: never change the prompts or settings during a run.
  chrome.storage.local.set({ firstPrompt: value });
}
async function notifyRunError(ctx, error, kind = 'stopped') {
  const batchId = ctx?.batchId || crypto.randomUUID();
  const key = `${batchId}:${kind}`;
  const notice = { key, title: kind === 'download' ? 'Có ảnh chưa tải được' : 'Đã dừng gửi prompt', message: error };
  const result = await sendToBg({ type: 'NOTIFY_RUN_ERROR', batchId, tabId: ctx?.tabId, error, kind });
  if (!result?.ok) globalThis.FlowNotice?.show(result?.notice || notice);
}
async function testWindowsNotification() {
  els.testNotification.disabled = true;
  els.notificationStatus.textContent = 'Đang gửi thông báo thử…';
  try {
    const result = await sendToBg({ type: 'NOTIFY_RUN_ERROR', batchId: crypto.randomUUID(), kind: 'test',
      error: 'auto_flow đã gửi thông báo ra màn hình máy tính. Khi hàng đợi dừng do lỗi, bạn sẽ nhận cảnh báo tại đây.' });
    if (result?.ok && !result.systemUnavailable) {
      els.notificationStatus.textContent = 'Đã gửi yêu cầu thông báo Windows. Nếu không thấy banner, bật thông báo cho Chrome và tắt Không làm phiền.';
    } else {
      els.notificationStatus.textContent = 'Không gửi được thông báo Windows. Kiểm tra quyền thông báo của Chrome/auto_flow.';
      globalThis.FlowNotice?.show(result?.notice || { key: crypto.randomUUID(), title: 'Chưa gửi được thông báo thử',
        message: 'Không kết nối được bộ thông báo. Tải lại tiện ích rồi thử lại.' });
    }
  } finally { els.testNotification.disabled = false; }
}
function lockSettings(locked) {
  [els.firstPrompt, els.prompts, els.folder, els.serial, els.serialStart, els.serialRandom, els.concurrency, els.delayMin, els.delayMax, els.loadTxt, els.txtFile]
    .filter(Boolean)
    .forEach(e => e.disabled = locked);
  if (!locked) syncSerialControls();
  els.start.disabled = locked;
  els.stop.disabled = !locked;
  els.rescan.disabled = !locked;
}
async function run() {
  if (running) return;
  running = true; lockSettings(true);
  globalThis.FlowNotice?.clear();
  const downloads = new Set();
  let ctx;
  try {
    const tab = await checkConnection();
    if (!running) return;
    if (!tab) { await notifyRunError(null, els.connText.textContent); return; }
    const list = parsePrompts();
    if (!list.length) throw new Error('Chưa có prompt nào.');
    const start = Number(els.firstPrompt.value || 1);
    if (!Number.isInteger(start) || start < 1 || start > list.length) {
      throw new Error(`Chọn số prompt bắt đầu từ 1 đến ${list.length} trong danh sách đầy đủ.`);
    }
    ctx = { offset: start - 1, serialStart: getSerialStart(), tabId: tab.id, batchId: crypto.randomUUID(), queue: new FlowQueue(list.slice(start - 1), els.concurrency.value) };
    currentRun = ctx;
    ctx.ownerPort = chrome.runtime.connect?.({ name: `auto-flow-run:${ctx.batchId}` });
    items = ctx.queue.items;
    for (const item of items) item.serial = start + item.id;
    renderQueue();
    const begun = await sendToTab(tab.id, { type: 'BATCH_START', batchId: ctx.batchId, network: true });
    if (!begun?.ok) throw new Error(begun?.error || 'Không khởi tạo được hàng đợi. Hãy F5 trang Flow.');
    if (!running) return;
    const bg = await sendToBg({ type: 'DEBUG_START', batchId: ctx.batchId, tabId: tab.id });
    if (!bg?.ok) throw new Error(bg?.error || 'Không khởi tạo được bộ gửi.');
    let nextSendAt = 0;
    while (running && !ctx.queue.complete) {
      const poll = await sendToBg({ type: 'DEBUG_POLL', batchId: ctx.batchId });
      if (!poll?.ok) throw new Error(poll?.error || 'Mất kết nối với Flow. Dừng gửi thêm.');
      for (const wait of poll.waiting || []) {
        const item = items[wait.id - ctx.offset];
        if (item && item.attempts === wait.attempt && item.status === 'generating') item.note = wait.reason;
      }
      for (const result of poll.results) {
        const item = items[result.id - ctx.offset];
        if (!item || result.attempt !== item.attempts || !['submitting', 'generating'].includes(item.status)) continue;
        if (result.status === 'uncertain') {
          ctx.queue.uncertain(item.id); item.error = result.error;
          void notifyRunError(ctx, result.error);
          setConn(false, result.error); continue;
        }
        if (result.status === 'error') {
          ctx.queue.finish(item.id, 'error'); item.error = result.error; continue;
        }
        if (result.status === 'done' && result.src && ctx.queue.finish(item.id, 'downloading')) {
          // Generation succeeds once. A download failure must never regenerate this image.
          const fileSerial = ctx.serialStart + item.serial - 1;
          const task = downloadImage(result.src, fileSerial, item.prompt, tab.id)
            .then(filename => { item.status = 'done'; item.filename = filename; })
            .catch(e => {
              item.status = 'error'; item.error = 'Ảnh đã tạo nhưng tải lỗi: ' + e.message;
              updateResumeFromErrors(ctx);
            })
            .finally(() => { downloads.delete(task); renderQueue(); });
          downloads.add(task);
        }
      }
      updateResumeFromErrors(ctx);
      renderQueue();
      if (poll.fatal) {
        ctx.stopError = poll.fatal;
        ctx.queue.stop();
        setConn(false, poll.fatal);
        void notifyRunError(ctx, poll.fatal);
      }
      if (!running) break;
      if (ctx.queue.halted) {
        // Keep listening for other requests already sent before the first failure.
        if (!(poll.waiting || []).some(job => job.bound)) break;
        await sleep(250);
        continue;
      }
      const item = Date.now() >= nextSendAt ? ctx.queue.reserve() : null;
      if (!item) { await sleep(250); continue; }
      renderQueue();
      const box = await sendToTab(tab.id, { type: 'PREPARE_JOB', batchId: ctx.batchId, id: item.serial - 1, attempt: item.attempts, prompt: item.prompt });
      if (!running) break;
      if (!box?.ok) {
        item.status = 'error'; item.error = box?.error || 'Không tìm thấy ô prompt.';
        throw new Error(item.error);
      }
      const typed = await sendToBg({ type: 'DEBUG_SUBMIT', batchId: ctx.batchId, tabId: tab.id, id: item.serial - 1, attempt: item.attempts, x: box.x, y: box.y, prompt: item.prompt });
      if (!running) break;
      if (!typed?.ok) {
        const state = await sendToBg({ type: 'DEBUG_POLL', batchId: ctx.batchId });
        if (state?.fatal) continue;
        ctx.queue.uncertain(item.id);
        throw new Error(typed?.error || 'Không xác nhận được thao tác gửi. Kiểm tra Flow và đóng DevTools F12.');
      }
      item.note = 'Đã thao tác gửi. Đang chờ Flow phát yêu cầu tạo ảnh (tối đa 100 giây).';
      renderQueue();
      const accepted = await sendToBg({ type: 'DEBUG_CONFIRM', batchId: ctx.batchId, id: item.serial - 1, attempt: item.attempts });
      if (!running) break;
      if (!accepted?.ok) {
        const state = await sendToBg({ type: 'DEBUG_POLL', batchId: ctx.batchId });
        if (state?.fatal) continue;
        ctx.queue.uncertain(item.id);
        throw new Error(accepted?.error || 'Không xác nhận được Flow đã nhận prompt.');
      }
      ctx.queue.accepted(item.id);
      nextSendAt = Date.now() + randDelay();
      renderQueue();
    }
    if (ctx.queue.complete) setConn(true, 'Đã tạo hết ảnh. Đang kiểm tra các file tải về…');
  } catch (e) {
    if (ctx) {
      ctx.stopError = e.message;
      ctx.queue.stop(); ctx.queue.active.forEach(i => { i.status = 'uncertain'; i.error ||= e.message; });
      updateResumeFromErrors(ctx);
    }
    setConn(false, e.message);
    if (running) await notifyRunError(ctx, e.message);
  } finally {
    if (ctx) {
      await sendToBg({ type: 'DEBUG_STOP', batchId: ctx.batchId });
      await sendToTab(ctx.tabId, { type: 'STOP', batchId: ctx.batchId });
      ctx.queue.active.forEach(i => { i.status = 'uncertain'; i.error ||= ctx.stopError || ''; });
      updateResumeFromErrors(ctx);
    }
    await Promise.allSettled([...downloads]);
    const failedDownloads = items.filter(i => i.generated && i.status === 'error');
    if (ctx && failedDownloads.length) {
      await notifyRunError(ctx, `${failedDownloads.length} ảnh đã tạo nhưng tải lỗi. ${failedDownloads[0].error}`, 'download');
    }
    if (ctx?.queue.complete && !ctx.queue.halted) {
      const errors = items.filter(i => i.status === 'error').length;
      setConn(!errors, errors ? `Có ${errors} mục lỗi. Xem chi tiết ở hàng đợi bên dưới.` : 'Đã tải xong và kiểm tra tên các file.');
    }
    ctx?.ownerPort?.disconnect();
    running = false; currentRun = null; lockSettings(false); renderQueue();
  }
}
async function stop() {
  running = false;
  els.stop.disabled = true;
  const ctx = currentRun;
  if (ctx) {
    ctx.queue.stop();
    await sendToBg({ type: 'DEBUG_STOP', batchId: ctx.batchId });
    await sendToTab(ctx.tabId, { type: 'STOP', batchId: ctx.batchId });
  }
  setConn(false, 'Đã dừng gửi. Tác vụ đã gửi vẫn có thể chạy trên Flow; đợi xong trước khi chạy lại.');
}

// ---------- Sự kiện ----------
els.prompts.addEventListener("input", () => {
  els.firstPrompt.value = "1";
  refreshCount();
  saveSettings();
});
[els.firstPrompt, els.folder, els.concurrency, els.delayMin, els.delayMax].forEach((el) =>
  el.addEventListener("change", saveSettings)
);
els.serial?.addEventListener("change", () => {
  syncSerialControls();
  saveSettings();
});
els.serialStart?.addEventListener("change", () => {
  els.serialStart.value = String(getSerialStart());
  saveSettings();
});
els.serialRandom?.addEventListener("click", () => {
  if (!els.serialStart || els.serialRandom.disabled) return;
  els.serialStart.value = String(Math.floor(100 + Math.random() * 900));
  saveSettings();
});
els.loadTxt.addEventListener("click", () => els.txtFile.click());
els.txtFile.addEventListener("change", (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const reader = new FileReader();
  reader.onload = () => {
    els.prompts.value = reader.result;
    els.firstPrompt.value = "1";
    refreshCount();
    saveSettings();
  };
  reader.readAsText(f);
});
els.start.addEventListener("click", run);
els.stop.addEventListener("click", stop);
els.testNotification.addEventListener('click', testWindowsNotification);
els.rescan.addEventListener('click', async () => {
  const ctx = currentRun;
  if (!running || !ctx) return;
  els.rescan.disabled = true;
  const result = await sendToBg({ type: 'DEBUG_POLL', batchId: ctx.batchId });
  if (!result?.ok) setConn(false, result?.error || 'Không kiểm tra được phản hồi Flow.');
  // The existing queue loop consumes results exactly once and starts downloads.
  els.rescan.disabled = !running;
});

// ---------- Giao diện & hiệu ứng Giáng sinh ----------
function contrastInk(hex) {
  const m = String(hex || "").match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return "#15342d";
  const r = parseInt(m[1], 16), g = parseInt(m[2], 16), b = parseInt(m[3], 16);
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq >= 150 ? "#15201e" : "#ffffff";
}
function stopSnow() {
  if (snowRaf !== null && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(snowRaf);
  }
  snowRaf = null;
  const ctx = els.snowCanvas?.getContext?.("2d");
  if (ctx && els.snowCanvas) ctx.clearRect(0, 0, els.snowCanvas.width || 0, els.snowCanvas.height || 0);
}
function startSnow() {
  if (snowRaf !== null || typeof requestAnimationFrame !== "function") return;
  const canvas = els.snowCanvas;
  const ctx = canvas?.getContext?.("2d");
  if (!canvas || !ctx) return;
  if (globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
  const resize = () => {
    canvas.width = globalThis.innerWidth || 360;
    canvas.height = globalThis.innerHeight || 700;
  };
  resize();
  if (!canvas.__snowResizeBound && globalThis.addEventListener) {
    canvas.__snowResizeBound = true;
    globalThis.addEventListener("resize", resize);
  }
  const count = 42;
  snowFlakes = Array.from({ length: count }, () => ({
    x: Math.random() * canvas.width,
    y: Math.random() * canvas.height,
    r: 1.2 + Math.random() * 2.4,
    vy: 0.45 + Math.random() * 0.95,
    phase: Math.random() * Math.PI * 2,
    drift: 0.25 + Math.random() * 0.55,
    alpha: 0.25 + Math.random() * 0.55,
  }));
  const step = () => {
    if (!appearance.christmasEffect) { stopSnow(); return; }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const f of snowFlakes) {
      f.y += f.vy;
      f.phase += 0.015;
      f.x += Math.sin(f.phase) * f.drift;
      if (f.y > canvas.height + 6) { f.y = -6; f.x = Math.random() * canvas.width; }
      if (f.x > canvas.width + 6) f.x = -6;
      else if (f.x < -6) f.x = canvas.width + 6;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 255, 255, ${f.alpha.toFixed(2)})`;
      ctx.fill();
    }
    snowRaf = requestAnimationFrame(step);
  };
  snowRaf = requestAnimationFrame(step);
}
function applyAppearance(next, persist = true) {
  if (next.theme && THEME_ACCENTS[next.theme]) appearance.theme = next.theme;
  if (typeof next.accentColor === "string") appearance.accentColor = next.accentColor;
  if (typeof next.christmasEffect === "boolean") appearance.christmasEffect = next.christmasEffect;

  const root = document.documentElement;
  if (root?.setAttribute) {
    root.setAttribute("data-theme", appearance.theme);
    root.setAttribute("data-xmas", appearance.christmasEffect ? "on" : "off");
  }
  if (root?.style?.setProperty) {
    if (/^#[0-9a-f]{6}$/i.test(appearance.accentColor)) {
      root.style.setProperty("--accent", appearance.accentColor);
      root.style.setProperty("--accent-ink", contrastInk(appearance.accentColor));
    } else {
      root.style.removeProperty?.("--accent");
      root.style.removeProperty?.("--accent-ink");
    }
  }
  const swatchMap = {
    default: els.themeDefault,
    christmas: els.themeChristmas,
    winter: els.themeWinter,
    violet: els.themeViolet,
    amber: els.themeAmber,
  };
  for (const [name, btn] of Object.entries(swatchMap)) {
    btn?.setAttribute?.("data-active", String(appearance.theme === name && !appearance.accentColor));
  }
  if (els.accentPicker) {
    els.accentPicker.value = /^#[0-9a-f]{6}$/i.test(appearance.accentColor)
      ? appearance.accentColor
      : (THEME_ACCENTS[appearance.theme] || "#79eed7");
  }
  if (els.xmasToggle) {
    els.xmasToggle.setAttribute?.("aria-pressed", String(appearance.christmasEffect));
    els.xmasToggle.textContent = appearance.christmasEffect ? "❄ Noel: Bật" : "❄ Noel";
  }
  if (appearance.christmasEffect) startSnow();
  else stopSnow();

  if (persist) {
    chrome.storage.local.set({
      theme: appearance.theme,
      accentColor: appearance.accentColor,
      christmasEffect: appearance.christmasEffect,
    });
  }
}

[
  ["default", els.themeDefault],
  ["christmas", els.themeChristmas],
  ["winter", els.themeWinter],
  ["violet", els.themeViolet],
  ["amber", els.themeAmber],
].forEach(([name, btn]) => {
  btn?.addEventListener("click", () => {
    const enableXmas = name === "christmas" ? true : appearance.christmasEffect;
    applyAppearance({ theme: name, accentColor: "", christmasEffect: enableXmas }, true);
  });
});
els.accentPicker?.addEventListener("input", (e) => {
  applyAppearance({ accentColor: e.target.value }, true);
});
els.xmasToggle?.addEventListener("click", () => {
  applyAppearance({ christmasEffect: !appearance.christmasEffect }, true);
});

// ---------- Kiểm tra cập nhật phần mềm ----------
function formatReleaseDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function renderUpdateBanner(info, manual = false) {
  latestUpdate = info?.hasUpdate ? info : null;
  if (!els.updateBanner) return;
  if (!info?.hasUpdate || (!manual && info.dismissed)) {
    els.updateBanner.style.display = "none";
    return;
  }
  els.updateVersion.textContent = `v${info.currentVersion} → v${info.latestVersion}`;
  els.updateDate.textContent = formatReleaseDate(info.publishedAt);
  els.updateTitle.textContent = info.title || `Phiên bản v${info.latestVersion}`;
  els.updateNotes.innerHTML = "";
  (info.highlights || []).forEach((line) => {
    const li = document.createElement("li");
    li.textContent = line;
    els.updateNotes.appendChild(li);
  });
  els.updateBanner.style.display = "block";
}
async function checkForUpdates(manual = false) {
  if (!els.checkUpdate) return;
  if (manual) {
    els.checkUpdate.disabled = true;
    els.updateStatus.textContent = "Đang kiểm tra bản cập nhật trên GitHub…";
    els.updateStatus.style.display = "block";
  }
  try {
    const resp = await sendToBg({ type: "CHECK_UPDATE", force: manual });
    if (!resp?.ok) {
      if (manual) {
        els.updateStatus.textContent = `Không kiểm tra được cập nhật: ${resp?.error || "lỗi mạng"}.`;
        els.updateStatus.style.display = "block";
      }
      return;
    }
    renderUpdateBanner(resp, manual);
    if (manual) {
      els.updateStatus.textContent = resp.hasUpdate
        ? `Đã phát hiện bản mới v${resp.latestVersion}.`
        : `Bạn đang dùng phiên bản mới nhất (v${resp.currentVersion}).`;
      els.updateStatus.style.display = "block";
    } else if (els.updateStatus) {
      els.updateStatus.style.display = "none";
    }
  } finally {
    if (manual) els.checkUpdate.disabled = false;
  }
}
function openExternalUrl(url) {
  if (!url) return;
  if (chrome.tabs?.create) chrome.tabs.create({ url });
  else globalThis.open?.(url, "_blank", "noopener");
}

els.checkUpdate?.addEventListener("click", () => checkForUpdates(true));
els.updateDownload?.addEventListener("click", () => {
  if (latestUpdate) openExternalUrl(latestUpdate.downloadUrl || latestUpdate.releaseUrl);
});
els.updateReleaseNotes?.addEventListener("click", () => {
  if (latestUpdate) openExternalUrl(latestUpdate.releaseUrl);
});
els.updateDismiss?.addEventListener("click", async () => {
  if (!latestUpdate) return;
  const version = latestUpdate.latestVersion;
  els.updateBanner.style.display = "none";
  await sendToBg({ type: "DISMISS_UPDATE", version });
});

// ---------- Khởi động ----------
loadSettings();
checkConnection();
checkForUpdates(false);
// Do not overwrite actionable queue errors with periodic connection pings.
// checkConnection runs on load and before each batch.
// // tự kiểm tra kết nối mỗi 5s
