// Shared, isolated notification UI for the Flow page and panel fallback.
(() => {
  if (globalThis.FlowNotice) return;
  let host;
  const seen = new Set();
  function clear() { host?.remove(); host = null; }
  function show(notice) {
    if (!notice?.message) return false;
    const key = String(notice.key || notice.message);
    if (seen.has(key)) return true;
    clear();
    host = document.createElement('div');
    host.id = 'auto-flow-notice';
    host.style.cssText = 'all:initial!important;position:fixed!important;right:16px!important;bottom:20px!important;width:min(390px,calc(100vw - 32px))!important;z-index:2147483647!important;display:block!important;';
    const root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      :host { color-scheme: dark; }
      * { box-sizing: border-box; }
      .notice { position:relative; padding:20px; border:1px solid #675043;
        border-top:3px solid #ffad70; border-radius:14px; background:#202329; color:#f5f6f7;
        box-shadow:0 12px 40px #0007; font:14px/1.55 system-ui, sans-serif;
        max-height:calc(100vh - 48px); overflow:auto; text-align:left; overflow-wrap:anywhere; }
      .brand { color:#ffba87; font-size:11px; font-weight:700; letter-spacing:1.5px; padding-right:30px; }
      h2 { margin:9px 28px 9px 0; font-size:18px; line-height:1.35; }
      p { margin:0; white-space:pre-wrap; }
      .hint { margin-top:14px; padding-top:12px; border-top:1px solid #41454d; color:#bec6d2; font-size:12px; }
      button { position:absolute; right:10px; top:10px; width:32px; height:32px;
        border:0; border-radius:7px; background:transparent; color:#c7cdd6; font:24px/1 system-ui; cursor:pointer; }
      button:hover { background:#373b44; color:white; }
      button:focus-visible { outline:2px solid #ffba87; outline-offset:2px; }
    `;
    const box = document.createElement('section');
    box.className = 'notice';
    box.setAttribute('role', 'alert');
    box.setAttribute('aria-atomic', 'true');
    const brand = document.createElement('div'); brand.className = 'brand'; brand.textContent = 'AUTO_FLOW · THÔNG BÁO';
    const title = document.createElement('h2'); title.textContent = notice.title || 'Đã dừng gửi prompt';
    const message = document.createElement('p'); message.textContent = String(notice.message).slice(0, 1400);
    const hint = document.createElement('p'); hint.className = 'hint';
    hint.textContent = notice.hint || 'Kiểm tra ảnh và tác vụ trên Flow trước khi chạy tiếp. Các yêu cầu đã gửi vẫn có thể đang tạo ảnh.';
    const close = document.createElement('button'); close.type = 'button'; close.textContent = '×';
    close.setAttribute('aria-label', 'Đóng thông báo'); close.addEventListener('click', clear);
    box.append(brand, title, message, hint, close); root.append(style, box);
    (document.body || document.documentElement).append(host);
    seen.add(key);
    if (seen.size > 100) seen.delete(seen.values().next().value);
    return true;
  }
  globalThis.FlowNotice = { show, clear };
})();
