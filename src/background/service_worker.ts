/**
 * AdShredder - Background Service Worker
 * Manages DNR rulesets, right-click context menus, local Report Collector queue,
 * serialized stats persistence, tab badges, and whitelist state.
 */

import { DNRManager } from './dnr_manager';
import type { CollectedReportItem } from '../content/cosmetic_engine';

interface PendingDeltas {
  ads: number;
  popups: number;
  elements: number;
}

const MENU_ROOT_ID = 'adshredder-root';
const MENU_SHRED_TARGET_ID = 'adshredder-shred-target';
const MENU_COLLECT_REPORT_ID = 'adshredder-collect-report';
const MENU_OPEN_PICKER_ID = 'adshredder-open-picker';
const MAX_COLLECTED_REPORTS = 50;

const pendingDeltas: PendingDeltas = { ads: 0, popups: 0, elements: 0 };
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushInFlight: Promise<void> = Promise.resolve();

function queueStatIncrement(field: keyof PendingDeltas, amount: number = 1) {
  pendingDeltas[field] += amount;
  if (flushTimer !== null) return;

  flushTimer = setTimeout(() => {
    flushTimer = null;
    const batch = { ...pendingDeltas };
    pendingDeltas.ads = 0;
    pendingDeltas.popups = 0;
    pendingDeltas.elements = 0;

    flushInFlight = flushInFlight.then(async () => {
      if (batch.ads === 0 && batch.popups === 0 && batch.elements === 0) return;
      const current = await chrome.storage.local.get([
        'stats_total_ads',
        'stats_total_popups',
        'stats_total_elements'
      ]);
      const updates: Record<string, number> = {};
      const adsNow = typeof current.stats_total_ads === 'number' ? current.stats_total_ads : 0;
      const popupsNow = typeof current.stats_total_popups === 'number' ? current.stats_total_popups : 0;
      const elementsNow = typeof current.stats_total_elements === 'number' ? current.stats_total_elements : 0;
      if (batch.ads > 0) updates.stats_total_ads = adsNow + batch.ads;
      if (batch.popups > 0) updates.stats_total_popups = popupsNow + batch.popups;
      if (batch.elements > 0) updates.stats_total_elements = elementsNow + batch.elements;
      await chrome.storage.local.set(updates);
    }).catch((err) => {
      console.error('[AdShredder] Failed to flush stats:', err);
    });
  }, 250);
}

function registerContextMenus() {
  if (!chrome.contextMenus) return;
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_ROOT_ID,
      title: 'AdShredder by Mojo',
      contexts: ['all']
    });
    chrome.contextMenus.create({
      id: MENU_SHRED_TARGET_ID,
      parentId: MENU_ROOT_ID,
      title: '⚡ Shred this element',
      contexts: ['all']
    });
    chrome.contextMenus.create({
      id: MENU_COLLECT_REPORT_ID,
      parentId: MENU_ROOT_ID,
      title: '🚩 Add element to Report Queue',
      contexts: ['all']
    });
    chrome.contextMenus.create({
      id: MENU_OPEN_PICKER_ID,
      parentId: MENU_ROOT_ID,
      title: '🎯 Open visual Element Picker',
      contexts: ['all']
    });
  });
}

async function initializeState() {
  registerContextMenus();

  const data = await chrome.storage.local.get([
    'master_enabled',
    'stats_total_ads',
    'stats_total_popups',
    'stats_total_elements',
    'whitelisted_domains',
    'collected_reports'
  ]);

  const masterEnabled: boolean = typeof data.master_enabled === 'boolean' ? data.master_enabled : true;
  const whitelistedDomains: string[] = Array.isArray(data.whitelisted_domains)
    ? data.whitelisted_domains.filter((d): d is string => typeof d === 'string')
    : [];
  const collectedReports: CollectedReportItem[] = Array.isArray(data.collected_reports)
    ? (data.collected_reports as CollectedReportItem[])
    : [];

  await chrome.storage.local.set({
    master_enabled: masterEnabled,
    stats_total_ads: typeof data.stats_total_ads === 'number' ? data.stats_total_ads : 0,
    stats_total_popups: typeof data.stats_total_popups === 'number' ? data.stats_total_popups : 0,
    stats_total_elements: typeof data.stats_total_elements === 'number' ? data.stats_total_elements : 0,
    whitelisted_domains: whitelistedDomains,
    collected_reports: collectedReports
  });

  await DNRManager.init(masterEnabled, whitelistedDomains);
  await updateGlobalBadge(masterEnabled);
}

