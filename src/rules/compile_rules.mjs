/**
 * AdShredder - Offline Manifest V3 DNR Rules Compiler
 * Compiles curated domain lists and high-precision ad/tracker URL patterns into
 * 4 compact, indexed Chrome declarativeNetRequest static rulesets:
 *   1. ruleset_ads.json      - Global, gaming SSP & adult third-party ad exchanges
 *   2. ruleset_regional.json - Worldwide regional publisher sales houses ("Ströers") & local ad networks
 *   3. ruleset_popups.json   - Popunder, click-under, cam-affiliate & forced-redirect domains (incl. main_frame)
 *   4. ruleset_trackers.json - Trackers, telco/ID alliances & high-signal ad/VAST/popunder URL path patterns
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CHUNK_SIZE = 100;

const SUBRESOURCE_TYPES = [
  'sub_frame',
  'stylesheet',
  'script',
  'image',
  'font',
  'object',
  'xmlhttprequest',
  'ping',
  'csp_report',
  'media',
  'websocket',
  'other'
];

const POPUP_RESOURCE_TYPES = [
  'main_frame',
  'sub_frame',
  'script',
  'xmlhttprequest',
  'image',
  'media',
  'ping',
  'websocket',
  'other'
];

// Pure popunder/redirector infrastructure where even direct/noreferrer main_frame hits should be blocked
const HARD_POPUP_INFRA_DOMAINS = [
  'popads.net', 'popcash.net', 'propellerads.com', 'adsterra.com',
  'revenuehits.com', 'clickadu.com', 'adcash.com', 'hilltopads.net',
  'admaven.com', 'ad-maven.com', 'yllix.com', 'popmyads.com',
  'onclickalgo.com', 'onclickads.net', 'onclickperformance.com',
  'zeroredirect1.com', 'zeroredirect2.com', 'rtmark.net',
  'exdynsrv.com', 'exosrv.com', 'magsrv.com', 'realsrv.com', 'pemsrv.com',
  'tsyndicate.com', 'tssrv.com', 'jads.co', 'twinrdsrv.com',
  'bngpt.com', 'xlirdr.com', 'mnaspm.com', 'mbsrv2.com', 'rmhfrtnd.com',
  'trackvoluum.com', 'voluumtrk.com', 'popander.com', 'mxpopad.com',
  'prpops.com', 'propu.sh', 'pushame.com', 'dolohen.com',
  'alwingulla.com', 'gloyah.net', 'onmarshtompor.com', 'go.stripchat.com'
];

// High-precision third-party URL path patterns
const THIRD_PARTY_URL_PATTERNS = [
  '*/pagead/js/adsbygoogle.js',
  '*/adservice.google.*',
  '*/gpt.js',
  '*/prebid.js',
  '*/prebid*.js',
  '*/aip.js',
  '*/aiptag/*',
  '*://*/ads.js',
  '*://*/advertisement.js',
  '*://*/ad_banner.*',
  '*://*/popunder.js',
  '*://*/popunder*.js',
  '*://*/clickunder*.js',
  '*://*/popup.js?*ad*',
  '*://*/ad-provider.*',
  '*://*/adprovider.*',
  '*://*/*/adframe.*',
  '*://*/sponsor-banner.*',
  '*://*/*banner-ad*',
  '*://*/*adskeeper*',
  '*://*/exo_ad*',
  '*://*/exoclick*',
  '*://*/vast.xml*',
  '*://*/vpaid*.js'
];

// Unambiguous first-party or any-party ad plugin/analytics paths
const ANY_PARTY_URL_PATTERNS = [
  '*/wp-content/plugins/adrotate/*',
  '*/wp-content/plugins/ad-inserter/*',
  '||fuq.com/js/analytics*',
  '||t1.daumcdn.net/adfit/*',
  '*/addf/addefend.js*'
];

