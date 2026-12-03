/**
 * AdShredder by Mojo - DeclarativeNetRequest Manager
 * Manages multi-ruleset static filtering and dynamic allowAllRequests rules for whitelisting.
 */

export const STATIC_RULESET_IDS = [
  'ruleset_ads',
  'ruleset_regional',
  'ruleset_popups',
  'ruleset_trackers'
] as const;

const VALID_ASCII_DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

export class DNRManager {
  private static readonly DYNAMIC_RULE_BASE_ID = 100000;

  /**
   * Initializes static rulesets, dynamic whitelist rules, and native action badge mode.
   */
  public static async init(masterEnabled: boolean = true, whitelistedDomains: string[] = []) {
    await this.setMasterEnabled(masterEnabled);
    await this.syncWhitelist(whitelistedDomains);
  }

  /**
   * Enables or disables all static blocking rulesets cleanly.
   */
  public static async setMasterEnabled(enabled: boolean) {
    try {
      await chrome.declarativeNetRequest.updateEnabledRulesets({
        enableRulesetIds: enabled ? [...STATIC_RULESET_IDS] : [],
        disableRulesetIds: enabled ? [] : [...STATIC_RULESET_IDS]
      });
    } catch (err) {
      console.error('[AdShredder] Failed to toggle static DNR rulesets:', err);
    }

    try {
      await chrome.declarativeNetRequest.setExtensionActionOptions({
        displayActionCountAsBadgeText: enabled
      });
    } catch {
      // Optional on older Chromium builds
    }
  }

  /**
   * Synchronizes dynamic allowAllRequests rules with the user's domain whitelist.
   * Uses requestDomains on main_frame + sub_frame so top-level navigations AND all
   * descendant subresources on a whitelisted site bypass static blocking rules.
   */
  public static async syncWhitelist(whitelistedDomains: string[]) {
    try {
      const existingRules = await chrome.declarativeNetRequest.getDynamicRules();
      const removeRuleIds = existingRules.map((r) => r.id);

      const cleanDomains = Array.from(
        new Set(
          whitelistedDomains
            .map((d) => d.trim().toLowerCase())
            .filter((d) => VALID_ASCII_DOMAIN.test(d))
        )
      );

      const addRules: chrome.declarativeNetRequest.Rule[] = [];
      if (cleanDomains.length > 0) {
        addRules.push({
          id: this.DYNAMIC_RULE_BASE_ID,
          priority: 10000,
          action: {
            type: chrome.declarativeNetRequest.RuleActionType.ALLOW_ALL_REQUESTS
          },
          condition: {
            requestDomains: cleanDomains,
            resourceTypes: [
              chrome.declarativeNetRequest.ResourceType.MAIN_FRAME,
              chrome.declarativeNetRequest.ResourceType.SUB_FRAME
            ]
          }
        });
      }

      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds,
        addRules
      });
    } catch (err) {
      console.error('[AdShredder] Failed to sync whitelist rules:', err);
    }
  }
}
