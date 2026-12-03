/**
 * AdShredder - Global & Regional Curated Rules Updater
 * Harvests verified ad-server, regional publisher sales-house ("Ströer"-class),
 * adult ad-exchange, popup-redirector, and tracker domains across DACH, Europe,
 * Americas, MENA, Iran, East/South/Southeast Asia, and Global SSPs.
 * Enforces a two-tier safety allowlist, strict ASCII validation, and subdomain deduplication.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Tier 1: Never block root OR any subdomain (core infra, auth, payments, mail, CDNs, dev, video)
const PROTECTED_SUBTREE_DOMAINS = new Set([
  'googleapis.com', 'gstatic.com', 'googleusercontent.com', 'googlevideo.com', 'ggpht.com',
  'youtube.com', 'ytimg.com', 'youtu.be',
  'github.com', 'githubusercontent.com', 'gitlab.com',
  'microsoft.com', 'live.com', 'office.com', 'outlook.com', 'microsoftonline.com', 'azureedge.net',
  'apple.com', 'icloud.com', 'mzstatic.com',
  'amazonaws.com', 'cloudfront.net', 'awsstatic.com',
  'cloudflare.com', 'cloudflareinsights.com', 'jsdelivr.net', 'unpkg.com', 'cdnjs.cloudflare.com',
  'facebook.com', 'fbcdn.net', 'instagram.com', 'whatsapp.com', 'messenger.com',
  'twitter.com', 'x.com', 'twimg.com', 'reddit.com', 'redd.it', 'redditstatic.com', 'redditmedia.com',
  'discord.com', 'discordapp.com', 'slack.com', 'notion.so', 'atlassian.net', 'jira.com', 'trello.com',
  'paypal.com', 'stripe.com', 'nowpayments.io', 'nowpayments.net', 'ko-fi.com',
  'coinbase.com', 'binance.com', 'kraken.com', 'wise.com', 'klarna.com',
  'proton.me', 'protonmail.com', 'wikipedia.org', 'wikimedia.org', 'mozilla.org', 'w3.org',
  'stackoverflow.com', 'netflix.com', 'spotify.com', 'twitch.tv', 'vimeo.com', 'dailymotion.com',
  'akamaihd.net', 'akamaized.net', 'fastly.net', 'gvt1.com', 'gvt2.com',
  'fuq.com', 'transfermarkt.de', 'transfermarkt.com'
]);

// Tier 2: Never block the EXACT root domain (major portals/publishers/email),
// while still allowing dedicated ad subdomains (e.g. pos.baidu.com, an.yandex.ru, ssp.seznam.cz)
const PROTECTED_ROOT_DOMAINS = new Set([
  'google.com', 'amazon.com', 'amazon.de', 'amazon.co.uk', 'amazon.co.jp', 'bing.com', 'msn.com',
  'yahoo.com', 'yahoo.co.jp', 'yimg.jp', 'yimg.com',
  'web.de', 'gmx.net', 'gmx.de', 't-online.de', 'spiegel.de', 'bild.de', 'welt.de', 'faz.net',
  'zeit.de', 'sueddeutsche.de', 'focus.de', 'chip.de', 'kicker.de', 'wetter.de', 'rtl.de',
  'prosieben.de', 'orf.at', 'srf.ch', 'blick.ch', '20min.ch', 'nzz.ch', 'golem.de', 'heise.de',
  'lemonde.fr', 'lefigaro.fr', 'orange.fr', 'free.fr', 'tf1.fr', 'canalplus.com',
  'elpais.com', 'elmundo.es', 'marca.com', 'as.com', 'uol.com.br', 'globo.com', 'sapo.pt',
  'repubblica.it', 'corriere.it', 'gazzetta.it', 'italiaonline.it',
  'nu.nl', 'telegraaf.nl', 'ad.nl', 'nos.nl',
  'onet.pl', 'wp.pl', 'interia.pl', 'gazeta.pl', 'o2.pl',
  'seznam.cz', 'blesk.cz', 'centrum.cz', 'idnes.cz', 'novinky.cz', 'csfd.cz', 'denik.cz',
  'yandex.ru', 'vk.com', 'mail.ru', 'rambler.ru', 'ok.ru',
  'baidu.com', 'baidustatic.com', 'qq.com', 'weibo.com', 'sina.com.cn', 'taobao.com', 'alibaba.com',
  'youku.com', 'iqiyi.com', '163.com', 'sohu.com', 'sogou.com', '360.cn', 'snssdk.com',
  'rakuten.co.jp', 'naver.com', 'daum.net', 'daumcdn.net', 'kakao.com', 'coupang.com',
  'hurriyet.com.tr', 'milliyet.com.tr', 'mynet.com', 'indiatimes.com', 'bbc.co.uk',
  'theguardian.com', 'nytimes.com', 'cnn.com', 'booking.com', 'ebay.com', 'aliexpress.com'
]);

// Core global, gaming SSP & adult ad exchange domains
const CORE_GLOBAL_AD_DOMAINS = [
  // 1. Gaming & .io Web-Game Ad Networks
  'adinplay.com', 'playwire.com', 'intergi.com', 'freestar.io', 'freestar.com',
  'nitropay.com', 'cpmstar.com', 'snigelweb.com', 'snigel.com', 'snigel.net',
  'venatus.com', 'venatusmedia.com', 'vntsm.com',

  // 2. Global Display, Video, Header-Bidding & Programmatic Exchanges
  'doubleclick.net', 'googlesyndication.com', 'googleadservices.com', '2mdn.net',
  'adservice.google.com', 'amazon-adsystem.com', 'criteo.com', 'criteo.net',
  'taboola.com', 'outbrain.com', 'outbrainimg.com', 'outbrain.org',
  'rubiconproject.com', 'telaria.com', 'springserve.com', 'pubmatic.com',
  'openx.net', 'openx.com', 'adnxs.com', 'adnxs-simple.com',
  'casalemedia.com', 'indexww.com', 'smartadserver.com', 'equativ.com',
  'media.net', 'inmobi.com', 'smaato.net', 'sovrn.com', 'lijit.com',
  'triplelift.com', '3lift.com', 'sharethrough.com', 'mgid.com', 'revcontent.com',
  'zedo.com', 'exponential.com', 'yieldmo.com', 'adroll.com', 'adform.net',
  'advertising.com', 'adblade.com', 'adcolony.com', 'applovin.com',
  'unityads.unity3d.com', 'vungle.com', 'chartboost.com', 'moatads.com',
  'iasds01.com', 'teads.tv', 'teads.com', 'teads-xo.com', 'ezoic.net', 'ezoic.com',
  'mediavine.com', 'adthrive.com', 'raptive.com', 'cafemedia.com',
  'infolinks.com', 'bidvertiser.com', 'seedtag.com', 'seedtag.net',
  'sulvo.com', 'sulvo.net', 'setupad.com', 'setupad.net', 'monumetric.com',
  'gumgum.com', 'undertone.com', 'kargo.com', 'connatix.com', 'aniview.com',
  'primis.tech', 'minute.ly', 'adskeeper.com', 'adskeeper.co.uk', 'adpushup.com',
  '33across.com', 'adhigh.net', 'adlightning.com', 'admanmedia.com', 'admixer.net',
  'adnami.io', 'adnuntius.com', 'adrecover.com', 'adsafeprotected.com', 'adswizz.com',
  'adtrue.com', 'bidswitch.net', 'contextweb.com', 'dotomi.com', 'emxdgt.com',
  'eyeota.net', 'flashtalking.com', 'fwmrm.net', 'imrworldwide.com', 'innovid.com',
  'kueezrtb.com', 'liadm.com', 'loopme.me', 'mathtag.com', 'mediamath.com',
  'mookie1.com', 'narrativ.com', 'nativo.com', 'netmng.com', 'nexac.com',
  'onetag-sys.com', 'optidigital.com', 'owneriq.net', 'ozonemedia.com',
  'the-ozone-project.com', 'pixfuture.net', 'rfihub.com', 'rkdms.com', 'rlcdn.com',
  'sascdn.com', 'servedby-buysellads.com', 'serving-sys.com', 'simpli.fi',
  'sitescout.com', 'skimresources.com', 'smartclip.net', 'sonobi.com',
  'spotxchange.com', 'stickyadstv.com', 'theadex.com', 'tidaltv.com',
  'tremorhub.com', 'turn.com', 'unrulymedia.com', 'vidazoo.com', 'vrtcal.com',
  'w55c.net', 'zemanta.com', 'zergnet.com', 'showheroes.com', 'vdo.ai',

  // 3. Adult & Tube Ad Exchanges, Banner CDNs & Native Widgets
  'exoclick.com', 'exoclick.net', 'exosrv.com', 'exdynsrv.com',
  'magsrv.com', 'realsrv.com', 'pemsrv.com', 'betterbannerscloud.com',
  'trafficjunky.com', 'trafficjunky.net', 'tjserving.com',
  'trafficstars.com', 'trafficstars.live', 'tsyndicate.com', 'tssrv.com',
  'juicyads.com', 'juicyads.adult', 'jads.co', 'jaicdn.com',
  'adspyglass.com', 'twinrdsrv.com', 'labadena.com',
  'ero-advertising.com', 'eroadvertising.com',
  'traffichaus.com', 'trafficfactory.biz', 'trafficholder.com',
  'adxpansion.com', 'hubtraffic.com', 'awempire.com', 'crakrevenue.com',
  'tubecorporate.com', 'clickaine.com', 'exoticads.com', 'adnium.com',
  'doublepimp.com', 'mediumpimpin.com', 'plugrush.com',
  'bngpt.com', 'xlirdr.com', 'mnaspm.com', 'mbsrv2.com', 'rmhfrtnd.com',
  'sacdnssedge.com', 'livejasmin.tv', 'cams.com', 'imlive.com', 'flirt4free.com',
  'xlovecam.com', 'wigetmedia.com', 'trafficbroker.com', 'trafficforce.com',
  'trafficshop.com', 'adultadworld.com', 'adultmoda.com', 'bitterstrawberry.com',
  'ero-adv.com', 'plugads.com', 'porngraph.com', 'sexad.net', 'topbucks.com',
  'vlexokrako.com'
];

// Curated regional "Ströers" (major national media sales houses, OOH/digital conglomerates & local SSPs)
const CORE_REGIONAL_AD_DOMAINS = [
  // DACH (Germany, Austria, Switzerland)
  'stroeerdigitalgroup.de', 'stroeerdigitalmedia.de', 'stroeermediabrands.de', 'stroeer.de', 'stroeer.com',
  'adalliance.de', 'ems.guj.de', 'emsservice.de', 'ip-deutschland.de',
  'mediaimpact.de', 'asadcdn.com',
  'bf-ad.net', 'bcn.group', 'burda-forward.de', 'forwardadgroup.de',
  'ad.71i.de', 'sevenonemedia.de',
  'iqdigital.de', 'iqm.de',
  'traffective.com', 'cdntrf.com',
  'yieldlove.com', 'yieldlove-ad-serving.net',
  'addefend.com',
  'adition.com', 'adition.de', 'adition.net', 'active-agent.com',
  'goldbach.com', 'goldbach-germany.de', 'goldbachdigital.ch', 'goldbachaudience.com',
  'ringier-advertising.ch', 'admeira.ch',
  'adworx.at', 'adverserve.net', 'purpur.media', 'austrianadnetwork.com',
  'oddsserve.com', 'tisoomi-services.com', 'k5a.io', 'omsnative.de',
  'adscale.de', 'adspirit.de', 'smartclip.de', 'plista.com', 'ligatus.com', 'lead-alliance.net',

  // France & Francophone
  'webediads.com', 'laplacemedia.com', 'ogury.com', 'ogury.io', 'sddan.com',
  'ayads.co', 'azerion.com', 'adux.com', 'quantum-advertising.com', 'invibes.com',
  'gamned.com', 'mozoo.com', 'hi-media.com', 'tf1pub.fr', 'm6pub.fr',
  'adstanding.com', 'heliumads.com', 'proxy.ads.canalplus-bo.net', 'weborama.fr', 'weborama.com',

  // Italy
  'manzoniadvertising.com', 'mediamond.it', 'piemmeonline.it', 'webads.it', 'webads.eu',
  'evolutionadv.it', '4wmarketplace.com', 'neodatagroup.com', 'leonardoadv.it',
  'tagadvertising.it', 'ad-hub.it', 'adasta.it',

  // Spain, Portugal & LATAM
  'e-planning.net', 'richaudience.com', 'sunmedia.tv', 'wemass.com', 'alayans.com',
  'smartclip.es', 'adsmovil.com', 'ads.globo.com', 'me.jsuol.com.br', 'ads.sapo.pt',

  // Netherlands & Benelux
  '360yield.com', 'optoutadvertising.com', 'optoutadserving.com', 'adcrowd.com',
  'daisycon.com', 'tradetracker.net', 'pexi.nl', 'adshim.com', 'massarius.com',

  // Poland
  'adocean.pl', 'rtbhouse.com', 'creativecdn.com', 'yieldbird.com', 'optad360.io',
  'adkontekst.pl', 'netsprint.eu', 'contentstream.pl', 'nextclick.pl', 'wtg-ads.com',
  'csr.onet.pl', 'ad.wp.pl', 'rek.www.wp.pl', 'ads.interia.pl', 'a.ib.gazeta.pl',

  // Czech, Slovak, Hungary & Romania
  'ssp.seznam.cz', 'c.seznam.cz', 'sklik.cz', 'cpex.cz', 'bbelements.com', 'r2b2.cz',
  'etargetnet.com', 'httpool.com', 'profitshare.ro', '2performant.com', 'adserver.ro',
  'adverticum.net', 'adaptivemedia.hu',

  // Russia & CIS
  'an.yandex.ru', 'yabs.yandex.ru', 'ads.adfox.ru', 'adfox.ru',
  'target.my.com', 'ad.mail.ru', 'r.mradx.net',
  'adriver.ru', 'betweendigital.com', 'soloway.ru', 'advmaker.net',
  'directadvert.ru', 'gnezdo.ru', 'smi2.net', 'teasernet.com', 'kadam.net',
  'hybrid.ai', 'buzzoola.com', 'moevideo.biz', 'nativeroll.tv', 'traforama.com', 'seedr.com',

  // Turkey
  'reklamstore.com', 'reklamz.com', 'reklamport.com', 'admatic.com.tr',
  'admost.com', 'wordego.com', 'medyanetads.com', 'adhood.com', 'virgul.com', 'adtarget.com.tr',

  // Arabic / MENA
  'dms-me.com', 'speakol.com', 'jubna.com', 'hsoub.com', 'arabyads.com',
  'adfalcon.com', 'epom.com', 'adarabi.com', 'adsocy.com', 'artimedia.tech',

  // Persian / Iran
  'yektanet.com', 'sabavision.com', 'mediaad.org', 'kaprila.com', 'tapsell.ir',
  'najva.com', 'adivery.com', 'deema.ir', 'sanjagh.pro', 'anetwork.ir',
  'clickyab.com', 'adro.co', 'adverge.ir', 'tavoos.net', 'chavosh.org',
  'pushe.co', 'adtrace.io', 'popupdl.ir', 'adnegah.net',

  // China (CN/TW/HK)
  'pos.baidu.com', 'cpro.baidu.com', 'dup.baidustatic.com', 'cpro.baidustatic.com',
  'eclick.baidu.com', 'cbjs.baidu.com', 'tanx.com', 'alimama.com', 'mmstat.com',
  'gdt.qq.com', 'l.qq.com', 'e.qq.com', 'pangle-global.com', 'pangolin-sdk-toutiao.com',
  'sax.sina.com.cn', 'mediav.com', 'lu.sogou.com', 'iclick.com',
  'ad.youku.com', 'adx-open-service.youku.com',

  // Japan
  'yads.c.yimg.jp', 'yads.yahoo.co.jp', 'yads.yjtag.yahoo.co.jp',
  'microad.jp', 'microad.net', 'geniee.co.jp', 'gssprt.jp', 'fluct.jp', 'adingo.jp',
  'i-mobile.co.jp', 'ad-stir.com', 'nend.net', 'zucks.net', 'dynalyst.jp',
  'aja-recommend.com', 'ad-generation.jp', 'socdm.com', 'gmossp-sp.jp', 'taxel.jp',
  'popin.cc', 'logly.co.jp', 'a8.net', 'accesstrade.net', 'adm.shinobi.jp',
  'anymind360.com', 'fout.jp',

  // Korea
  'siape.veta.naver.com', 'adcr.naver.com', 'tivan.naver.com',
  'adfit.daum.net', 'dable.io', 'widerplanet.com', 'realclick.co.kr',
  'mobon.net', 'megadata.co.kr', 'ads-partners.coupang.com',
  'acecounter.com', 'nhnace.com', 'cauly.co.kr', 'mezzo.co.kr',
  'nasmedia.co.kr', 'clickmon.co.kr', 'targetview.co.kr', 'adbay.co.kr',

  // India, Pakistan & Southeast Asia
  'clmbtech.com', 'adgebra.net', 'adasiaholdings.com', 'innity.com', 'innity.net',
  'admicro.vn', 'eclick.vn', 'adflex.vn', 'ambientplatform.vn', 'affle.com', 'verve.com'
];

// Core popunder, click-under & forced-redirect infrastructure
const CORE_POPUP_DOMAINS = [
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

// Core trackers, European telco/ID trackers & session recorders
const CORE_TRACKER_DOMAINS = [
  'scorecardresearch.com', 'quantserve.com', 'quantcount.com', 'moatpixel.com',
  'hotjar.com', 'hotjar.io', 'clarity.ms', 'crazyegg.com',
  'clicktale.net', 'mouseflow.com', 'fullstory.com', 'luckyorange.com',
  'inspectlet.com', 'statcounter.com', 'histats.com', 'mc.yandex.ru',
  'gemius.pl', 'top-fwz1.mail.ru', 'appsflyer.com', 'adjust.com',
  'chartbeat.com', 'chartbeat.net', 'newrelic.com', 'bam.nr-data.net',
  'omtrdc.net', '2o7.net', 'krxd.net', 'crwdcntrl.net', 'exelator.com',
  'agkn.com', 'everesttech.net', 'pippio.com', 'tapad.com', 'bkrtx.com',
  'bluekai.com', 'demdex.net', 'mxpnl.com', 'amplitude.com', 'heapanalytics.com',
  'kissmetrics.com', 'parsely.com', 'sail-horizon.com', 'tiqcdn.com',
  // DACH / EU Telco & Publisher Tracking Alliances
  'utiq.com', 'netid.de', 'ioam.de', 'ivwbox.de', 'nuggad.net',
  'meetrics.net', 'meetrics.de', 'id5-sync.com', 'liveramp.com', 'permutive.com',
  'hm.baidu.com', 'mon.snssdk.com'
];

const ASCII_DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

function isValidSafeDomain(d) {
  if (!d || typeof d !== 'string') return false;
  const clean = d.trim().toLowerCase().replace(/^\.+|\.+$/g, '');
  if (!ASCII_DOMAIN_RE.test(clean)) return false;
  if (clean.length > 253) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(clean)) return false;

  // Tier 2 exact root protection
  if (PROTECTED_ROOT_DOMAINS.has(clean)) return false;

  // Tier 1 full subtree protection
  for (const safe of PROTECTED_SUBTREE_DOMAINS) {
    if (clean === safe || clean.endsWith('.' + safe)) return false;
  }
  return true;
}

function deduplicateSubdomains(domains) {
  const unique = new Set();
  for (const d of domains) {
    if (isValidSafeDomain(d)) unique.add(d.trim().toLowerCase());
  }
  const result = [];
  for (const d of unique) {
    const parts = d.split('.');
    let coveredByParent = false;
    for (let i = 1; i < parts.length - 1; i++) {
      const parent = parts.slice(i).join('.');
      if (unique.has(parent)) {
        coveredByParent = true;
        break;
      }
    }
    if (!coveredByParent) result.push(d);
  }
  return result.sort();
}

async function fetchDomainRules(url, mode = 'abp') {
  try {
    const res = await fetch(url);
    if (!res.ok) {
      console.warn(`  [WARN] HTTP ${res.status} for ${url}`);
      return [];
    }
    const text = await res.text();
    const out = [];
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('!') || line.startsWith('#') || line.startsWith('[') || line.startsWith('@@')) {
        continue;
      }
      if (mode === 'plain') {
        if (isValidSafeDomain(line)) out.push(line.toLowerCase());
        continue;
      }
      const m = line.match(/^\|\|([a-z0-9.-]+\.[a-z]{2,24})\^(?:\$(.*))?$/i);
      if (!m) continue;
      const domain = m[1].toLowerCase();
      const opts = (m[2] || '').toLowerCase();
      if (
        opts.includes('domain=') ||
        opts.includes('badfilter') ||
        opts.includes('redirect') ||
        opts.includes('csp=') ||
        opts.includes('document') ||
        opts.includes('elemhide') ||
        opts.includes('~third-party')
      ) {
        continue;
      }
      if (isValidSafeDomain(domain)) out.push(domain);
    }
    return out;
  } catch (err) {
    console.warn(`  [WARN] Failed ${url}: ${err.message}`);
    return [];
  }
}

async function main() {
  console.log('Fetching global, adult, popup & worldwide regional adserver lists...');

  const [
    // Global & Adult
    adultAds,
    adguardBaseAds,
    adguardMobileAds,
    peterLowe,
    // Popups
    adultPopups,
    generalPopups,
    // Regional (DACH, Europe, MENA, Iran, Asia)
    elGermany,
    agGerman,
    agFrench,
    agSpanish,
    elSpanish,
    elItaly,
    agItalian,
    elDutch,
    agDutch,
    agPolish,
    majkiPolish,
    elCzech,
    roList,
    agCyrillicCommon,
    agTurkish,
    agChinese,
    agJapanese,
    krYousList,
    listeAr,
    persianAds,
    persianTrackers,
    indianList,
    abpVn
  ] = await Promise.all([
    fetchDomainRules('https://raw.githubusercontent.com/easylist/easylist/master/easylist_adult/adult_adservers.txt'),
    fetchDomainRules('https://raw.githubusercontent.com/AdguardTeam/AdguardFilters/master/BaseFilter/sections/adservers.txt'),
    fetchDomainRules('https://raw.githubusercontent.com/AdguardTeam/AdguardFilters/master/MobileFilter/sections/adservers.txt'),
    fetchDomainRules('https://pgl.yoyo.org/adservers/serverlist.php?hostformat=adblockplus&showintro=0&mimetype=plaintext'),

    fetchDomainRules('https://raw.githubusercontent.com/easylist/easylist/master/easylist_adult/adult_adservers_popup.txt'),
    fetchDomainRules('https://raw.githubusercontent.com/easylist/easylist/master/easylist/easylist_adservers_popup.txt'),

    fetchDomainRules('https://raw.githubusercontent.com/easylist/easylistgermany/master/easylistgermany/easylistgermany_adservers.txt'),
    fetchDomainRules('https://raw.githubusercontent.com/AdguardTeam/AdguardFilters/master/GermanFilter/sections/adservers.txt'),
    fetchDomainRules('https://raw.githubusercontent.com/AdguardTeam/AdguardFilters/master/FrenchFilter/sections/adservers.txt'),
    fetchDomainRules('https://raw.githubusercontent.com/AdguardTeam/AdguardFilters/master/SpanishFilter/sections/adservers.txt'),
    fetchDomainRules('https://easylist-downloads.adblockplus.org/easylistspanish.txt'),
    fetchDomainRules('https://raw.githubusercontent.com/easylist/easylistitaly/master/easylistitaly/easylistitaly_adservers.txt'),
    fetchDomainRules('https://raw.githubusercontent.com/AdguardTeam/AdguardFilters/master/ItalianFilter/sections/adservers.txt'),
    fetchDomainRules('https://easylist-downloads.adblockplus.org/easylistdutch.txt'),
    fetchDomainRules('https://raw.githubusercontent.com/AdguardTeam/AdguardFilters/master/DutchFilter/sections/adservers.txt'),
    fetchDomainRules('https://raw.githubusercontent.com/AdguardTeam/AdguardFilters/master/PolishFilter/sections/adservers.txt'),
    fetchDomainRules('https://raw.githubusercontent.com/MajkiIT/polish-ads-filter/master/polish-adblock-filters/adblock.txt'),
    fetchDomainRules('https://raw.githubusercontent.com/tomasko126/easylistczechandslovak/master/filters.txt'),
    fetchDomainRules('https://zoso.ro/pages/rolist.txt'),
    fetchDomainRules('https://raw.githubusercontent.com/AdguardTeam/AdguardFilters/master/CyrillicFilters/common-sections/adservers.txt'),
    fetchDomainRules('https://raw.githubusercontent.com/AdguardTeam/AdguardFilters/master/TurkishFilter/sections/adservers.txt'),
    fetchDomainRules('https://raw.githubusercontent.com/AdguardTeam/AdguardFilters/master/ChineseFilter/sections/adservers.txt'),
    fetchDomainRules('https://raw.githubusercontent.com/AdguardTeam/AdguardFilters/master/JapaneseFilter/sections/adservers.txt'),
    fetchDomainRules('https://raw.githubusercontent.com/yous/YousList/master/youslist.txt'),
    fetchDomainRules('https://easylist-downloads.adblockplus.org/Liste_AR.txt'),
    fetchDomainRules('https://raw.githubusercontent.com/MasterKia/PersianBlocker/main/PersianBlockerAds-Domains.txt', 'plain'),
    fetchDomainRules('https://raw.githubusercontent.com/MasterKia/PersianBlocker/main/PersianBlockerTrackers-Domains.txt', 'plain'),
    fetchDomainRules('https://easylist-downloads.adblockplus.org/indianlist.txt'),
    fetchDomainRules('https://raw.githubusercontent.com/abpvn/abpvn/master/filter/abpvn.txt')
  ]);

  const ads = deduplicateSubdomains([
    ...CORE_GLOBAL_AD_DOMAINS,
    ...adultAds,
    ...adguardBaseAds,
    ...adguardMobileAds,
    ...peterLowe
  ]);
  const adsSet = new Set(ads);

  const regionalRaw = deduplicateSubdomains([
    ...CORE_REGIONAL_AD_DOMAINS,
    ...elGermany,
    ...agGerman,
    ...agFrench,
    ...agSpanish,
    ...elSpanish,
    ...elItaly,
    ...agItalian,
    ...elDutch,
    ...agDutch,
    ...agPolish,
    ...majkiPolish,
    ...elCzech,
    ...roList,
    ...agCyrillicCommon,
    ...agTurkish,
    ...agChinese,
    ...agJapanese,
    ...krYousList,
    ...listeAr,
    ...persianAds,
    ...indianList,
    ...abpVn
  ]);
  // Avoid duplicating domains already covered in global ads ruleset
  const regional = regionalRaw.filter((d) => !adsSet.has(d));
  const regionalSet = new Set(regional);

  const popups = deduplicateSubdomains([
    ...CORE_POPUP_DOMAINS,
    ...adultPopups,
    ...generalPopups
  ]);

  const trackers = deduplicateSubdomains([
    ...CORE_TRACKER_DOMAINS,
    ...persianTrackers
  ]).filter((d) => !adsSet.has(d) && !regionalSet.has(d));

  const output = {
    updatedAt: new Date().toISOString().slice(0, 10),
    ads,
    regional,
    popups,
    trackers
  };

  const outPath = path.resolve(__dirname, 'domain_lists.json');
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2) + '\n', 'utf-8');

  const total = ads.length + regional.length + popups.length + trackers.length;
  console.log(
    `Saved domain_lists.json:\n` +
    `  global/adult ads : ${ads.length}\n` +
    `  regional Ströers : ${regional.length}\n` +
    `  popups/redirects : ${popups.length}\n` +
    `  trackers         : ${trackers.length}\n` +
    `  TOTAL UNIQUE     : ${total}`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