function chunkArray(arr, size) {
  const chunks = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

export function compileAllRulesets(outputDir = __dirname) {
  const listsPath = path.resolve(__dirname, 'domain_lists.json');
  const lists = JSON.parse(fs.readFileSync(listsPath, 'utf-8'));

  // 1. Ruleset: Global, Gaming & Adult Ads
  const adRules = [];
  let id = 1;
  for (const chunk of chunkArray(lists.ads || [], CHUNK_SIZE)) {
    adRules.push({
      id: id++,
      priority: 1,
      action: { type: 'block' },
      condition: {
        requestDomains: chunk,
        domainType: 'thirdParty',
        resourceTypes: SUBRESOURCE_TYPES
      }
    });
  }

  // 2. Ruleset: Worldwide Regional "Ströers" & Local Publisher Ad Networks
  const regionalRules = [];
  id = 1;
  for (const chunk of chunkArray(lists.regional || [], CHUNK_SIZE)) {
    regionalRules.push({
      id: id++,
      priority: 1,
      action: { type: 'block' },
      condition: {
        requestDomains: chunk,
        domainType: 'thirdParty',
        resourceTypes: SUBRESOURCE_TYPES
      }
    });
  }

  // 3. Ruleset: Popups & Popunders
  const popupRules = [];
  id = 1;
  const hardSet = new Set(HARD_POPUP_INFRA_DOMAINS);
  for (const chunk of chunkArray(HARD_POPUP_INFRA_DOMAINS, CHUNK_SIZE)) {
    popupRules.push({
      id: id++,
      priority: 2,
      action: { type: 'block' },
      condition: {
        requestDomains: chunk,
        resourceTypes: POPUP_RESOURCE_TYPES
      }
    });
  }
  const thirdPartyPopups = (lists.popups || []).filter((d) => !hardSet.has(d));
  for (const chunk of chunkArray(thirdPartyPopups, CHUNK_SIZE)) {
    popupRules.push({
      id: id++,
      priority: 2,
      action: { type: 'block' },
      condition: {
        requestDomains: chunk,
        domainType: 'thirdParty',
        resourceTypes: POPUP_RESOURCE_TYPES
      }
    });
  }

  // 4. Ruleset: Trackers, Telco/ID Alliances & URL Patterns
  const trackerRules = [];
  id = 1;
  for (const chunk of chunkArray(lists.trackers || [], CHUNK_SIZE)) {
    trackerRules.push({
      id: id++,
      priority: 1,
      action: { type: 'block' },
      condition: {
        requestDomains: chunk,
        domainType: 'thirdParty',
        resourceTypes: SUBRESOURCE_TYPES
      }
    });
  }
  for (const pattern of THIRD_PARTY_URL_PATTERNS) {
    trackerRules.push({
      id: id++,
      priority: 1,
      action: { type: 'block' },
      condition: {
        urlFilter: pattern,
        domainType: 'thirdParty',
        resourceTypes: ['script', 'sub_frame', 'xmlhttprequest', 'image', 'media', 'other']
      }
    });
  }
  for (const pattern of ANY_PARTY_URL_PATTERNS) {
    trackerRules.push({
      id: id++,
      priority: 1,
      action: { type: 'block' },
      condition: {
        urlFilter: pattern,
        resourceTypes: ['script', 'sub_frame', 'xmlhttprequest', 'image', 'ping', 'other']
      }
    });
  }

  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(path.join(outputDir, 'ruleset_ads.json'), JSON.stringify(adRules), 'utf-8');
  fs.writeFileSync(path.join(outputDir, 'ruleset_regional.json'), JSON.stringify(regionalRules), 'utf-8');
  fs.writeFileSync(path.join(outputDir, 'ruleset_popups.json'), JSON.stringify(popupRules), 'utf-8');
  fs.writeFileSync(path.join(outputDir, 'ruleset_trackers.json'), JSON.stringify(trackerRules), 'utf-8');

  return {
    adsDomains: (lists.ads || []).length,
    adsRules: adRules.length,
    regionalDomains: (lists.regional || []).length,
    regionalRules: regionalRules.length,
    popupDomains: HARD_POPUP_INFRA_DOMAINS.length + thirdPartyPopups.length,
    popupRules: popupRules.length,
    trackerDomains: (lists.trackers || []).length,
    trackerRules: trackerRules.length
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const stats = compileAllRulesets();
  console.log(
    `Compiled MV3 DNR rulesets:\n` +
    `  ads      : ${stats.adsDomains} domains (${stats.adsRules} rules)\n` +
    `  regional : ${stats.regionalDomains} domains (${stats.regionalRules} rules)\n` +
    `  popups   : ${stats.popupDomains} domains (${stats.popupRules} rules)\n` +
    `  trackers : ${stats.trackerDomains} domains + patterns (${stats.trackerRules} rules)`
  );
}
