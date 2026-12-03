/**
 * AdShredder - Cosmetic Engine (world: "ISOLATED", all_frames: true)
 * Manages declarative cosmetic.css toggle state, injects high-specificity user rules
 * with reversible inline-!important enforcement, tracks right-clicked targets (incl. iframes
 * & Shadow DOM) for instant Shred / Report Queue collection, and relays popup telemetry.
 */

import { ElementPicker, generateOptimalSelector } from './element_picker';

export interface CollectedReportItem {
  id: string;
  domain: string;
  pagePath: string;
  selector: string;
  tag: string;
  elementId: string;
  classes: string;
  parentChain: string[];
  iframeSrcHost: string;
  size: string;
  inShadowDom: boolean;
  collectedAt: string;
}

(function () {
  const isTopFrame = window === window.top;
  const hostname = (window.location.hostname || '').toLowerCase();

  let parentHostname = '';
  if (!isTopFrame && document.referrer) {
    try {
      parentHostname = new URL(document.referrer).hostname.toLowerCase();
    } catch {}
  }

  const storageKey = `custom_rules_${hostname}`;
  const whitelistKey = `whitelist_${hostname}`;
  const parentWhitelistKey = parentHostname && parentHostname !== hostname ? `whitelist_${parentHostname}` : '';

  let customSelectors: string[] = [];
  let pickerInstance: ElementPicker | null = null;
  let styleTag: HTMLStyleElement | null = null;
  let headObserver: MutationObserver | null = null;
  let customEnforceTimer: ReturnType<typeof setTimeout> | null = null;

  // Store original inline display styles for elements forced hidden by custom rules (so Undo works 100%)
  const savedInlineStyles = new WeakMap<HTMLElement, { display: string; priority: string }>();

  // Track last right-clicked element & coordinates for instant context-menu Shred / Collect
  let lastRightClickedElement: HTMLElement | null = null;
  let lastRightClickInShadow = false;
  let lastRightClickPoint: { x: number; y: number } | null = null;

  if (isTopFrame) {
    window.addEventListener(
      'contextmenu',
      (e: MouseEvent) => {
        lastRightClickPoint = { x: e.clientX, y: e.clientY };
        const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
        const rawTarget = e.target as HTMLElement | null;
        const innerTarget = path.length > 0 && path[0] instanceof HTMLElement ? (path[0] as HTMLElement) : rawTarget;

        // Check if right-clicked inside an open Shadow DOM; use light-DOM host so CSS selectors work reliably
        lastRightClickInShadow = Boolean(innerTarget && rawTarget && innerTarget !== rawTarget);
        lastRightClickedElement = rawTarget instanceof HTMLElement ? rawTarget : null;
      },
      { capture: true, passive: true }
    );
  }

  function showPageToast(message: string) {
    if (!isTopFrame || !document.documentElement) return;
    const existing = document.getElementById('adshredder-toast-root');
    if (existing) existing.remove();

    const host = document.createElement('div');
    host.id = 'adshredder-toast-root';
    host.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:2147483647;pointer-events:none;';
    const shadow = host.attachShadow({ mode: 'closed' });

    const style = document.createElement('style');
    style.textContent = `
      .toast {
        background: #0f172a;
        color: #f8fafc;
        border: 1px solid #06b6d4;
        border-radius: 10px;
        padding: 10px 14px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 12px;
        font-weight: 600;
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.65);
        display: flex;
        align-items: center;
        gap: 8px;
        opacity: 0;
        transform: translateY(8px);
        transition: opacity 0.18s ease, transform 0.18s ease;
        max-width: 340px;
      }
      .toast.visible { opacity: 1; transform: translateY(0); }
    `;
    const box = document.createElement('div');
    box.className = 'toast';
    box.textContent = message;

    shadow.appendChild(style);
    shadow.appendChild(box);
    document.documentElement.appendChild(host);

    requestAnimationFrame(() => box.classList.add('visible'));
    setTimeout(() => {
      box.classList.remove('visible');
      setTimeout(() => host.remove(), 220);
    }, 3200);
  }

  function ensureCustomStyleTag(): HTMLStyleElement {
    if (!styleTag || !document.contains(styleTag)) {
      styleTag = document.getElementById('adshredder-custom-styles') as HTMLStyleElement;
      if (!styleTag) {
        styleTag = document.createElement('style');
        styleTag.id = 'adshredder-custom-styles';
        (document.head || document.documentElement)?.appendChild(styleTag);
      }
    }
    return styleTag;
  }

  function ensureHeadObserver() {
    if (headObserver || customSelectors.length === 0) return;
    const target = document.head || document.documentElement;
    if (!target) return;
    headObserver = new MutationObserver(() => {
      if (
        customSelectors.length > 0 &&
        !document.documentElement?.hasAttribute('data-adshredder-off') &&
        !document.getElementById('adshredder-custom-styles')
      ) {
        applyCustomRules();
      }
    });
    headObserver.observe(target, { childList: true });
  }

  function restoreCustomHiddenElements() {
    document.querySelectorAll<HTMLElement>('[data-adshredder-custom-hidden]').forEach((el) => {
      const saved = savedInlineStyles.get(el);
      if (saved && saved.display) {
        el.style.setProperty('display', saved.display, saved.priority);
      } else {
        el.style.removeProperty('display');
      }
      el.removeAttribute('data-adshredder-custom-hidden');
    });
  }

  /**
   * Forces hiding even when a page script applies inline `style="display: block !important;"`
   * on an element the user explicitly shredded. Reversible via savedInlineStyles.
   */
  function enforceInlineOverrideForCustomRules() {
    if (customSelectors.length === 0 || document.documentElement?.hasAttribute('data-adshredder-off')) {
      return;
    }
    for (const sel of customSelectors) {
      try {
        const matches = document.querySelectorAll<HTMLElement>(sel);
        matches.forEach((el) => {
          const computed = window.getComputedStyle(el);
          if (computed.display !== 'none') {
            if (!el.hasAttribute('data-adshredder-custom-hidden')) {
              savedInlineStyles.set(el, {
                display: el.style.getPropertyValue('display'),
                priority: el.style.getPropertyPriority('display')
              });
              el.setAttribute('data-adshredder-custom-hidden', 'true');
            }
            el.style.setProperty('display', 'none', 'important');
          }
        });
      } catch {}
    }
  }

  function applyCustomRules() {
    if (customSelectors.length === 0 || document.documentElement?.hasAttribute('data-adshredder-off')) {
      if (styleTag) styleTag.textContent = '';
      restoreCustomHiddenElements();
      return;
    }
    const tag = ensureCustomStyleTag();
    // Ultra-high specificity (3, 2, 0) ensures user-shredded selectors beat site ID/class !important rules
    tag.textContent = `:root:not([data-adshredder-off]):not(#_as1#_as2#_as3) :is(\n${customSelectors.join(',\n')}\n) {\n  display: none !important;\n  visibility: hidden !important;\n  opacity: 0 !important;\n  pointer-events: none !important;\n  height: 0 !important;\n  min-height: 0 !important;\n  max-height: 0 !important;\n  width: 0 !important;\n  min-width: 0 !important;\n  margin: 0 !important;\n  padding: 0 !important;\n  border: 0 !important;\n  line-height: 0 !important;\n  overflow: hidden !important;\n}\n`;
    ensureHeadObserver();

    if (customEnforceTimer) clearTimeout(customEnforceTimer);
    customEnforceTimer = setTimeout(enforceInlineOverrideForCustomRules, 50);
  }

  function restoreNeutralizedOverlays() {
    document.querySelectorAll<HTMLElement>('[data-adshredder-neutralized]').forEach((el) => {
      el.style.removeProperty('display');
      el.style.removeProperty('pointer-events');
      el.removeAttribute('data-adshredder-neutralized');
    });
  }

  function updateActiveState(masterEnabled: boolean, isWhitelisted: boolean) {
    const root = document.documentElement;
    if (!root) return;

    if (masterEnabled === false || isWhitelisted === true) {
      root.setAttribute('data-adshredder-off', 'true');
      if (styleTag) styleTag.textContent = '';
      restoreCustomHiddenElements();
      restoreNeutralizedOverlays();
    } else {
      root.removeAttribute('data-adshredder-off');
      if (customSelectors.length > 0) {
        applyCustomRules();
      }
    }
  }

  // Initial load from local storage
  const initialKeys = [storageKey, 'master_enabled', whitelistKey];
  if (parentWhitelistKey) initialKeys.push(parentWhitelistKey);

  chrome.storage.local.get(initialKeys, (result) => {
    const masterEnabled = typeof result.master_enabled === 'boolean' ? result.master_enabled : true;
    const isWhitelisted =
      result[whitelistKey] === true ||
      (parentWhitelistKey ? result[parentWhitelistKey] === true : false);

    if (isTopFrame && Array.isArray(result[storageKey])) {
      customSelectors = (result[storageKey] as unknown[]).filter((s): s is string => typeof s === 'string');
    }
    updateActiveState(masterEnabled, isWhitelisted);
  });

  // React ONLY to state keys relevant to this tab
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;

    const relevantStateChanged =
      'master_enabled' in changes ||
      whitelistKey in changes ||
      (parentWhitelistKey !== '' && parentWhitelistKey in changes);
    const customRulesChanged = isTopFrame && storageKey in changes;

    if (!relevantStateChanged && !customRulesChanged) return;

    if (customRulesChanged) {
      const next = changes[storageKey].newValue;
      customSelectors = Array.isArray(next) ? next.filter((s): s is string => typeof s === 'string') : [];
      restoreCustomHiddenElements();
    }

    const fetchKeys = ['master_enabled', whitelistKey];
    if (parentWhitelistKey) fetchKeys.push(parentWhitelistKey);

    chrome.storage.local.get(fetchKeys, (res) => {
      const master = typeof res.master_enabled === 'boolean' ? res.master_enabled : true;
      const whitelisted =
        res[whitelistKey] === true ||
        (parentWhitelistKey ? res[parentWhitelistKey] === true : false);
      updateActiveState(master, whitelisted);
    });
  });

  if (isTopFrame && document.readyState === 'loading') {
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        if (customSelectors.length > 0) applyCustomRules();
      },
      { once: true }
    );
  }

  // Relay blocked popup telemetry from MAIN world
  window.addEventListener('__ADSHREDDER_POPUP_BLOCKED__', (e: Event) => {
    const customEvent = e as CustomEvent;
    const detail = customEvent.detail || {};
    chrome.runtime.sendMessage({
      type: 'POPUP_BLOCKED_STAT',
      hostname: parentHostname || hostname,
      detail
    }).catch(() => {});
  });

  // Top-frame-only Element Picker, Context Menu Actions & Report Collector
  if (isTopFrame) {
    function resolveTargetForContextMenu(frameUrl?: string): HTMLElement | null {
      // If user right-clicked inside an embedded iframe, locate that iframe element on the host page
      if (frameUrl && frameUrl !== window.location.href) {
        const iframes = Array.from(document.querySelectorAll<HTMLIFrameElement>('iframe'));
        const exact = iframes.find((f) => f.src === frameUrl);
        if (exact) return exact;
        try {
          const frameHost = new URL(frameUrl).hostname;
          const byHost = iframes.find((f) => f.src && f.src.includes(frameHost));
          if (byHost) return byHost;
        } catch {}
      }

      if (lastRightClickedElement && lastRightClickedElement.isConnected) {
        return lastRightClickedElement;
      }

      if (lastRightClickPoint) {
        const el = document.elementFromPoint(lastRightClickPoint.x, lastRightClickPoint.y) as HTMLElement | null;
        if (el && el !== document.body && el !== document.documentElement) return el;
      }

      return null;
    }

    function buildDiagnosticReportItem(el: HTMLElement, explicitSelector?: string, frameUrl?: string): CollectedReportItem {
      const selector = explicitSelector || generateOptimalSelector(el);
      const rect = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);

      // Build clean ancestor chain (up to 4 parents) for wrapper-box diagnosis
      const parentChain: string[] = [];
      let curr: HTMLElement | null = el.parentElement;
      let depth = 0;
      while (curr && curr !== document.body && curr !== document.documentElement && depth < 4) {
        const idPart = curr.id ? `#${curr.id.slice(0, 40)}` : '';
        const clsList = Array.from(curr.classList).slice(0, 3).join('.');
        const clsPart = clsList ? `.${clsList.slice(0, 60)}` : '';
        parentChain.push(`${curr.tagName.toLowerCase()}${idPart}${clsPart}`);
        curr = curr.parentElement;
        depth++;
      }

      // Extract iframe host+path (never query params/tokens) if target is or contains an iframe
      let iframeSrcHost = '';
      const rawIframeSrc =
        frameUrl ||
        (el.tagName === 'IFRAME'
          ? (el as HTMLIFrameElement).src
          : (el.querySelector('iframe') as HTMLIFrameElement | null)?.src || '');
      if (rawIframeSrc && /^https?:\/\//i.test(rawIframeSrc)) {
        try {
          const u = new URL(rawIframeSrc);
          iframeSrcHost = `${u.hostname}${u.pathname.slice(0, 40)}`;
        } catch {}
      }

      const zStr = style.zIndex && style.zIndex !== 'auto' ? `, z:${style.zIndex}` : '';
      const size = `${Math.round(rect.width)}x${Math.round(rect.height)} (${style.position}${zStr})`;

      return {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        domain: hostname,
        // Strip query params and hash for zero-PII privacy
        pagePath: window.location.pathname.slice(0, 120) || '/',
        selector,
        tag: el.tagName.toLowerCase(),
        elementId: (el.id || '').slice(0, 60),
        classes: Array.from(el.classList).slice(0, 5).join(' ').slice(0, 100),
        parentChain,
        iframeSrcHost,
        size,
        inShadowDom: lastRightClickInShadow || Boolean(el.shadowRoot),
        collectedAt: new Date().toISOString()
      };
    }

    function collectElementToQueue(el: HTMLElement, explicitSelector?: string, frameUrl?: string) {
      const item = buildDiagnosticReportItem(el, explicitSelector, frameUrl);
      chrome.runtime
        .sendMessage({ type: 'ADD_REPORT_ITEM', item })
        .then((res) => {
          const count = res?.count ?? 1;
          const status = res?.duplicate ? 'Already in Report Queue' : 'Added to Report Queue';
          showPageToast(`🚩 ${status} (${count} item${count === 1 ? '' : 's'})`);
        })
        .catch(() => {
          showPageToast('🚩 Added to AdShredder Report Queue');
        });
    }

    function ensurePicker(): ElementPicker {
      if (!pickerInstance) {
        pickerInstance = new ElementPicker(handleRuleCreated, (target, sel) => {
          collectElementToQueue(target, sel);
        });
      }
      return pickerInstance;
    }

    function handleRuleCreated(selector: string) {
      if (!customSelectors.includes(selector)) {
        customSelectors.push(selector);
        applyCustomRules();

        chrome.storage.local.set({ [storageKey]: customSelectors }, () => {
          chrome.runtime.sendMessage({
            type: 'ELEMENT_SHREDDED_STAT',
            hostname,
            selector
          }).catch(() => {});
        });
      } else {
        applyCustomRules();
      }
    }

    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message.type === 'START_ELEMENT_PICKER') {
        ensurePicker().start();
        sendResponse({ success: true });
        return true;
      }

      if (message.type === 'SHRED_RIGHT_CLICKED_ELEMENT') {
        const target = resolveTargetForContextMenu(message.frameUrl);
        if (target) {
          ensurePicker().startWithTarget(target);
        } else {
          ensurePicker().start();
        }
        sendResponse({ success: true });
        return true;
      }

      if (message.type === 'COLLECT_RIGHT_CLICKED_ELEMENT') {
        const target = resolveTargetForContextMenu(message.frameUrl);
        if (target) {
          collectElementToQueue(target, undefined, message.frameUrl);
          sendResponse({ success: true });
        } else {
          showPageToast('⚠️ Right-click directly on an element to add it to the Queue.');
          sendResponse({ success: false });
        }
        return true;
      }

      if (message.type === 'STOP_ELEMENT_PICKER') {
        pickerInstance?.stop();
        sendResponse({ success: true });
        return true;
      }

      if (message.type === 'GET_PAGE_STATS') {
        let hiddenCount = 0;
        if (customSelectors.length > 0) {
          try {
            hiddenCount = document.querySelectorAll(customSelectors.join(', ')).length;
          } catch {
            hiddenCount = customSelectors.length;
          }
        }
        sendResponse({
          hostname,
          customRuleCount: customSelectors.length,
          hiddenElementCount: hiddenCount,
          customSelectors
        });
        return true;
      }

      if (message.type === 'REMOVE_CUSTOM_RULE') {
        const selToRemove = typeof message.selector === 'string' ? message.selector : '';
        customSelectors = customSelectors.filter((s) => s !== selToRemove);
        restoreCustomHiddenElements();
        applyCustomRules();
        if (customSelectors.length === 0) {
          chrome.storage.local.remove(storageKey, () => {
            sendResponse({ success: true, customSelectors });
          });
        } else {
          chrome.storage.local.set({ [storageKey]: customSelectors }, () => {
            sendResponse({ success: true, customSelectors });
          });
        }
        return true;
      }

      if (message.type === 'CLEAR_DOMAIN_RULES') {
        customSelectors = [];
        restoreCustomHiddenElements();
        applyCustomRules();
        chrome.storage.local.remove(storageKey, () => {
          sendResponse({ success: true });
        });
        return true;
      }
    });
  }
})();