async function updateGlobalBadge(masterEnabled?: boolean) {
  let enabled: boolean;
  if (typeof masterEnabled === 'boolean') {
    enabled = masterEnabled;
  } else {
    const data = await chrome.storage.local.get(['master_enabled']);
    enabled = typeof data.master_enabled === 'boolean' ? data.master_enabled : true;
  }

  if (!enabled) {
    chrome.action.setBadgeText({ text: 'OFF' });
    chrome.action.setBadgeBackgroundColor({ color: '#6b7280' });
  } else {
    chrome.action.setBadgeText({ text: '' });
    chrome.action.setBadgeBackgroundColor({ color: '#06b6d4' });
  }
}

async function updateTabBadge(tabId: number, url?: string) {
  const data = await chrome.storage.local.get(['master_enabled', 'whitelisted_domains']);
  const masterEnabled = typeof data.master_enabled === 'boolean' ? data.master_enabled : true;
  if (!masterEnabled) return;

  const list: string[] = Array.isArray(data.whitelisted_domains)
    ? data.whitelisted_domains.filter((d): d is string => typeof d === 'string')
    : [];
  let host = '';
  if (url) {
    try {
      host = new URL(url).hostname.toLowerCase();
    } catch {}
  }

  if (host && list.includes(host)) {
    chrome.action.setBadgeText({ tabId, text: 'OFF' }).catch(() => {});
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#f59e0b' }).catch(() => {});
  } else {
    chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {});
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#06b6d4' }).catch(() => {});
  }
}

chrome.runtime.onInstalled.addListener(() => {
  initializeState().catch((err) => console.error('[AdShredder] Init error:', err));
});

chrome.runtime.onStartup.addListener(() => {
  initializeState().catch((err) => console.error('[AdShredder] Startup error:', err));
});

if (chrome.contextMenus) {
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (!tab || tab.id === undefined) return;
    const frameUrl = info.frameId && info.frameId > 0 ? info.frameUrl : undefined;

    if (info.menuItemId === MENU_SHRED_TARGET_ID) {
      chrome.tabs
        .sendMessage(tab.id, { type: 'SHRED_RIGHT_CLICKED_ELEMENT', frameUrl }, { frameId: 0 })
        .catch(() => {});
    } else if (info.menuItemId === MENU_COLLECT_REPORT_ID) {
      chrome.tabs
        .sendMessage(tab.id, { type: 'COLLECT_RIGHT_CLICKED_ELEMENT', frameUrl }, { frameId: 0 })
        .catch(() => {});
    } else if (info.menuItemId === MENU_OPEN_PICKER_ID) {
      chrome.tabs
        .sendMessage(tab.id, { type: 'START_ELEMENT_PICKER' }, { frameId: 0 })
        .catch(() => {});
    }
  });
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'loading' || changeInfo.url) {
    updateTabBadge(tabId, changeInfo.url || tab.url).catch(() => {});
  }
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    await updateTabBadge(tabId, tab.url);
  } catch {}
});

if (chrome.declarativeNetRequest && chrome.declarativeNetRequest.onRuleMatchedDebug) {
  chrome.declarativeNetRequest.onRuleMatchedDebug.addListener((info) => {
    if (info.rule.ruleId < 100000) {
      queueStatIncrement('ads', 1);
    }
  });
}

