/**
 * AdShredder - Page Context Handler (world: "MAIN", all_frames: true)
 * Neutralizes popunders, synthetic click-redirects, clickjacking & video-player overlays,
 * and handles YouTube ad playback cleanly without layout thrashing.
 */

(function () {
  if ((window as any).__ADSHREDDER_DEFUSER_ACTIVE__) return;
  (window as any).__ADSHREDDER_DEFUSER_ACTIVE__ = true;

  const isDisabled = (): boolean =>
    Boolean(document.documentElement && document.documentElement.hasAttribute('data-adshredder-off'));

  // Trusted domains where popups / new tabs and UI overlays must NEVER be blocked
  const TRUSTED_DOMAINS = [
    // Webmail & Email Providers
    'outlook.live.com', 'outlook.office.com', 'office.com', 'live.com', 'microsoft.com',
    'mail.google.com', 'mail.yahoo.com', 'proton.me', 'protonmail.com',
    'web.de', 'gmx.net', 'gmx.de', 't-online.de', 'icloud.com',

    // Financial, Payments & Crypto Gateways
    'nowpayments.io', 'account.nowpayments.io', 'nowpayments.net',
    'paypal.com', 'stripe.com', 'ko-fi.com',
    'coinbase.com', 'binance.com', 'kraken.com', 'wise.com', 'klarna.com',

    // Authentication & OAuth Providers
    'facebook.com', 'm.facebook.com', 'fb.com',
    'accounts.google.com', 'google.com', 'appleid.apple.com', 'apple.com',
    'login.live.com', 'microsoftonline.com',
    'github.com', 'gitlab.com', 'discord.com', 'twitter.com', 'x.com',

    // Productivity, Cloud & Dev Suites
    'docs.google.com', 'drive.google.com', 'calendar.google.com',
    'slack.com', 'notion.so', 'trello.com', 'jira.com', 'atlassian.net',
    'amazon.com', 'amazon.de', 'zoom.us', 'teams.microsoft.com', 'figma.com'
  ];

  const currentHostname = (window.location.hostname || '').toLowerCase();

  function hostMatchesList(host: string, list: string[]): boolean {
    if (!host) return false;
    return list.some((d) => host === d || host.endsWith('.' + d));
  }

  function getBaseDomain(host: string): string {
    const clean = host.toLowerCase().replace(/^www\./, '');
    const parts = clean.split('.');
    if (parts.length <= 2) return clean;
    // Handle common two-part public suffixes (.co.uk, .com.br, .co.jp, .com.au)
    const lastTwo = parts.slice(-2).join('.');
    if (/^(?:co|com|org|net|gov|edu)\.[a-z]{2}$/.test(lastTwo) && parts.length >= 3) {
      return parts.slice(-3).join('.');
    }
    return lastTwo;
  }

  const currentBaseDomain = getBaseDomain(currentHostname);

  function isTrustedFrameContext(): boolean {
    if (hostMatchesList(currentHostname, TRUSTED_DOMAINS)) return true;
    // In subframes (e.g. OAuth or payment embeds), also trust if parent referrer is trusted
    if (window !== window.top && document.referrer) {
      try {
        const refHost = new URL(document.referrer).hostname.toLowerCase();
        if (hostMatchesList(refHost, TRUSTED_DOMAINS)) return true;
      } catch {}
    }
    return false;
  }

  const isCurrentTrusted = isTrustedFrameContext();

  function parseTargetHost(urlStr: string): string {
    if (!urlStr || urlStr === 'about:blank') return '';
    try {
      const u = new URL(urlStr, window.location.href);
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        return u.hostname.toLowerCase();
      }
      return '';
    } catch {
      return '';
    }
  }

  function isTrustedTarget(urlStr: string): boolean {
    if (isCurrentTrusted) return true;
    const targetHost = parseTargetHost(urlStr);
    return hostMatchesList(targetHost, TRUSTED_DOMAINS);
  }

  function isCrossOriginExternal(urlStr: string): boolean {
    const targetHost = parseTargetHost(urlStr);
    if (!targetHost || !currentBaseDomain) return false;
    return getBaseDomain(targetHost) !== currentBaseDomain;
  }

  // Known aggressive popup, popunder, adult ad exchange & affiliate redirector patterns
  const SUSPICIOUS_URL_REGEX =
    /(?:popads|popcash|propellerads|propu\.sh|exoclick|exosrv|exdynsrv|magsrv|realsrv|pemsrv|adsterra|clickadu|adcash|admaven|ad-maven|traffichaus|trafficstars|trafficjunky|tjserving|tsyndicate|tssrv|juicyads|jads\.co|hilltopads|zeroredirect|rtmark|onclickalgo|onclickads|adspyglass|twinrdsrv|labadena|ero-advertising|eroadvertising|bngpt|xlirdr|mnaspm|mbsrv2|rmhfrtnd|trackvoluum|voluumtrk|popander|mxpopad|prpops|pushame|dolohen|alwingulla|gloyah|onmarshtompor|bongacams|stripchat\.com\/|chaturbate\.com\/in\/|awempire|hubtraffic|crakrevenue|clickaine|doublepimp|plugrush|adskeeper|mgid\.com\/|revcontent|syndication\.|[?&](?:idzone|zoneid|adzone|popunder|clickunder|tour|aff_id)=|\/(?:popunder|clickunder|out\.php|go\.php|redirect\.php|click\.php))/i;

  function isSuspiciousUrl(urlStr: string): boolean {
    if (!urlStr || urlStr === 'about:blank') return false;
    if (/^\s*(?:javascript|data):/i.test(urlStr)) return true;
    return SUSPICIOUS_URL_REGEX.test(urlStr);
  }

  function isSneakyFeatures(features?: string): boolean {
    if (!features) return false;
    const f = features.toLowerCase();
    return (
      f.includes('-999') ||
      /(?:left|top)\s*=\s*(?:-\d+|[5-9]\d{3,})/.test(f) ||
      /(?:width|height)\s*=\s*[01](?:\D|$)/.test(f)
    );
  }

  function reportBlockedPopup(url: string, reason: string) {
    window.dispatchEvent(
      new CustomEvent('__ADSHREDDER_POPUP_BLOCKED__', {
        detail: { url: url || 'blank', reason }
      })
    );
  }

  // Realistic dummy WindowProxy so popunder scripts believe they succeeded and don't redirect main tab
  function createDummyWindow(urlStr: string): WindowProxy {
    const dummyLocation = {
      href: urlStr || 'about:blank',
      assign: () => {},
      replace: () => {},
      reload: () => {},
      toString: () => urlStr || 'about:blank'
    };
    const dummyDoc = {
      open: () => dummyDoc,
      write: () => {},
      writeln: () => {},
      close: () => {},
      createElement: () => ({ style: {}, setAttribute: () => {}, appendChild: () => {} }),
      head: { appendChild: () => {} },
      body: { appendChild: () => {} },
      location: dummyLocation
    };
    const dummy: any = {
      closed: false,
      opener: window,
      document: dummyDoc,
      location: dummyLocation,
      focus: () => {},
      blur: () => {},
      close: () => {
        dummy.closed = true;
      },
      resizeTo: () => {},
      moveTo: () => {},
      postMessage: () => {},
      addEventListener: () => {},
      removeEventListener: () => {}
    };
    dummy.self = dummy;
    dummy.window = dummy;
    dummy.top = dummy;
    return dummy as WindowProxy;
  }

  // 1. Track authentic user interactions AND intent (what the user actually clicked!)
  let lastUserActionTimestamp = 0;
  let lastClickedAnchorHost = '';
  let lastClickedWasInteractiveButton = false;
  let lastClickedWasVideoOrBlank = false;

  const recordUserAction = (e: Event) => {
    if (!e.isTrusted) return;
    lastUserActionTimestamp = Date.now();

    if (e.type === 'pointerdown' || e.type === 'mousedown' || e.type === 'click' || e.type === 'auxclick') {
      const target = e.target as Element | null;
      lastClickedAnchorHost = '';
      lastClickedWasInteractiveButton = false;
      lastClickedWasVideoOrBlank = false;

      if (!target || target === document.body || target === document.documentElement) {
        lastClickedWasVideoOrBlank = true;
        return;
      }

      const tag = target.tagName;
      if (tag === 'VIDEO' || tag === 'CANVAS') {
        lastClickedWasVideoOrBlank = true;
        return;
      }

      const anchor = target.closest?.('a[href]') as HTMLAnchorElement | null;
      if (anchor) {
        const href = anchor.getAttribute('href') || '';
        if (href && !href.startsWith('#') && !href.startsWith('javascript:')) {
          lastClickedAnchorHost = parseTargetHost(anchor.href);
        } else {
          lastClickedWasVideoOrBlank = true;
        }
        return;
      }

      if (target.closest?.('button, [role="button"], input[type="submit"], input[type="button"], summary')) {
        // Distinguish real UI buttons from video player play/pause controls
        if (target.closest?.('video, .video-js, .jwplayer, .plyr, .vjs-control-bar, .jw-controls, [class*="player-control"]')) {
          lastClickedWasVideoOrBlank = true;
        } else {
          lastClickedWasInteractiveButton = true;
        }
        return;
      }

      // Clicking generic divs/images inside a player or blank canvas
      lastClickedWasVideoOrBlank = true;
    }
  };

  ['pointerdown', 'mousedown', 'keydown', 'touchend', 'click', 'auxclick'].forEach((evt) => {
    window.addEventListener(evt, recordUserAction, { capture: true, passive: true });
  });

  // 2. Intercept window.open (catches unprompted, suspicious, AND real-click cross-origin popunders)
  const nativeWindowOpen = window.open.bind(window);

  const wrappedWindowOpen = function (
    url?: string | URL,
    target?: string,
    features?: string
  ): WindowProxy | null {
    const urlStr = url ? url.toString() : '';

    if (isDisabled() || isTrustedTarget(urlStr)) {
      return nativeWindowOpen(url, target, features);
    }

    const now = Date.now();
    const timeSinceAction = now - lastUserActionTimestamp;
    const isUnprompted = timeSinceAction > 1500;
    const isSuspicious = isSuspiciousUrl(urlStr);
    const isSneaky = isSneakyFeatures(features);
    const isCrossOrigin = isCrossOriginExternal(urlStr);
    const targetHost = parseTargetHost(urlStr);

    // Detect popunders piggybacking on a real click (e.g. clicking Play on a video,
    // clicking blank space, or clicking a same-site thumbnail while JS opens an unrelated domain)
    const clickedDifferentHost =
      Boolean(lastClickedAnchorHost) &&
      Boolean(targetHost) &&
      getBaseDomain(targetHost) !== getBaseDomain(lastClickedAnchorHost);

    const isHijackedClickPopunder =
      isCrossOrigin &&
      !lastClickedWasInteractiveButton &&
      (lastClickedWasVideoOrBlank || clickedDifferentHost);

    // Detect blank-window popunder pattern: window.open('', '_blank') followed by w.location = adUrl
    const isBlankPopunder =
      (!urlStr || urlStr === 'about:blank') &&
      (isUnprompted || isSneaky || lastClickedWasVideoOrBlank || Boolean(lastClickedAnchorHost));

    if (isUnprompted || isSuspicious || isSneaky || isHijackedClickPopunder || isBlankPopunder) {
      const reason = isSuspicious
        ? 'suspicious_domain'
        : isHijackedClickPopunder
        ? 'click_hijack_popunder'
        : isBlankPopunder
        ? 'blank_popunder'
        : isSneaky
        ? 'sneaky_window_features'
        : 'unprompted_open';
      reportBlockedPopup(urlStr, reason);
      return createDummyWindow(urlStr);
    }

    return nativeWindowOpen(url, target, features);
  };

  try {
    Object.defineProperty(wrappedWindowOpen, 'toString', {
      value: () => 'function open() { [native code] }',
      configurable: true
    });
  } catch {}

  try {
    window.open = wrappedWindowOpen;
  } catch {}

  // 3. Intercept synthetic <a target="_blank">.click() popunders (BetterJsPop / PopUnderJS technique)
  const nativeAnchorClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    if (isDisabled() || isCurrentTrusted) {
      return nativeAnchorClick.call(this);
    }

    // Never interfere with genuine file downloads
    if (this.hasAttribute('download')) {
      return nativeAnchorClick.call(this);
    }

    const href = this.href || '';
    if (href && !isTrustedTarget(href)) {
      const isBlankTarget = (this.target || '').toLowerCase() === '_blank';
      const isCrossOrigin = isCrossOriginExternal(href);
      const isSuspicious = isSuspiciousUrl(href);
      const isDetached = !this.isConnected;
      const timeSinceAction = Date.now() - lastUserActionTimestamp;

      // Hidden/detached cross-origin _blank anchor or suspicious ad URL
      if (
        isSuspicious ||
        (isBlankTarget && isCrossOrigin && (isDetached || timeSinceAction > 1500 || lastClickedWasVideoOrBlank))
      ) {
        reportBlockedPopup(href, isSuspicious ? 'synthetic_anchor_ad' : 'synthetic_anchor_popunder');
        return;
      }
    }

    return nativeAnchorClick.call(this);
  };

  // 4. Intercept detached hidden <form target="_blank">.submit() popunders
  const nativeFormSubmit = HTMLFormElement.prototype.submit;
  HTMLFormElement.prototype.submit = function (this: HTMLFormElement) {
    if (!isDisabled() && !isCurrentTrusted) {
      const action = this.action || '';
      const isBlankTarget = (this.target || '').toLowerCase() === '_blank';
      if (
        action &&
        !isTrustedTarget(action) &&
        (isSuspiciousUrl(action) || (!this.isConnected && isBlankTarget && isCrossOriginExternal(action)))
      ) {
        reportBlockedPopup(action, 'synthetic_form_popunder');
        return;
      }
    }
    return nativeFormSubmit.call(this);
  };

  // 5. Defuse notorious popunder / adult ad loader globals safely on non-trusted sites
  if (!isCurrentTrusted) {
    try {
      const noopQueue = { push: () => 0 };
      for (const prop of ['BetterJsPop', 'popns']) {
        if (!(prop in window)) {
          Object.defineProperty(window, prop, {
            configurable: true,
            get: () => noopQueue,
            set: () => {}
          });
        }
      }
    } catch {}
  }

  // 6. Zero-Reflow Incremental Anti-Clickjacking & Video-Player Overlay Neutralizer
  const UI_FRAMEWORK_EXEMPT_REGEX =
    /ms-Layer|ms-Overlay|ms-Modal|ms-Callout|fluent|MuiBackdrop|MuiModal|cdk-overlay|modal-backdrop|dialog-backdrop|chakra-portal|radix|ytp-|vjs-|plyr|jw-/;

  function isExemptElement(el: HTMLElement): boolean {
    if (el.id?.startsWith('adshredder-')) return true;
    if (el.id === 'fb-root' || el.id?.includes('facebook')) return true;
    const classStr = typeof el.className === 'string' ? el.className : '';
    if (classStr && (classStr.includes('fb_') || UI_FRAMEWORK_EXEMPT_REGEX.test(classStr))) {
      return true;
    }
    const role = el.getAttribute('role');
    if (role === 'dialog' || role === 'presentation' || el.getAttribute('aria-modal') === 'true') {
      return true;
    }
    if (el.tagName === 'IFRAME') {
      const src = (el as HTMLIFrameElement).src || '';
      if (src.includes('facebook.com') || src.includes('google.com') || src.includes('cloudflare.com')) {
        return true;
      }
    }
    return false;
  }

  function neutralizeOverlay(el: HTMLElement, reason: string) {
    el.style.setProperty('display', 'none', 'important');
    el.style.setProperty('pointer-events', 'none', 'important');
    el.setAttribute('data-adshredder-neutralized', 'true');
    reportBlockedPopup((el as HTMLAnchorElement).href || 'clickjack_overlay', reason);
  }

  function inspectCandidateElement(el: HTMLElement, videoRects: DOMRect[]) {
    if (!el.isConnected || el.hasAttribute('data-adshredder-neutralized')) return;
    const tag = el.tagName;
    if (tag !== 'DIV' && tag !== 'A' && tag !== 'SPAN' && tag !== 'IFRAME') return;
    if (isExemptElement(el)) return;

    // Fast path: check textContent (O(1), NO layout reflow unlike innerText!)
    if (el.textContent && el.textContent.trim().length > 0) return;

    // Fast path: skip elements containing real media or interactive controls (unless it's a bare <a>)
    if (tag !== 'A' && el.querySelector('video, canvas, input, textarea, select')) return;

    // Cheap inline/attribute pre-filter before calling getComputedStyle
    const inlinePos = el.style.position;
    const inlineZ = el.style.zIndex;
    const isSuspiciousAnchor =
      tag === 'A' &&
      ((el as HTMLAnchorElement).target === '_blank' || isSuspiciousUrl((el as HTMLAnchorElement).href));
    const isDirectBodyChild = el.parentElement === document.body;

    if (!inlinePos && !inlineZ && !isSuspiciousAnchor && !isDirectBodyChild && videoRects.length === 0) {
      return;
    }

    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.pointerEvents === 'none') return;
    if (style.position !== 'fixed' && style.position !== 'absolute') return;

    const zIndex = parseInt(style.zIndex, 10) || 0;
    const isTransparent =
      parseFloat(style.opacity) < 0.08 ||
      style.backgroundColor === 'transparent' ||
      style.backgroundColor === 'rgba(0, 0, 0, 0)';

    if (!isTransparent) return;

    const rect = el.getBoundingClientRect();
    if (rect.width < 120 || rect.height < 80) return;

    // Trap Type A: Full-viewport invisible clickjack trap (zIndex >= 100 or high z-index)
    const isFullScreen =
      rect.width >= window.innerWidth * 0.85 && rect.height >= window.innerHeight * 0.85;

    if (
      isFullScreen &&
      (zIndex > 99999 || (zIndex >= 100 && (tag === 'A' || style.cursor === 'pointer' || isDirectBodyChild)))
    ) {
      neutralizeOverlay(el, 'transparent_fullscreen_trap');
      return;
    }

    // Trap Type B: Invisible click-hijack layer directly covering a <video> player
    if (videoRects.length > 0 && (tag === 'A' || style.cursor === 'pointer' || zIndex >= 10)) {
      for (const vr of videoRects) {
        if (vr.width < 150 || vr.height < 100) continue;
        const overlapW = Math.max(0, Math.min(rect.right, vr.right) - Math.max(rect.left, vr.left));
        const overlapH = Math.max(0, Math.min(rect.bottom, vr.bottom) - Math.max(rect.top, vr.top));
        const overlapRatio = (overlapW * overlapH) / (vr.width * vr.height);
        if (overlapRatio >= 0.65 && (tag === 'A' || !el.querySelector('button'))) {
          neutralizeOverlay(el, 'video_player_clickjack');
          return;
        }
      }
    }
  }

  // Incremental mutation queue (eliminates O(N) full-DOM scans on every mutation)
  const pendingNodes = new Set<HTMLElement>();
  let scanScheduled = false;
  const MAX_NODES_PER_BATCH = 120;

  function flushPendingScan() {
    scanScheduled = false;
    if (isCurrentTrusted || isDisabled() || pendingNodes.size === 0) {
      pendingNodes.clear();
      return;
    }

    const videos = Array.from(document.querySelectorAll('video'));
    const videoRects = videos
      .map((v) => v.getBoundingClientRect())
      .filter((r) => r.width >= 150 && r.height >= 100);

    let processed = 0;
    for (const el of pendingNodes) {
      pendingNodes.delete(el);
      inspectCandidateElement(el, videoRects);
      processed++;
      if (processed >= MAX_NODES_PER_BATCH) break;
    }

    if (pendingNodes.size > 0) {
      scheduleScan();
    }
  }

  function scheduleScan() {
    if (scanScheduled) return;
    scanScheduled = true;
    setTimeout(flushPendingScan, 100);
  }

  function enqueueElementTree(node: Node) {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName;
    if (tag === 'DIV' || tag === 'A' || tag === 'SPAN' || tag === 'IFRAME') {
      pendingNodes.add(el);
    }
    // Check shallow overlay children (e.g., wrapper div containing invisible <a>)
    if (el.childElementCount > 0 && el.childElementCount <= 15) {
      const candidates = el.querySelectorAll('a[target="_blank"], div[style*="fixed"], div[style*="absolute"], iframe');
      for (let i = 0; i < Math.min(candidates.length, 20); i++) {
        pendingNodes.add(candidates[i] as HTMLElement);
      }
    }
  }

  // Site-specific annoyance cleanup for fuq.com (splash blur / scroll lock)
  const isFuqSite = currentHostname === 'fuq.com' || currentHostname.endsWith('.fuq.com');
  function cleanFuqAnnoyances() {
    if (!isFuqSite || isDisabled()) return;
    if (document.documentElement?.classList.contains('blurred')) {
      document.documentElement.classList.remove('blurred');
    }
    const splash = document.getElementById('splash-page');
    if (splash) splash.style.setProperty('display', 'none', 'important');
    if (document.body?.classList.contains('modal-open')) {
      document.body.style.setProperty('overflow', 'auto', 'important');
    }
  }

  function runInitialScan() {
    cleanFuqAnnoyances();
    if (isCurrentTrusted || isDisabled()) return;

    const initialTargets = document.querySelectorAll(
      'body > div, body > a, body > iframe, a[target="_blank"][style*="position"], div[style*="z-index"]'
    );
    for (let i = 0; i < Math.min(initialTargets.length, MAX_NODES_PER_BATCH); i++) {
      pendingNodes.add(initialTargets[i] as HTMLElement);
    }
    if (pendingNodes.size > 0) scheduleScan();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', runInitialScan, { once: true });
  } else {
    runInitialScan();
  }

  if (!isCurrentTrusted) {
    const startObserver = () => {
      const root = document.documentElement;
      if (!root) return;
      const observer = new MutationObserver((mutations) => {
        if (isDisabled()) return;
        if (isFuqSite) cleanFuqAnnoyances();

        for (const m of mutations) {
          for (let i = 0; i < m.addedNodes.length; i++) {
            enqueueElementTree(m.addedNodes[i]);
          }
        }
        if (pendingNodes.size > 0) scheduleScan();
      });
      observer.observe(root, { childList: true, subtree: true });
    };

    if (document.documentElement) {
      startObserver();
    } else {
      document.addEventListener('DOMContentLoaded', startObserver, { once: true });
    }
  }

  // 7. Dedicated YouTube Ad Handler (ONLY initialized on youtube.com — 0 timers elsewhere!)
  const isYouTube = currentHostname === 'youtube.com' || currentHostname.endsWith('.youtube.com');
  if (isYouTube) {
    let wasMutedByAdShredder = false;
    let isAcceleratingAd = false;
    let savedPlaybackRate = 1.0;

    const handleYouTubeAds = () => {
      const video = document.querySelector('video') as HTMLVideoElement | null;
      const moviePlayer = document.getElementById('movie_player') as any;

      // If AdShredder is toggled off, restore user's original playback state and exit
      if (isDisabled()) {
        if (video && isAcceleratingAd) {
          video.playbackRate = savedPlaybackRate;
          isAcceleratingAd = false;
        }
        if (video && wasMutedByAdShredder) {
          video.muted = false;
          wasMutedByAdShredder = false;
        }
        return;
      }

      const adShowing =
        document.querySelector('.ad-showing, .ad-interrupting, .ytp-ad-player-overlay') !== null ||
        (moviePlayer && typeof moviePlayer.classList?.contains === 'function' && moviePlayer.classList.contains('ad-showing'));

      if (adShowing) {
        // 1. Click native skip buttons immediately if rendered
        const skipButtons = document.querySelectorAll<HTMLElement>(
          '.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button, .ytp-ad-skip-button-slot button, .ytp-ad-preview-container'
        );
        skipButtons.forEach((btn) => {
          try { btn.click(); } catch {}
        });

        // 2. Invoke player skip API if supported
        if (moviePlayer && typeof moviePlayer.skipAd === 'function') {
          try { moviePlayer.skipAd(); } catch {}
        }

        // 3. Safely accelerate ad playback without crashing the MSE/hardware decoder
        if (video) {
          if (!isAcceleratingAd) {
            savedPlaybackRate = video.playbackRate > 0 && video.playbackRate <= 4 ? video.playbackRate : 1.0;
            isAcceleratingAd = true;
          }

          if (!video.muted) {
            wasMutedByAdShredder = true;
            video.muted = true;
          }

          if (video.playbackRate !== 16.0) {
            try { video.playbackRate = 16.0; } catch {}
          }

          // Only jump short buffered ad clips (< 180s) when metadata is ready
          if (
            video.readyState >= 2 &&
            video.duration &&
            isFinite(video.duration) &&
            video.duration < 180 &&
            video.duration > 1 &&
            video.currentTime < video.duration - 0.25
          ) {
            try {
              video.currentTime = video.duration - 0.1;
            } catch {}
          }
        }
      } else {
        // Restore the user's actual playback rate (e.g. 1.5x or 2x) and audio
        if (video && isAcceleratingAd) {
          if (video.playbackRate !== savedPlaybackRate) {
            video.playbackRate = savedPlaybackRate;
          }
          isAcceleratingAd = false;
        }
        if (video && wasMutedByAdShredder) {
          video.muted = false;
          wasMutedByAdShredder = false;
        }
      }

      // Dismiss anti-adblock modal if triggered
      const enforcementModal = document.querySelector('ytd-enforcement-message-view-model');
      if (enforcementModal) {
        enforcementModal.remove();
        document.querySelectorAll('tp-yt-iron-overlay-backdrop').forEach((el) => el.remove());
        if (document.body && document.body.style.overflow === 'hidden') {
          document.body.style.overflow = '';
        }
        if (video && video.paused) {
          video.play().catch(() => {});
        }
      }
    };

    setInterval(handleYouTubeAds, 100);
  }
})();
