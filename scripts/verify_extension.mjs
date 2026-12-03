/**
 * AdShredder by Mojo - Automated Build, DNR Schema & Behavioral Verification Suite
 */

import fs from 'fs';
import path from 'path';
import vm from 'vm';
import assert from 'assert';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');

const VALID_RESOURCE_TYPES = new Set([
  'main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'font',
  'object', 'xmlhttprequest', 'ping', 'csp_report', 'media', 'websocket',
  'webtransport', 'webbundle', 'other'
]);
const VALID_ACTIONS = new Set(['block', 'redirect', 'allow', 'upgradeScheme', 'modifyHeaders', 'allowAllRequests']);
const ASCII_DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;
const MUST_NOT_BLOCK = [
  'google.com', 'youtube.com', 'github.com', 'paypal.com', 'stripe.com',
  'nowpayments.io', 'outlook.com', 'reddit.com', 'fuq.com', 'ko-fi.com'
];

let passed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL: ${name}\n   -> ${err.message}`);
    process.exitCode = 1;
  }
}

console.log('\n1. Manifest & Dist Artifact Checks');
const manifestPath = path.join(distDir, 'manifest.json');
assert(fs.existsSync(manifestPath), 'dist/manifest.json missing');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));

test('Manifest V3 structure & all referenced files exist in dist/', () => {
  assert.strictEqual(manifest.manifest_version, 3);
  assert.strictEqual(manifest.version, '1.3.0');
  assert(manifest.permissions.includes('contextMenus'), 'contextMenus permission missing');
  assert.strictEqual(manifest.declarative_net_request.rule_resources.length, 4, 'Expected 4 modular DNR rulesets');
  assert(fs.existsSync(path.join(distDir, manifest.background.service_worker)));
  assert(fs.existsSync(path.join(distDir, manifest.action.default_popup)));
  for (const iconPath of Object.values(manifest.icons)) {
    assert(fs.existsSync(path.join(distDir, iconPath)), `Missing icon: ${iconPath}`);
  }
  for (const cs of manifest.content_scripts) {
    assert.strictEqual(cs.all_frames, true, 'Content scripts must have all_frames: true');
    assert.strictEqual(cs.match_about_blank, true, 'Content scripts must have match_about_blank: true');
    for (const f of [...(cs.js || []), ...(cs.css || [])]) {
      assert(fs.existsSync(path.join(distDir, f)), `Missing content asset: ${f}`);
    }
  }
  for (const rs of manifest.declarative_net_request.rule_resources) {
    assert(fs.existsSync(path.join(distDir, rs.path)), `Missing ruleset: ${rs.path}`);
  }
});

console.log('\n2. Chrome MV3 DeclarativeNetRequest Ruleset Validation');
let totalStaticRules = 0;
let totalDomains = 0;

for (const rs of manifest.declarative_net_request.rule_resources) {
  test(`Ruleset ${rs.id} conforms strictly to MV3 DNR schema`, () => {
    const rules = JSON.parse(fs.readFileSync(path.join(distDir, rs.path), 'utf-8'));
    assert(Array.isArray(rules) && rules.length > 0, `${rs.id} is empty`);
    const ids = new Set();
    for (const rule of rules) {
      assert(Number.isInteger(rule.id) && rule.id >= 1, `Invalid rule id: ${rule.id}`);
      assert(!ids.has(rule.id), `Duplicate rule id ${rule.id} in ${rs.id}`);
      ids.add(rule.id);
      assert(Number.isInteger(rule.priority) && rule.priority >= 1);
      assert(VALID_ACTIONS.has(rule.action?.type), `Invalid action type: ${rule.action?.type}`);
      const c = rule.condition;
      assert(c && typeof c === 'object');
      if (c.resourceTypes) {
        assert(Array.isArray(c.resourceTypes) && c.resourceTypes.length > 0);
        for (const rt of c.resourceTypes) {
          assert(VALID_RESOURCE_TYPES.has(rt), `Invalid resourceType: ${rt}`);
        }
      }
      if (c.domainType) {
        assert(c.domainType === 'firstParty' || c.domainType === 'thirdParty');
      }
      if (c.requestDomains) {
        assert(Array.isArray(c.requestDomains) && c.requestDomains.length > 0);
        for (const d of c.requestDomains) {
          assert(ASCII_DOMAIN_RE.test(d), `Invalid ASCII domain in ${rs.id}: ${d}`);
          assert(!MUST_NOT_BLOCK.includes(d), `Protected domain leaked into ${rs.id}: ${d}`);
        }
        totalDomains += c.requestDomains.length;
      }
    }
    totalStaticRules += rules.length;
  });
}

test('Rule count and domain coverage meet performance targets', () => {
  assert(totalStaticRules < 500, `Expected compact rule count, got ${totalStaticRules}`);
  assert(totalDomains >= 10000, `Expected >= 10000 covered domains, got ${totalDomains}`);
  const adsRules = JSON.parse(fs.readFileSync(path.join(distDir, 'rules/ruleset_ads.json'), 'utf-8'));
  const regRules = JSON.parse(fs.readFileSync(path.join(distDir, 'rules/ruleset_regional.json'), 'utf-8'));
  const allAdDomains = new Set([
    ...adsRules.flatMap((r) => r.condition.requestDomains || []),
    ...regRules.flatMap((r) => r.condition.requestDomains || [])
  ]);
  for (const mustBlock of [
    'stroeerdigitalgroup.de', 'adalliance.de', 'mediaimpact.de', 'goldbach.com',
    'iqdigital.de', 'traffective.com', 'ringier-advertising.ch', 'adworx.at',
    'oddsserve.com', 'teads-xo.com', 'webediads.com', 'manzoniadvertising.com',
    'e-planning.net', '360yield.com', 'adocean.pl', 'ssp.seznam.cz',
    'adfox.ru', 'reklamstore.com', 'yektanet.com', 'dms-me.com',
    'pos.baidu.com', 'yads.c.yimg.jp', 'adfit.daum.net', 'clmbtech.com', 'admicro.vn'
  ]) {
    assert(allAdDomains.has(mustBlock), `Missing key regional/global adserver: ${mustBlock}`);
  }
  console.log(`     (Verified ${totalDomains} domains packed into ${totalStaticRules} indexed DNR rules)`);
});

console.log('\n3. Cosmetic CSS Integrity Checks');
test('cosmetic.css has balanced syntax and no high-false-positive selectors', () => {
  const css = fs.readFileSync(path.join(distDir, 'content/cosmetic.css'), 'utf-8');
  assert(!css.includes('.rc-container'), 'False-positive .rc-container must be removed');
  assert(!css.includes('#debug-overlay'), 'False-positive #debug-overlay must be removed');
  assert(!css.includes('[id^="adm_"]'), 'False-positive [id^="adm_"] must be removed');
  assert(!css.includes('.video-ads.ytp-ad-module'), 'YouTube skip-breaking selector must be removed');
  assert(css.includes('iframe[src*="magsrv.com"]'), 'Missing adult ad-network cosmetic rules');
  assert(css.includes('.werbung,'), 'Missing .werbung cosmetic collapse rule');
  assert(css.includes('[data-ad-placement-note]'), 'Missing Transfermarkt ad-placement-note rule');
  assert(css.includes('.sdgSlotHull'), 'Missing Ströer SDG container rules');
  const openParens = (css.match(/\(/g) || []).length;
  const closeParens = (css.match(/\)/g) || []).length;
  assert.strictEqual(openParens, closeParens, 'Unbalanced parentheses in cosmetic.css');
  const openBraces = (css.match(/\{/g) || []).length;
  const closeBraces = (css.match(/\}/g) || []).length;
  assert.strictEqual(openBraces, closeBraces, 'Unbalanced braces in cosmetic.css');
});

console.log('\n4. Behavioral Tests for Main World Popunder & Click-Hijack Defuser');
test('main_world_defuser blocks popunders & synthetic anchors while allowing legitimate actions', () => {
  const code = fs.readFileSync(path.join(distDir, 'content/main_world_defuser.js'), 'utf-8');

  let nativeOpenCalls = [];
  let nativeAnchorClicks = 0;
  let nativeFormSubmits = 0;
  let blockedEvents = [];
  let offAttr = false;
  const listeners = new Map();

  function HTMLAnchorElement() {}
  HTMLAnchorElement.prototype.click = function () { nativeAnchorClicks++; };
  function HTMLFormElement() {}
  HTMLFormElement.prototype.submit = function () { nativeFormSubmits++; };

  const docEl = {
    hasAttribute: (name) => name === 'data-adshredder-off' ? offAttr : false,
    classList: { contains: () => false, remove: () => {} }
  };

  const sandbox = {
    URL,
    Date,
    Set,
    Array,
    Object,
    RegExp,
    Number,
    Boolean,
    Math,
    console,
    setTimeout: () => 0,
    setInterval: () => 0,
    CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    MutationObserver: class MutationObserver { observe() {} },
    HTMLAnchorElement,
    HTMLFormElement,
    document: {
      readyState: 'complete',
      documentElement: docEl,
      body: { classList: { contains: () => false }, style: {} },
      referrer: '',
      querySelectorAll: () => [],
      querySelector: () => null,
      getElementById: () => null,
      addEventListener: () => {}
    },
    window: null
  };

  const win = {
    location: { hostname: 'example-tube.com', href: 'https://example-tube.com/watch/123' },
    innerWidth: 1920,
    innerHeight: 1080,
    open(url, target, features) {
      nativeOpenCalls.push({ url, target, features });
      return { real: true };
    },
    addEventListener(evt, fn) {
      if (!listeners.has(evt)) listeners.set(evt, []);
      listeners.get(evt).push(fn);
    },
    dispatchEvent(evt) {
      if (evt.type === '__ADSHREDDER_POPUP_BLOCKED__') blockedEvents.push(evt.detail);
    },
    getComputedStyle: () => ({ display: 'block', pointerEvents: 'auto', position: 'static', zIndex: '0', opacity: '1', backgroundColor: '#fff' })
  };
  win.top = win;
  win.self = win;
  win.window = win;
  sandbox.window = win;

  vm.runInNewContext(code, sandbox);

  const fireTrustedClick = (target) => {
    for (const fn of listeners.get('click') || []) {
      fn({ type: 'click', isTrusted: true, target });
    }
  };

  // A. Stealth toString check
  assert.strictEqual(win.open.toString(), 'function open() { [native code] }');

  // B. Unprompted popup (no user gesture) -> BLOCKED
  const r1 = win.open('https://random-ad-site.xyz/offer', '_blank');
  assert.strictEqual(nativeOpenCalls.length, 0);
  assert.strictEqual(r1.closed, false);
  r1.location.href = 'https://redirect.xyz';
  r1.document.write('<script>1</script>');

  // C. Real click on <video>, then popunder opens unrelated burner domain -> BLOCKED
  fireTrustedClick({ tagName: 'VIDEO', closest: () => null });
  win.open('https://burner-domain-9912.top/cam', '_blank');
  assert.strictEqual(nativeOpenCalls.length, 0, 'Video-click popunder should be blocked');

  // D. Real click on <video>, then blank-window popunder -> BLOCKED
  win.open('about:blank', '_blank');
  assert.strictEqual(nativeOpenCalls.length, 0, 'Blank popunder after video click should be blocked');

  // E. Real click on same-site video link, JS hijacks click to open external burner domain -> BLOCKED
  fireTrustedClick({
    tagName: 'IMG',
    closest: (sel) => sel.includes('a[href]')
      ? { getAttribute: () => '/video/456', href: 'https://example-tube.com/video/456' }
      : null
  });
  win.open('https://unrelated-casino-promo.net/', '_blank');
  assert.strictEqual(nativeOpenCalls.length, 0, 'Different-host click-hijack popunder should be blocked');

  // F. Known adult ad-network URL even on button click -> BLOCKED
  fireTrustedClick({
    tagName: 'BUTTON',
    closest: (sel) => sel.includes('button') ? { tagName: 'BUTTON' } : null
  });
  win.open('https://a.magsrv.com/ad?idzone=12345', '_blank');
  assert.strictEqual(nativeOpenCalls.length, 0, 'Known ad-network URL should always be blocked');

  // G. Trusted OAuth/Payment popup -> ALLOWED
  win.open('https://accounts.google.com/o/oauth2/auth', '_blank');
  assert.strictEqual(nativeOpenCalls.length, 1, 'Trusted OAuth domain must be allowed');

  // H. Legitimate interactive button opening external site -> ALLOWED
  win.open('https://docs.example.org/help', '_blank');
  assert.strictEqual(nativeOpenCalls.length, 2, 'Legitimate button click should be allowed');

  // I. Synthetic detached <a target="_blank">.click() popunder -> BLOCKED
  const fakeAdAnchor = Object.assign(new HTMLAnchorElement(), {
    href: 'https://random-pop-network.biz/go',
    target: '_blank',
    isConnected: false,
    hasAttribute: () => false
  });
  fakeAdAnchor.click();
  assert.strictEqual(nativeAnchorClicks, 0, 'Detached cross-origin _blank anchor click must be blocked');

  // J. Legitimate file download anchor -> ALLOWED
  const legitDownload = Object.assign(new HTMLAnchorElement(), {
    href: 'https://cdn.example.org/export.pdf',
    target: '_blank',
    isConnected: false,
    hasAttribute: (attr) => attr === 'download'
  });
  legitDownload.click();
  assert.strictEqual(nativeAnchorClicks, 1, 'Genuine download anchor must be allowed');

  // K. Detached cross-origin <form target="_blank">.submit() -> BLOCKED
  const fakePopForm = Object.assign(new HTMLFormElement(), {
    action: 'https://random-pop-network.biz/offer',
    target: '_blank',
    isConnected: false
  });
  fakePopForm.submit();
  assert.strictEqual(nativeFormSubmits, 0, 'Detached cross-origin _blank form submit must be blocked');

  // L. Master OFF attribute immediately bypasses blocking
  offAttr = true;
  win.open('https://a.magsrv.com/test', '_blank');
  assert.strictEqual(nativeOpenCalls.length, 3, 'When data-adshredder-off is set, window.open must pass through');

  assert(blockedEvents.length >= 7, `Expected >= 7 blocked telemetry events, got ${blockedEvents.length}`);
});

console.log(`\nVerification Summary: ${passed} test groups passed.\n`);
