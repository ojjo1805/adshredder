/**
 * AdShredder by Mojo - Popup Controller
 * Manages Shield dashboard, custom rules, Whitelist, local Report Queue (Sammelbecken)
 * with bulk export (GitHub Issue / Clipboard / Ko-fi), and Element Picker triggers.
 */

import type { CollectedReportItem } from '../content/cosmetic_engine';

document.addEventListener('DOMContentLoaded', async () => {
  const manifestVersion = chrome.runtime.getManifest().version;

  // Elements
  const masterToggle = document.getElementById('master-toggle') as HTMLInputElement;
  const domainToggle = document.getElementById('domain-toggle') as HTMLInputElement;
  const currentDomainEl = document.getElementById('current-domain') as HTMLElement;
  const btnStartPicker = document.getElementById('btn-start-picker') as HTMLButtonElement;
  const statAdsEl = document.getElementById('stat-ads') as HTMLElement;
  const statPopupsEl = document.getElementById('stat-popups') as HTMLElement;
  const statElementsEl = document.getElementById('stat-elements') as HTMLElement;
  const footerStatusEl = document.getElementById('footer-status') as HTMLElement;
  const appVersionEl = document.getElementById('app-version') as HTMLElement | null;
  const customRulesContainer = document.getElementById('custom-rules-container') as HTMLElement;
  const btnClearRules = document.getElementById('btn-clear-domain-rules') as HTMLButtonElement;
  const whitelistContainer = document.getElementById('whitelist-container') as HTMLElement;

  // Queue elements
  const queueBadgeEl = document.getElementById('queue-badge') as HTMLElement;
  const queueContainer = document.getElementById('report-queue-container') as HTMLElement;
  const btnQueueSendGithub = document.getElementById('btn-queue-send-github') as HTMLButtonElement;
  const btnQueueCopy = document.getElementById('btn-queue-copy') as HTMLButtonElement;
  const btnQueueKofi = document.getElementById('btn-queue-kofi') as HTMLButtonElement;
  const btnQueueClear = document.getElementById('btn-queue-clear') as HTMLButtonElement;
  const whatsNewBanner = document.getElementById('whats-new-banner') as HTMLElement | null;
  const btnDismissWhatsNew = document.getElementById('btn-dismiss-whats-new') as HTMLButtonElement | null;

  if (appVersionEl) {
    appVersionEl.textContent = `AdShredder v${manifestVersion}`;
  }

  let currentTabId: number | undefined;
  let currentDomain = '';
  let cachedQueue: CollectedReportItem[] = [];

  // 1. Get Current Tab
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (activeTab && activeTab.url) {
    currentTabId = activeTab.id;
    try {
      const url = new URL(activeTab.url);
      if (url.protocol === 'http:' || url.protocol === 'https:') {
        currentDomain = url.hostname.toLowerCase();
        currentDomainEl.textContent = currentDomain;
      } else {
        currentDomainEl.textContent = 'System Page';
        domainToggle.disabled = true;
        btnStartPicker.disabled = true;
        btnClearRules.disabled = true;
      }
    } catch {
      currentDomainEl.textContent = 'Unknown';
      domainToggle.disabled = true;
      btnStartPicker.disabled = true;
      btnClearRules.disabled = true;
    }
  }

  // 2. Load Stats, Preferences & Queue Badge
  const keysToFetch = [
    'master_enabled',
    'stats_total_ads',
    'stats_total_popups',
    'stats_total_elements',
    'whitelisted_domains',
    'collected_reports',
    'dismissed_whats_new_version'
  ];
  if (currentDomain) {
    keysToFetch.push(`whitelist_${currentDomain}`);
  }

  const data = await chrome.storage.local.get(keysToFetch);

  const isMasterEnabled: boolean = typeof data.master_enabled === 'boolean' ? data.master_enabled : true;
  masterToggle.checked = isMasterEnabled;

  const isWhitelisted = currentDomain ? data[`whitelist_${currentDomain}`] === true : false;
  domainToggle.checked = !isWhitelisted;

  let adsCount: number = typeof data.stats_total_ads === 'number' ? data.stats_total_ads : 0;
  if (currentTabId !== undefined) {
    try {
      const tabRes = await chrome.runtime.sendMessage({
        type: 'GET_TAB_BLOCKED_COUNT',
        tabId: currentTabId
      });
      if (tabRes && typeof tabRes.tabCount === 'number' && tabRes.tabCount > adsCount) {
        adsCount = tabRes.tabCount;
      }
    } catch {}
  }

  const popupsCount = typeof data.stats_total_popups === 'number' ? data.stats_total_popups : 0;
  const elementsCount = typeof data.stats_total_elements === 'number' ? data.stats_total_elements : 0;

  statAdsEl.textContent = `${adsCount}`;
  statPopupsEl.textContent = `${popupsCount}`;
  statElementsEl.textContent = `${elementsCount}`;

  cachedQueue = Array.isArray(data.collected_reports)
    ? (data.collected_reports as CollectedReportItem[])
    : [];
  updateQueueBadge(cachedQueue.length);

  if (whatsNewBanner && data.dismissed_whats_new_version !== manifestVersion) {
    whatsNewBanner.style.display = 'flex';
  }
  btnDismissWhatsNew?.addEventListener('click', async () => {
    if (whatsNewBanner) whatsNewBanner.style.display = 'none';
    await chrome.storage.local.set({ dismissed_whats_new_version: manifestVersion });
  });

  updateFooterStatus(isMasterEnabled, !isWhitelisted);

  // 3. Tab Switching
  const tabBtns = document.querySelectorAll('.tab-btn');
  const tabContents = document.querySelectorAll('.tab-content');

  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetTab = btn.getAttribute('data-tab');
      tabBtns.forEach((b) => b.classList.remove('active'));
      tabContents.forEach((c) => c.classList.remove('active'));

      btn.classList.add('active');
      if (targetTab) {
        document.getElementById(targetTab)?.classList.add('active');
      }

      if (targetTab === 'tab-rules') {
        loadRulesTab();
      } else if (targetTab === 'tab-queue') {
        loadQueueTab();
      }
    });
  });

  // 4. Master Toggle Listener
  masterToggle.addEventListener('change', async () => {
    const enabled = masterToggle.checked;
    await chrome.runtime.sendMessage({ type: 'TOGGLE_MASTER', enabled });
    updateFooterStatus(enabled, domainToggle.checked);
  });

  // 5. Domain Toggle Listener
  domainToggle.addEventListener('change', async () => {
    if (!currentDomain) return;
    const isProtected = domainToggle.checked;
    await chrome.runtime.sendMessage({
      type: 'TOGGLE_DOMAIN_WHITELIST',
      domain: currentDomain
    });
    updateFooterStatus(masterToggle.checked, isProtected);
  });

  // 6. Start Element Picker
  btnStartPicker.addEventListener('click', async () => {
    if (!currentTabId) return;
    try {
      await chrome.tabs.sendMessage(currentTabId, { type: 'START_ELEMENT_PICKER' }, { frameId: 0 });
      window.close();
    } catch {
      alert('Could not start Element Picker on this page. Refresh the page and try again.');
    }
  });

  // 7. Helper: Empty State
  function renderEmptyState(container: HTMLElement, text: string) {
    container.textContent = '';
    const div = document.createElement('div');
    div.className = 'empty-state';
    div.textContent = text;
    container.appendChild(div);
  }

  function updateQueueBadge(count: number) {
    if (count > 0) {
      queueBadgeEl.textContent = `${count}`;
      queueBadgeEl.style.display = 'inline-block';
    } else {
      queueBadgeEl.style.display = 'none';
    }
  }

  // 8. Rules Tab Management
  async function loadRulesTab() {
    if (currentDomain) {
      let selectors: string[] = [];
      if (currentTabId !== undefined) {
        try {
          const response = await chrome.tabs.sendMessage(
            currentTabId,
            { type: 'GET_PAGE_STATS' },
            { frameId: 0 }
          );
          if (response && Array.isArray(response.customSelectors)) {
            selectors = response.customSelectors;
          }
        } catch {
          const saved = await chrome.storage.local.get([`custom_rules_${currentDomain}`]);
          const savedArr = saved[`custom_rules_${currentDomain}`];
          if (Array.isArray(savedArr)) {
            selectors = savedArr.filter((s): s is string => typeof s === 'string');
          }
        }
      }

      if (selectors.length > 0) {
        customRulesContainer.textContent = '';
        selectors.forEach((sel: string) => {
          const item = document.createElement('div');
          item.className = 'rule-item';

          const textSpan = document.createElement('span');
          textSpan.className = 'rule-item-text';
          textSpan.textContent = sel;
          textSpan.title = sel;

          const removeBtn = document.createElement('button');
          removeBtn.className = 'btn-remove-item';
          removeBtn.type = 'button';
          removeBtn.textContent = '✕';
          removeBtn.title = 'Restore element';
          removeBtn.addEventListener('click', async () => {
            try {
              if (currentTabId !== undefined) {
                await chrome.tabs.sendMessage(
                  currentTabId,
                  { type: 'REMOVE_CUSTOM_RULE', selector: sel },
                  { frameId: 0 }
                );
              } else {
                const updated = selectors.filter((s) => s !== sel);
                await chrome.storage.local.set({ [`custom_rules_${currentDomain}`]: updated });
              }
            } catch {
              const updated = selectors.filter((s) => s !== sel);
              await chrome.storage.local.set({ [`custom_rules_${currentDomain}`]: updated });
            }
            loadRulesTab();
          });

          item.appendChild(textSpan);
          item.appendChild(removeBtn);
          customRulesContainer.appendChild(item);
        });
      } else {
        renderEmptyState(customRulesContainer, 'No custom elements shredded on this site yet.');
      }
    } else {
      renderEmptyState(customRulesContainer, 'Not available on system pages.');
    }

    const storage = await chrome.storage.local.get(['whitelisted_domains']);
    const list: string[] = Array.isArray(storage.whitelisted_domains)
      ? storage.whitelisted_domains.filter((d): d is string => typeof d === 'string')
      : [];
    if (list.length > 0) {
      whitelistContainer.textContent = '';
      list.forEach((domain) => {
        const item = document.createElement('div');
        item.className = 'rule-item';

        const textSpan = document.createElement('span');
        textSpan.className = 'rule-item-text';
        textSpan.textContent = domain;
        textSpan.title = domain;

        const removeBtn = document.createElement('button');
        removeBtn.className = 'btn-remove-item';
        removeBtn.type = 'button';
        removeBtn.textContent = '✕';
        removeBtn.title = `Re-enable protection on ${domain}`;
        removeBtn.addEventListener('click', async () => {
          await chrome.runtime.sendMessage({
            type: 'REMOVE_WHITELIST_DOMAIN',
            domain
          });
          if (domain === currentDomain) {
            domainToggle.checked = true;
            updateFooterStatus(masterToggle.checked, true);
          }
          loadRulesTab();
        });

        item.appendChild(textSpan);
        item.appendChild(removeBtn);
        whitelistContainer.appendChild(item);
      });
    } else {
      renderEmptyState(whitelistContainer, 'No sites whitelisted. Protection is active everywhere.');
    }
  }

  btnClearRules.addEventListener('click', async () => {
    if (!currentDomain) return;
    try {
      if (currentTabId !== undefined) {
        await chrome.tabs.sendMessage(currentTabId, { type: 'CLEAR_DOMAIN_RULES' }, { frameId: 0 });
      } else {
        await chrome.storage.local.remove(`custom_rules_${currentDomain}`);
      }
    } catch {
      await chrome.storage.local.remove(`custom_rules_${currentDomain}`);
    }
    renderEmptyState(customRulesContainer, 'Cleared all rules for this domain.');
  });

  // 9. Report Queue (Sammelbecken) Tab Management & Bulk Export
  function buildBulkMarkdownReport(items: CollectedReportItem[]): string {
    const uniqueDomains = Array.from(new Set(items.map((i) => i.domain)));
    const lines: string[] = [
      `### Batch Element Report for AdShredder by Mojo`,
      ``,
      `- **AdShredder Version**: v${manifestVersion}`,
      `- **Collected Elements**: ${items.length}`,
      `- **Affected Domains (${uniqueDomains.length})**: ${uniqueDomains.join(', ')}`,
      ``
    ];

    items.forEach((item, idx) => {
      lines.push(`#### ${idx + 1}. \`${item.domain}${item.pagePath}\``);
      lines.push(`- **Selector**: \`${item.selector}\``);
      lines.push(`- **Tag / Size**: \`<${item.tag}>\` • ${item.size}${item.inShadowDom ? ' • Shadow DOM' : ''}`);
      if (item.elementId) lines.push(`- **ID**: \`#${item.elementId}\``);
      if (item.classes) lines.push(`- **Classes**: \`${item.classes}\``);
      if (item.parentChain.length > 0) {
        lines.push(`- **Ancestors**: \`${item.parentChain.join(' < ')}\``);
      }
      if (item.iframeSrcHost) {
        lines.push(`- **Iframe Source**: \`${item.iframeSrcHost}\``);
      }
      lines.push(``);
    });

    lines.push(`---`);
    lines.push(`*Generated locally via AdShredder Report Queue (no automatic telemetry).*`);
    return lines.join('\n');
  }

  async function loadQueueTab() {
    const storage = await chrome.storage.local.get(['collected_reports']);
    cachedQueue = Array.isArray(storage.collected_reports)
      ? (storage.collected_reports as CollectedReportItem[])
      : [];
    updateQueueBadge(cachedQueue.length);

    const hasItems = cachedQueue.length > 0;
    btnQueueSendGithub.disabled = !hasItems;
    btnQueueCopy.disabled = !hasItems;
    btnQueueKofi.disabled = !hasItems;
    btnQueueClear.disabled = !hasItems;

    if (!hasItems) {
      renderEmptyState(
        queueContainer,
        'Queue is empty. Right-click an annoying element on any website to collect it here.'
      );
      return;
    }

    queueContainer.textContent = '';
    cachedQueue.forEach((entry) => {
      const card = document.createElement('div');
      card.className = 'queue-item';

      const body = document.createElement('div');
      body.className = 'queue-item-body';

      const domainDiv = document.createElement('div');
      domainDiv.className = 'queue-item-domain';
      domainDiv.textContent = `${entry.domain}${entry.pagePath}`;
      domainDiv.title = `${entry.domain}${entry.pagePath}`;

      const selDiv = document.createElement('div');
      selDiv.className = 'queue-item-selector';
      selDiv.textContent = entry.selector;
      selDiv.title = entry.selector;

      const metaDiv = document.createElement('div');
      metaDiv.className = 'queue-item-meta';
      const extra = entry.iframeSrcHost ? ` • iframe: ${entry.iframeSrcHost}` : '';
      metaDiv.textContent = `${entry.size}${extra}`;

      body.appendChild(domainDiv);
      body.appendChild(selDiv);
      body.appendChild(metaDiv);

      const removeBtn = document.createElement('button');
      removeBtn.className = 'btn-remove-item';
      removeBtn.type = 'button';
      removeBtn.textContent = '✕';
      removeBtn.title = 'Remove from queue';
      removeBtn.addEventListener('click', async () => {
        await chrome.runtime.sendMessage({ type: 'REMOVE_REPORT_ITEM', id: entry.id });
        loadQueueTab();
      });

      card.appendChild(body);
      card.appendChild(removeBtn);
      queueContainer.appendChild(card);
    });
  }

  btnQueueSendGithub.addEventListener('click', async () => {
    if (cachedQueue.length === 0) return;
    const uniqueDomains = Array.from(new Set(cachedQueue.map((i) => i.domain)));
    const titleSummary =
      uniqueDomains.length === 1
        ? `[Filter Batch] ${cachedQueue.length} element(s) on ${uniqueDomains[0]}`
        : `[Filter Batch] ${cachedQueue.length} elements across ${uniqueDomains.length} sites`;

    const fullMarkdown = buildBulkMarkdownReport(cachedQueue);
    let bodyToUrl = fullMarkdown;

    // Protect against browser/GitHub URL length limits by copying full report to clipboard if huge
    if (encodeURIComponent(fullMarkdown).length > 5500) {
      try {
        await navigator.clipboard.writeText(fullMarkdown);
      } catch {}
      bodyToUrl =
        fullMarkdown.slice(0, 3200) +
        `\n\n... *(Truncated for URL limit — full ${cachedQueue.length}-item report was copied to your clipboard, just paste Ctrl+V!)*`;
    }

    const githubUrl = `https://github.com/ojjo1805/adshredder/issues/new?title=${encodeURIComponent(titleSummary)}&body=${encodeURIComponent(bodyToUrl)}`;
    chrome.tabs.create({ url: githubUrl });
  });

  btnQueueCopy.addEventListener('click', async () => {
    if (cachedQueue.length === 0) return;
    const report = buildBulkMarkdownReport(cachedQueue);
    await navigator.clipboard.writeText(report);
    const original = btnQueueCopy.textContent;
    btnQueueCopy.textContent = 'Copied! ✅';
    setTimeout(() => {
      btnQueueCopy.textContent = original;
    }, 1800);
  });

  btnQueueKofi.addEventListener('click', async () => {
    if (cachedQueue.length === 0) return;
    const report = buildBulkMarkdownReport(cachedQueue);
    try {
      await navigator.clipboard.writeText(report);
    } catch {}
    chrome.tabs.create({ url: 'https://ko-fi.com/mojo1805' });
  });

  btnQueueClear.addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'CLEAR_REPORT_QUEUE' });
    loadQueueTab();
  });

  // 10. Copy Crypto Addresses
  document.querySelectorAll('.btn-copy').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const targetId = btn.getAttribute('data-target');
      if (!targetId) return;
      const input = document.getElementById(targetId) as HTMLInputElement;
      if (input) {
        await navigator.clipboard.writeText(input.value);
        const originalText = btn.textContent;
        btn.textContent = 'Copied! ✅';
        btn.classList.add('copied');
        setTimeout(() => {
          btn.textContent = originalText;
          btn.classList.remove('copied');
        }, 1800);
      }
    });
  });

  // 11. Ko-fi & NOWPayments Tab Openers
  document.getElementById('btn-kofi')?.addEventListener('click', (e) => {
    e.preventDefault();
    chrome.tabs.create({ url: 'https://ko-fi.com/mojo1805' });
  });

  document.getElementById('btn-nowpayments')?.addEventListener('click', (e) => {
    e.preventDefault();
    chrome.tabs.create({ url: 'https://nowpayments.io/donation/adshredder_mojo' });
  });

  // 12. Quick Report Modal Handlers
  const btnOpenReport = document.getElementById('btn-open-report');
  const btnCloseReport = document.getElementById('btn-close-report');
  const reportModal = document.getElementById('report-modal');
  const reportTargetDomainEl = document.getElementById('report-target-domain');
  const btnReportGithub = document.getElementById('btn-report-github');
  const btnReportKofi = document.getElementById('btn-report-kofi');

  btnOpenReport?.addEventListener('click', () => {
    if (reportTargetDomainEl) {
      reportTargetDomainEl.textContent = currentDomain || 'this website';
    }
    if (reportModal) reportModal.style.display = 'flex';
  });

  btnCloseReport?.addEventListener('click', () => {
    if (reportModal) reportModal.style.display = 'none';
  });

  reportModal?.addEventListener('click', (e) => {
    if (e.target === reportModal) reportModal.style.display = 'none';
  });

  btnReportGithub?.addEventListener('click', () => {
    const domain = currentDomain || 'website';
    const issueTitle = encodeURIComponent(`[Filter Issue] Problem on ${domain}`);
    const issueBody = encodeURIComponent(
`### Problem Report for AdShredder by Mojo

- **Website / URL**: https://${domain}
- **Issue Type**: [ ] Slipped Ad  [ ] Broken Layout / Blank Page  [ ] Other
- **Description**: (Please describe what happened here)

---
*Environment: AdShredder v${manifestVersion} on Chrome*`
    );
    chrome.tabs.create({
      url: `https://github.com/ojjo1805/adshredder/issues/new?title=${issueTitle}&body=${issueBody}`
    });
    if (reportModal) reportModal.style.display = 'none';
  });

  btnReportKofi?.addEventListener('click', () => {
    chrome.tabs.create({ url: 'https://ko-fi.com/mojo1805' });
    if (reportModal) reportModal.style.display = 'none';
  });

  function updateFooterStatus(master: boolean, domainActive: boolean) {
    if (!master) {
      footerStatusEl.textContent = '⚪ Protection Paused';
      footerStatusEl.style.color = '#9ca3af';
    } else if (!domainActive) {
      footerStatusEl.textContent = '⚠️ Whitelisted (Off)';
      footerStatusEl.style.color = '#f59e0b';
    } else {
      footerStatusEl.textContent = '⚡ Active Protection';
      footerStatusEl.style.color = '#10b981';
    }
  }
});
