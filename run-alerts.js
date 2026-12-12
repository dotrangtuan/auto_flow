// A fatal error is announced once per run, even if both worker and panel see it.
const runAlerts = new Map();
async function deliverRunAlert(msg) {
  const kind = ['download', 'test'].includes(msg.kind) ? msg.kind : 'stopped';
  const notice = {
    key: `${msg.batchId}:${kind}`,
    title: kind === 'test' ? 'Thông báo thử trên máy tính' : kind === 'download' ? 'Có ảnh chưa tải được' : 'Đã dừng gửi prompt',
    message: String(msg.error || 'Không thể tiếp tục hàng đợi.').slice(0, 1400),
    hint: kind === 'test' ? 'Đây chỉ là thông báo thử; không gửi prompt hoặc tạo ảnh.' : kind === 'download'
      ? 'Kiểm tra Downloads và lưu ảnh từ Flow. Không cần tạo lại các ảnh đã có.'
      : 'Kiểm tra ảnh và tác vụ trên Flow trước khi chạy tiếp. Các yêu cầu đã gửi vẫn có thể đang tạo ảnh.',
  };
  if (runAlerts.has(notice.key)) return runAlerts.get(notice.key);
  const task = (async () => {
    // Always request a desktop notification, regardless of Flow tab visibility.
    // Never wait for a content-script response before notifying the operating system.
    try {
      if (await chrome.notifications.getPermissionLevel() !== 'granted') throw new Error('Notification permission denied');
      await chrome.notifications.create(`auto-flow-${notice.key}`.slice(0, 490), {
        type: 'basic', iconUrl: 'icons/icon128.png', title: `auto_flow — ${notice.title}`,
        message: `${notice.message}\n${notice.hint}`.slice(0, 1800), requireInteraction: true, priority: 2,
      });
      return { ok: true, surface: 'system' };
    } catch (_) {
      const fallback = { ...notice,
        message: `Không gửi được thông báo hệ thống. Hãy kiểm tra quyền thông báo của Chrome/auto_flow.\n\n${notice.message}` };
      if (Number.isInteger(msg.tabId)) {
        try {
          const result = await chrome.tabs.sendMessage(msg.tabId, { type: 'FLOW_RUN_NOTICE', notice: fallback });
          if (result?.ok) return { ok: true, surface: 'page', systemUnavailable: true, notice: fallback };
        } catch (_) { /* Keep the reason available for the panel fallback. */ }
      }
      return { ok: false, systemUnavailable: true, notice: fallback };
    }
  })();
  runAlerts.set(notice.key, task);
  if (runAlerts.size > 100) runAlerts.delete(runAlerts.keys().next().value);
  return task;
}
chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (msg?.type !== 'NOTIFY_RUN_ERROR') return;
  deliverRunAlert(msg).then(respond, () => respond({ ok: false }));
  return true;
});
