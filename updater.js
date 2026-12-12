/* SPDX-License-Identifier: AGPL-3.0-only
 * Software update checker using GitHub Releases API (SemVer + cached polling).
 */
(() => {
  const REPO = 'dotrangtuan/auto_flow';
  const LATEST_RELEASE_API = `https://api.github.com/repos/${REPO}/releases/latest`;
  const RELEASES_PAGE = `https://github.com/${REPO}/releases`;
  const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours
  const ALARM_NAME = 'auto-flow-update-check';
  const STORAGE_KEYS = {
    state: 'updateState',
    dismissed: 'dismissedUpdateVersion',
    notified: 'notifiedUpdateVersion',
  };

  function parseSemver(raw) {
    const clean = String(raw || '').trim().replace(/^v/i, '');
    const m = clean.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
    if (!m) return null;
    return {
      major: Number(m[1]),
      minor: Number(m[2]),
      patch: Number(m[3]),
      prerelease: m[4] || '',
      normalized: `${Number(m[1])}.${Number(m[2])}.${Number(m[3])}${m[4] ? '-' + m[4] : ''}`,
    };
  }

  function compareSemver(a, b) {
    const pa = parseSemver(a);
    const pb = parseSemver(b);
    if (!pa || !pb) return 0;
    for (const part of ['major', 'minor', 'patch']) {
      if (pa[part] !== pb[part]) return pa[part] > pb[part] ? 1 : -1;
    }
    if (pa.prerelease === pb.prerelease) return 0;
    if (!pa.prerelease) return 1;
    if (!pb.prerelease) return -1;
    return pa.prerelease > pb.prerelease ? 1 : -1;
  }

  function extractHighlights(body, maxItems = 5) {
    const lines = String(body || '').replace(/\r\n/g, '\n').split('\n');
    const items = [];
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#') || /^[-*_]{3,}$/.test(line)) continue;
      const bullet = line.match(/^(?:[-*+•]|\d+\.)\s+(.*)$/);
      const text = (bullet ? bullet[1] : line)
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/[`*_~]/g, '')
        .trim();
      if (!text) continue;
      items.push(text.slice(0, 180));
      if (items.length >= maxItems) break;
    }
    return items;
  }

  function isSafeGithubUrl(raw) {
    try {
      const u = new URL(raw);
      return u.protocol === 'https:' && ['github.com', 'api.github.com', 'objects.githubusercontent.com'].includes(u.hostname);
    } catch (_) {
      return false;
    }
  }

  function parseRelease(release, currentVersion, now = Date.now()) {
    if (!release || typeof release !== 'object' || release.draft || release.prerelease) return null;
    const latest = parseSemver(release.tag_name || release.name);
    const current = parseSemver(currentVersion);
    if (!latest || !current) return null;

    const zipAsset = Array.isArray(release.assets)
      ? release.assets.find(a => typeof a?.name === 'string' && a.name.toLowerCase().endsWith('.zip') && isSafeGithubUrl(a.browser_download_url))
      : null;
    const releaseUrl = isSafeGithubUrl(release.html_url) ? release.html_url : RELEASES_PAGE;
    const downloadUrl = zipAsset ? zipAsset.browser_download_url : releaseUrl;
    const hasUpdate = compareSemver(latest.normalized, current.normalized) > 0;

    return {
      repo: REPO,
      channel: 'stable',
      currentVersion: current.normalized,
      latestVersion: latest.normalized,
      hasUpdate,
      title: String(release.name || `v${latest.normalized}`).trim().slice(0, 120),
      publishedAt: typeof release.published_at === 'string' ? release.published_at : '',
      releaseUrl,
      downloadUrl,
      hasDirectZip: !!zipAsset,
      assetName: zipAsset ? zipAsset.name : '',
      highlights: extractHighlights(release.body),
      checkedAt: now,
    };
  }

  function currentVersion() {
    return chrome.runtime.getManifest?.()?.version || '0.0.0';
  }

  async function setBadge(hasVisibleUpdate) {
    if (!chrome.action?.setBadgeText) return;
    try {
      await chrome.action.setBadgeText({ text: hasVisibleUpdate ? 'NEW' : '' });
      if (hasVisibleUpdate && chrome.action.setBadgeBackgroundColor) {
        await chrome.action.setBadgeBackgroundColor({ color: '#0f766e' });
      }
    } catch (_) {}
  }

  async function notifyNewRelease(info) {
    if (!info?.hasUpdate || !chrome.notifications?.create) return false;
    try {
      if (await chrome.notifications.getPermissionLevel() !== 'granted') return false;
      const summary = info.highlights[0] || 'Có bản sửa lỗi và cải thiện mới cho auto_flow.';
      await chrome.notifications.create(`auto-flow-update-${info.latestVersion}`, {
        type: 'basic',
        iconUrl: 'icons/icon128.png',
        title: `auto_flow — Bản cập nhật mới v${info.latestVersion}`,
        message: `Phiên bản hiện tại: v${info.currentVersion} → Mới nhất: v${info.latestVersion}\n${summary}\nBấm để mở trang tải bản cập nhật.`,
        priority: 1,
      });
      return true;
    } catch (_) {
      return false;
    }
  }

  async function checkForUpdates({ force = false } = {}) {
    const version = currentVersion();
    const stored = chrome.storage?.local ? await chrome.storage.local.get(Object.values(STORAGE_KEYS)) : {};
    const cached = stored[STORAGE_KEYS.state];
    const dismissedVersion = stored[STORAGE_KEYS.dismissed] || '';
    const notifiedVersion = stored[STORAGE_KEYS.notified] || '';

    if (!force && cached && cached.currentVersion === version && (Date.now() - (cached.checkedAt || 0)) < CHECK_INTERVAL_MS) {
      const dismissed = !!cached.hasUpdate && dismissedVersion === cached.latestVersion;
      await setBadge(cached.hasUpdate && !dismissed);
      return { ok: true, cached: true, ...cached, dismissed };
    }

    if (typeof fetch !== 'function') {
      return { ok: false, error: 'Trình duyệt không hỗ trợ kiểm tra cập nhật.' };
    }

    const res = await fetch(LATEST_RELEASE_API, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
    });
    if (res.status === 404) {
      return {
        ok: true,
        repo: REPO,
        channel: 'stable',
        currentVersion: version,
        latestVersion: version,
        hasUpdate: false,
        dismissed: false,
        releaseUrl: RELEASES_PAGE,
        downloadUrl: RELEASES_PAGE,
        highlights: [],
        checkedAt: Date.now(),
      };
    }
    if (!res.ok) {
      throw new Error(`GitHub phản hồi HTTP ${res.status}.`);
    }

    const data = await res.json();
    const info = parseRelease(data, version, Date.now());
    if (!info) {
      throw new Error('Không đọc được thông tin phiên bản từ GitHub Release.');
    }

    const dismissed = info.hasUpdate && dismissedVersion === info.latestVersion;
    const toSave = { [STORAGE_KEYS.state]: info };

    if (info.hasUpdate && !dismissed && notifiedVersion !== info.latestVersion) {
      const sent = await notifyNewRelease(info);
      if (sent) toSave[STORAGE_KEYS.notified] = info.latestVersion;
    }
    if (chrome.storage?.local) {
      await chrome.storage.local.set(toSave);
    }
    await setBadge(info.hasUpdate && !dismissed);
    return { ok: true, cached: false, ...info, dismissed };
  }

  async function dismissUpdate(version) {
    const clean = parseSemver(version)?.normalized;
    if (!clean) return { ok: false, error: 'Phiên bản không hợp lệ.' };
    if (chrome.storage?.local) {
      await chrome.storage.local.set({ [STORAGE_KEYS.dismissed]: clean });
    }
    await setBadge(false);
    return { ok: true, dismissedVersion: clean };
  }

  function scheduleUpdateChecks() {
    chrome.alarms?.create?.(ALARM_NAME, { periodInMinutes: 360 });
  }

  if (typeof chrome !== 'undefined' && chrome.runtime) {
    chrome.runtime.onInstalled?.addListener(() => {
      scheduleUpdateChecks();
      checkForUpdates({ force: false }).catch(() => {});
    });
    chrome.runtime.onStartup?.addListener(() => {
      scheduleUpdateChecks();
      checkForUpdates({ force: false }).catch(() => {});
    });
    chrome.alarms?.onAlarm?.addListener(alarm => {
      if (alarm?.name === ALARM_NAME) {
        checkForUpdates({ force: true }).catch(() => {});
      }
    });
    chrome.notifications?.onClicked?.addListener(id => {
      if (!String(id || '').startsWith('auto-flow-update-')) return;
      chrome.storage?.local?.get(STORAGE_KEYS.state).then(s => {
        const url = s?.[STORAGE_KEYS.state]?.releaseUrl || RELEASES_PAGE;
        if (isSafeGithubUrl(url)) chrome.tabs?.create?.({ url });
      }).catch(() => {});
      chrome.notifications?.clear?.(id);
    });
    chrome.runtime.onMessage?.addListener((msg, sender, sendResponse) => {
      if (msg?.type === 'CHECK_UPDATE') {
        checkForUpdates({ force: !!msg.force })
          .then(sendResponse)
          .catch(e => sendResponse({ ok: false, error: String(e?.message || e) }));
        return true;
      }
      if (msg?.type === 'DISMISS_UPDATE') {
        dismissUpdate(msg.version)
          .then(sendResponse)
          .catch(e => sendResponse({ ok: false, error: String(e?.message || e) }));
        return true;
      }
    });
  }

  const api = {
    REPO,
    LATEST_RELEASE_API,
    RELEASES_PAGE,
    parseSemver,
    compareSemver,
    extractHighlights,
    parseRelease,
    checkForUpdates,
    dismissUpdate,
  };
  globalThis.FlowUpdater = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