// Central Message Dispatcher
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    if (message.type === 'POPUP_BLOCKED_STAT') {
      queueStatIncrement('popups', 1);
      sendResponse({ success: true });
      return;
    }

    if (message.type === 'ELEMENT_SHREDDED_STAT') {
      queueStatIncrement('elements', 1);
      sendResponse({ success: true });
      return;
    }

    if (message.type === 'ADD_REPORT_ITEM') {
      const item = message.item as CollectedReportItem | undefined;
      if (!item || !item.domain || !item.selector) {
        sendResponse({ success: false });
        return;
      }
      const data = await chrome.storage.local.get(['collected_reports']);
      const list: CollectedReportItem[] = Array.isArray(data.collected_reports)
        ? (data.collected_reports as CollectedReportItem[])
        : [];

      const duplicate = list.some(
        (existing) => existing.domain === item.domain && existing.selector === item.selector
      );
      if (!duplicate) {
        list.unshift(item);
        if (list.length > MAX_COLLECTED_REPORTS) {
          list.length = MAX_COLLECTED_REPORTS;
        }
        await chrome.storage.local.set({ collected_reports: list });
      }
      sendResponse({ success: true, count: list.length, duplicate });
      return;
    }

    if (message.type === 'REMOVE_REPORT_ITEM') {
      const id = typeof message.id === 'string' ? message.id : '';
      const data = await chrome.storage.local.get(['collected_reports']);
      const list: CollectedReportItem[] = Array.isArray(data.collected_reports)
        ? (data.collected_reports as CollectedReportItem[])
        : [];
      const updated = list.filter((x) => x.id !== id);
      await chrome.storage.local.set({ collected_reports: updated });
      sendResponse({ success: true, count: updated.length, items: updated });
      return;
    }

    if (message.type === 'CLEAR_REPORT_QUEUE') {
      await chrome.storage.local.set({ collected_reports: [] });
      sendResponse({ success: true, count: 0 });
      return;
    }

    if (message.type === 'TOGGLE_MASTER') {
      const enabled = Boolean(message.enabled);
      await chrome.storage.local.set({ master_enabled: enabled });
      await DNRManager.setMasterEnabled(enabled);
      await updateGlobalBadge(enabled);
      sendResponse({ success: true, enabled });
      return;
    }

    if (message.type === 'TOGGLE_DOMAIN_WHITELIST' || message.type === 'REMOVE_WHITELIST_DOMAIN') {
      const domain = typeof message.domain === 'string' ? message.domain.trim().toLowerCase() : '';
      if (!domain) {
        sendResponse({ success: false });
        return;
      }

      const data = await chrome.storage.local.get(['whitelisted_domains']);
      let list: string[] = Array.isArray(data.whitelisted_domains)
        ? data.whitelisted_domains.filter((d): d is string => typeof d === 'string')
        : [];

      let isWhitelisted = false;
      if (message.type === 'REMOVE_WHITELIST_DOMAIN' || list.includes(domain)) {
        list = list.filter((d) => d !== domain);
        isWhitelisted = false;
      } else {
        list.push(domain);
        isWhitelisted = true;
      }

      await chrome.storage.local.set({
        whitelisted_domains: list,
        [`whitelist_${domain}`]: isWhitelisted
      });
      await DNRManager.syncWhitelist(list);

      try {
        const tabs = await chrome.tabs.query({});
        for (const t of tabs) {
          if (t.id && t.url) {
            await updateTabBadge(t.id, t.url);
          }
        }
      } catch {}

      sendResponse({ success: true, isWhitelisted, list });
      return;
    }

    if (message.type === 'GET_TAB_BLOCKED_COUNT') {
      const tabId = typeof message.tabId === 'number' ? message.tabId : undefined;
      let tabCount = 0;
      if (tabId !== undefined && chrome.declarativeNetRequest?.getMatchedRules) {
        try {
          const res = await chrome.declarativeNetRequest.getMatchedRules({ tabId });
          tabCount = res.rulesMatchedInfo.filter((r) => r.rule.ruleId < 100000).length;
        } catch {
          tabCount = 0;
        }
      }
      sendResponse({ success: true, tabCount });
      return;
    }

    if (message.type === 'GET_ALL_STATS') {
      await flushInFlight;
      const data = await chrome.storage.local.get([
        'master_enabled',
        'stats_total_ads',
        'stats_total_popups',
        'stats_total_elements',
        'whitelisted_domains',
        'collected_reports'
      ]);
      sendResponse(data);
      return;
    }
  })().catch((err) => {
    console.error('[AdShredder] Message handler error:', err);
    sendResponse({ success: false });
  });

  return true;
});
