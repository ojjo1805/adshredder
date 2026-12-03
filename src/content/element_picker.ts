/**
 * AdShredder by Mojo - Element Picker
 * Interactive visual element selector inside a closed Shadow DOM.
 * Features a full-screen capture shield (works reliably over cross-origin iframes),
 * verified CSS selector generation, parent/child depth controls (buttons, ArrowUp/Down, Wheel),
 * right-click pre-locked launch, and direct "Collect for Report" support.
 */

/**
 * Verifies that a CSS selector is valid and actually matches the target element.
 */
function selectorMatchesTarget(selector: string, el: HTMLElement): boolean {
  if (!selector) return false;
  try {
    return el.matches(selector);
  } catch {
    return false;
  }
}

/**
 * Generates a verified, resilient CSS selector for any light-DOM element.
 * Exported so both ElementPicker and the Right-Click Report Collector share one engine.
 */
export function generateOptimalSelector(el: HTMLElement): string {
  const tag = el.tagName.toLowerCase();

  // 1. Stable ID (ignore long random/numeric hashes)
  if (el.id && !/\d{6,}/.test(el.id) && !/^[a-z0-9_-]{24,}$/i.test(el.id)) {
    const idSel = `#${CSS.escape(el.id)}`;
    if (selectorMatchesTarget(idSel, el)) return idSel;
  }

  // 2. For iframes, match by third-party ad src host when available
  if (tag === 'iframe') {
    const src = (el as HTMLIFrameElement).getAttribute('src') || '';
    if (src && /^https?:\/\//i.test(src)) {
      try {
        const host = new URL(src).hostname;
        if (host && host !== window.location.hostname) {
          const iframeSel = `iframe[src*="${CSS.escape(host)}"]`;
          if (selectorMatchesTarget(iframeSel, el)) return iframeSel;
        }
      } catch {}
    }
  }

  // 3. Stable semantic/ad attributes
  for (const attr of [
    'data-ad-placement-note',
    'data-ad-slot',
    'data-zoneid',
    'data-ad-zone',
    'data-slot',
    'data-testid',
    'aria-label'
  ]) {
    const val = el.getAttribute(attr);
    if (val && val.length > 0 && val.length <= 80 && !/\d{6,}/.test(val)) {
      const attrSel = `${tag}[${attr}="${CSS.escape(val)}"]`;
      if (selectorMatchesTarget(attrSel, el)) return attrSel;
    }
  }

  // 4. Meaningful non-ephemeral classes
  const classes = Array.from(el.classList).filter(
    (c) =>
      c.length >= 2 &&
      c.length <= 60 &&
      !/\d{5,}/.test(c) &&
      !/^(active|open|show|visible|selected|hover|focus|loaded|loading|hidden|sticky|fixed)$/i.test(c)
  );
  if (classes.length > 0) {
    const classSelector = classes.slice(0, 2).map((c) => `.${CSS.escape(c)}`).join('');
    const combined = `${tag}${classSelector}`;
    if (selectorMatchesTarget(combined, el)) return combined;
  }

  // 5. Hierarchical structural fallback (up to 4 levels, guaranteed to match el)
  const parts: string[] = [];
  let curr: HTMLElement | null = el;
  let depth = 0;

  while (curr && curr !== document.body && curr !== document.documentElement && depth < 4) {
    let part = curr.tagName.toLowerCase();
    if (curr.id && !/\d{6,}/.test(curr.id) && !/^[a-z0-9_-]{24,}$/i.test(curr.id)) {
      parts.unshift(`#${CSS.escape(curr.id)}`);
      break;
    }
    const parentEl: HTMLElement | null = curr.parentElement;
    if (parentEl) {
      const siblings = Array.from(parentEl.children).filter((c) => c.tagName === curr!.tagName);
      if (siblings.length > 1) {
        const index = siblings.indexOf(curr) + 1;
        part += `:nth-of-type(${index})`;
      }
    }
    parts.unshift(part);
    curr = parentEl;
    depth++;
  }

  return parts.join(' > ') || tag;
}

export class ElementPicker {
  private active = false;
  private container: HTMLDivElement | null = null;
  private shadow: ShadowRoot | null = null;
  private captureShield: HTMLDivElement | null = null;
  private highlightBox: HTMLDivElement | null = null;
  private tooltip: HTMLDivElement | null = null;
  private tooltipTagEl: HTMLSpanElement | null = null;
  private tooltipIdEl: HTMLSpanElement | null = null;
  private tooltipDescEl: HTMLDivElement | null = null;
  private modal: HTMLDivElement | null = null;
  private modalSelectorEl: HTMLDivElement | null = null;
  private modalMatchCountEl: HTMLDivElement | null = null;
  private currentTarget: HTMLElement | null = null;
  private childHistory: HTMLElement[] = [];
  private currentSelector = '';
  private onRuleCreated: (selector: string) => void;
  private onCollectReport?: (target: HTMLElement, selector: string) => void;

  constructor(
    onRuleCreated: (selector: string) => void,
    onCollectReport?: (target: HTMLElement, selector: string) => void
  ) {
    this.onRuleCreated = onRuleCreated;
    this.onCollectReport = onCollectReport;
    this.handleMouseMove = this.handleMouseMove.bind(this);
    this.handleClick = this.handleClick.bind(this);
    this.handleWheel = this.handleWheel.bind(this);
    this.handleKeyDown = this.handleKeyDown.bind(this);
    this.handleModalKeyDown = this.handleModalKeyDown.bind(this);
  }

  public start() {
    if (this.active) this.stop();
    this.active = true;
    this.childHistory = [];
    this.createUI();
    this.attachEvents();
  }

  /**
   * Launches the Element Picker already pre-locked onto a right-clicked target element,
   * immediately showing the highlight box and confirmation modal with ↑ Parent / ↓ Child controls.
   */
  public startWithTarget(target: HTMLElement) {
    if (!target || !target.isConnected || target === document.body || target === document.documentElement) {
      this.start();
      return;
    }
    if (this.active) this.stop();
    this.active = true;
    this.childHistory = [];
    this.createUI();
    if (this.captureShield) {
      this.captureShield.style.display = 'none';
    }
    this.updateHighlight(target, false);
    this.showConfirmationModal();
  }

  public stop() {
    if (!this.active) return;
    this.active = false;
    this.detachEvents();
    window.removeEventListener('keydown', this.handleModalKeyDown, { capture: true });
    if (this.container) {
      this.container.remove();
      this.container = null;
      this.shadow = null;
    }
    this.captureShield = null;
    this.highlightBox = null;
    this.tooltip = null;
    this.tooltipTagEl = null;
    this.tooltipIdEl = null;
    this.tooltipDescEl = null;
    this.modal = null;
    this.modalSelectorEl = null;
    this.modalMatchCountEl = null;
    this.currentTarget = null;
    this.childHistory = [];
  }

  private createUI() {
    this.container = document.createElement('div');
    this.container.id = 'adshredder-picker-root';
    this.container.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;z-index:2147483647;pointer-events:none;';

    this.shadow = this.container.attachShadow({ mode: 'closed' });

    const style = document.createElement('style');
    style.textContent = `
      * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
      .capture-shield {
        position: fixed;
        inset: 0;
        width: 100vw;
        height: 100vh;
        background: transparent;
        cursor: crosshair;
        pointer-events: auto;
        z-index: 2147483645;
      }
      .highlight-box {
        position: fixed;
        pointer-events: none;
        border: 2px solid #06b6d4;
        background: rgba(6, 182, 212, 0.22);
        box-shadow: 0 0 18px rgba(6, 182, 212, 0.8);
        transition: all 0.04s ease-out;
        z-index: 2147483646;
        display: none;
        border-radius: 4px;
      }
      .tooltip {
        position: fixed;
        background: #0f172a;
        color: #f8fafc;
        padding: 6px 12px;
        font-size: 12px;
        border-radius: 6px;
        border: 1px solid #1e293b;
        pointer-events: none;
        z-index: 2147483647;
        box-shadow: 0 4px 14px rgba(0,0,0,0.55);
        display: none;
        max-width: 400px;
        word-break: break-all;
      }
      .tooltip-tag { color: #38bdf8; font-weight: bold; }
      .tooltip-id { color: #e2e8f0; margin-left: 4px; }
      .tooltip-desc { color: #94a3b8; font-size: 11px; margin-top: 2px; }
      .modal-overlay {
        position: fixed;
        inset: 0;
        width: 100vw;
        height: 100vh;
        background: rgba(0,0,0,0.45);
        display: flex;
        align-items: flex-end;
        justify-content: center;
        padding-bottom: 28px;
        pointer-events: auto;
        z-index: 2147483647;
      }
      .modal-card {
        background: #0f172a;
        color: #fafafa;
        border: 1px solid #1e293b;
        border-radius: 12px;
        padding: 18px 20px;
        width: 480px;
        max-width: 94vw;
        box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.85);
        pointer-events: auto;
      }
      .modal-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 15px;
        font-weight: 700;
        color: #06b6d4;
        margin-bottom: 10px;
      }
      .depth-controls {
        display: flex;
        gap: 6px;
      }
      .btn-depth {
        background: #1e293b;
        color: #cbd5e1;
        border: 1px solid #334155;
        border-radius: 6px;
        padding: 4px 9px;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
      }
      .btn-depth:hover { background: #334155; color: #ffffff; }
      .modal-body {
        font-size: 13px;
        color: #94a3b8;
        margin-bottom: 14px;
        line-height: 1.5;
      }
      .selector-code {
        background: #020617;
        color: #38bdf8;
        padding: 9px 12px;
        border-radius: 6px;
        font-family: monospace;
        font-size: 12px;
        border: 1px solid #1e293b;
        margin-top: 8px;
        word-break: break-all;
      }
      .match-count {
        font-size: 11px;
        color: #64748b;
        margin-top: 6px;
      }
      .modal-actions {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
      }
      .modal-actions-right {
        display: flex;
        gap: 8px;
      }
      .btn {
        padding: 8px 14px;
        border-radius: 8px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        border: none;
        transition: all 0.15s ease;
        pointer-events: auto;
      }
      .btn-cancel { background: #1e293b; color: #e2e8f0; }
      .btn-cancel:hover { background: #334155; color: #ffffff; }
      .btn-collect {
        background: rgba(245, 158, 11, 0.14);
        color: #fbbf24;
        border: 1px solid rgba(245, 158, 11, 0.35);
      }
      .btn-collect:hover { background: rgba(245, 158, 11, 0.25); color: #fde68a; }
      .btn-shred {
        background: linear-gradient(135deg, #06b6d4 0%, #0d9488 100%);
        color: #ffffff;
        box-shadow: 0 0 14px rgba(6, 182, 212, 0.4);
      }
      .btn-shred:hover { background: linear-gradient(135deg, #0891b2 0%, #0f766e 100%); transform: translateY(-1px); }
    `;
    this.shadow.appendChild(style);

    // Full-screen glass capture shield intercepts hover & clicks even over cross-origin ad iframes!
    this.captureShield = document.createElement('div');
    this.captureShield.className = 'capture-shield';
    this.shadow.appendChild(this.captureShield);

    this.highlightBox = document.createElement('div');
    this.highlightBox.className = 'highlight-box';
    this.shadow.appendChild(this.highlightBox);

    this.tooltip = document.createElement('div');
    this.tooltip.className = 'tooltip';

    this.tooltipTagEl = document.createElement('span');
    this.tooltipTagEl.className = 'tooltip-tag';
    this.tooltipIdEl = document.createElement('span');
    this.tooltipIdEl.className = 'tooltip-id';
    this.tooltipDescEl = document.createElement('div');
    this.tooltipDescEl.className = 'tooltip-desc';

    this.tooltip.appendChild(this.tooltipTagEl);
    this.tooltip.appendChild(this.tooltipIdEl);
    this.tooltip.appendChild(this.tooltipDescEl);
    this.shadow.appendChild(this.tooltip);

    document.documentElement.appendChild(this.container);
  }

  private attachEvents() {
    if (this.captureShield) {
      this.captureShield.addEventListener('mousemove', this.handleMouseMove, { passive: true });
      this.captureShield.addEventListener('click', this.handleClick, { passive: false });
      this.captureShield.addEventListener('wheel', this.handleWheel, { passive: false });
    }
    window.addEventListener('keydown', this.handleKeyDown, { capture: true, passive: false });
  }

  private detachEvents() {
    if (this.captureShield) {
      this.captureShield.removeEventListener('mousemove', this.handleMouseMove);
      this.captureShield.removeEventListener('click', this.handleClick);
      this.captureShield.removeEventListener('wheel', this.handleWheel);
    }
    window.removeEventListener('keydown', this.handleKeyDown, { capture: true });
  }

  private getElementUnderCursor(clientX: number, clientY: number): HTMLElement | null {
    if (!this.captureShield) return null;
    this.captureShield.style.pointerEvents = 'none';
    const el = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
    this.captureShield.style.pointerEvents = 'auto';
    if (!el || el === document.documentElement || el === document.body || el === this.container) {
      return null;
    }
    return el;
  }

  private updateHighlight(target: HTMLElement, showTooltip: boolean) {
    this.currentTarget = target;
    this.currentSelector = generateOptimalSelector(target);
    const rect = target.getBoundingClientRect();

    if (this.highlightBox) {
      this.highlightBox.style.display = 'block';
      this.highlightBox.style.top = `${rect.top}px`;
      this.highlightBox.style.left = `${rect.left}px`;
      this.highlightBox.style.width = `${Math.max(rect.width, 4)}px`;
      this.highlightBox.style.height = `${Math.max(rect.height, 4)}px`;
    }

    if (this.modalSelectorEl) {
      this.modalSelectorEl.textContent = this.currentSelector;
    }

    if (this.modalMatchCountEl) {
      let count = 0;
      try {
        count = document.querySelectorAll(this.currentSelector).length;
      } catch {}
      this.modalMatchCountEl.textContent =
        `Matches ${count} element${count === 1 ? '' : 's'} • ${Math.round(rect.width)} × ${Math.round(rect.height)}px (use ↑ Parent if container box remains)`;
    }

    if (showTooltip && this.tooltip && this.tooltipTagEl && this.tooltipIdEl && this.tooltipDescEl) {
      this.tooltip.style.display = 'block';
      this.tooltipTagEl.textContent = `<${target.tagName.toLowerCase()}>`;
      this.tooltipIdEl.textContent = target.id ? `#${target.id}` : '';
      this.tooltipDescEl.textContent = `${Math.round(rect.width)} × ${Math.round(rect.height)}px — Click to Shred (↑/↓ or Scroll to resize)`;

      let top = rect.top - 44;
      let left = rect.left;
      if (top < 10) top = rect.bottom + 10;
      if (left + 300 > window.innerWidth) left = window.innerWidth - 310;
      if (left < 10) left = 10;

      this.tooltip.style.top = `${top}px`;
      this.tooltip.style.left = `${left}px`;
    }
  }

  private expandToParent() {
    if (!this.currentTarget) return;
    const parent = this.currentTarget.parentElement;
    if (!parent || parent === document.body || parent === document.documentElement) return;
    this.childHistory.push(this.currentTarget);
    this.updateHighlight(parent, !this.modal);
  }

  private shrinkToChild() {
    const prev = this.childHistory.pop();
    if (!prev || !prev.isConnected) return;
    this.updateHighlight(prev, !this.modal);
  }

  private handleMouseMove(e: MouseEvent) {
    if (!this.active || this.modal) return;
    const target = this.getElementUnderCursor(e.clientX, e.clientY);
    if (!target) {
      if (this.highlightBox) this.highlightBox.style.display = 'none';
      if (this.tooltip) this.tooltip.style.display = 'none';
      return;
    }

    if (target !== this.currentTarget) {
      this.childHistory = [];
      this.updateHighlight(target, true);
    }
  }

  private handleWheel(e: WheelEvent) {
    if (!this.active || this.modal) return;
    e.preventDefault();
    if (e.deltaY < 0) {
      this.expandToParent();
    } else if (e.deltaY > 0) {
      this.shrinkToChild();
    }
  }

  private handleClick(e: MouseEvent) {
    if (!this.active || this.modal) return;
    e.preventDefault();
    e.stopPropagation();

    if (!this.currentTarget) {
      const target = this.getElementUnderCursor(e.clientX, e.clientY);
      if (target) this.updateHighlight(target, false);
    }
    if (!this.currentTarget) return;
    this.showConfirmationModal();
  }

  private handleKeyDown(e: KeyboardEvent) {
    if (!this.active) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      this.stop();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      this.expandToParent();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      this.shrinkToChild();
    }
  }

  private handleModalKeyDown(e: KeyboardEvent) {
    if (!this.active) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      this.stop();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      this.expandToParent();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      this.shrinkToChild();
    }
  }

  private showConfirmationModal() {
    if (!this.shadow || !this.currentTarget) return;

    this.detachEvents();
    if (this.captureShield) this.captureShield.style.display = 'none';
    if (this.tooltip) this.tooltip.style.display = 'none';

    this.modal = document.createElement('div');
    this.modal.className = 'modal-overlay';

    const card = document.createElement('div');
    card.className = 'modal-card';

    const header = document.createElement('div');
    header.className = 'modal-header';

    const titleSpan = document.createElement('span');
    titleSpan.textContent = '⚡ AdShredder by Mojo';

    const depthControls = document.createElement('div');
    depthControls.className = 'depth-controls';

    const btnParent = document.createElement('button');
    btnParent.className = 'btn-depth';
    btnParent.type = 'button';
    btnParent.textContent = '↑ Parent';
    btnParent.title = 'Expand selection to outer wrapper';
    btnParent.addEventListener('click', (e) => {
      e.stopPropagation();
      this.expandToParent();
    });

    const btnChild = document.createElement('button');
    btnChild.className = 'btn-depth';
    btnChild.type = 'button';
    btnChild.textContent = '↓ Child';
    btnChild.title = 'Return to inner element';
    btnChild.addEventListener('click', (e) => {
      e.stopPropagation();
      this.shrinkToChild();
    });

    depthControls.appendChild(btnParent);
    depthControls.appendChild(btnChild);
    header.appendChild(titleSpan);
    header.appendChild(depthControls);

    const body = document.createElement('div');
    body.className = 'modal-body';
    body.appendChild(document.createTextNode('Permanently hide this element on '));
    const hostStrong = document.createElement('strong');
    hostStrong.textContent = window.location.hostname;
    body.appendChild(hostStrong);
    body.appendChild(document.createTextNode('?'));

    this.modalSelectorEl = document.createElement('div');
    this.modalSelectorEl.className = 'selector-code';
    this.modalSelectorEl.textContent = this.currentSelector;
    body.appendChild(this.modalSelectorEl);

    this.modalMatchCountEl = document.createElement('div');
    this.modalMatchCountEl.className = 'match-count';
    body.appendChild(this.modalMatchCountEl);

    // Populate match count + dimensions immediately
    this.updateHighlight(this.currentTarget, false);

    const actions = document.createElement('div');
    actions.className = 'modal-actions';

    if (this.onCollectReport) {
      const btnCollect = document.createElement('button');
      btnCollect.className = 'btn btn-collect';
      btnCollect.type = 'button';
      btnCollect.textContent = '🚩 Add to Queue';
      btnCollect.title = 'Save element diagnostics to Report Queue';
      btnCollect.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.currentTarget && this.onCollectReport) {
          this.onCollectReport(this.currentTarget, this.currentSelector);
        }
        this.stop();
      });
      actions.appendChild(btnCollect);
    } else {
      actions.appendChild(document.createElement('span'));
    }

    const actionsRight = document.createElement('div');
    actionsRight.className = 'modal-actions-right';

    const btnCancel = document.createElement('button');
    btnCancel.className = 'btn btn-cancel';
    btnCancel.type = 'button';
    btnCancel.textContent = 'Cancel (Esc)';
    btnCancel.addEventListener('click', (e) => {
      e.stopPropagation();
      this.stop();
    });

    const btnShred = document.createElement('button');
    btnShred.className = 'btn btn-shred';
    btnShred.type = 'button';
    btnShred.textContent = 'Shred Element';
    btnShred.addEventListener('click', (e) => {
      e.stopPropagation();
      this.onRuleCreated(this.currentSelector);
      this.stop();
    });

    actionsRight.appendChild(btnCancel);
    actionsRight.appendChild(btnShred);
    actions.appendChild(actionsRight);

    card.appendChild(header);
    card.appendChild(body);
    card.appendChild(actions);
    this.modal.appendChild(card);
    this.shadow.appendChild(this.modal);

    window.addEventListener('keydown', this.handleModalKeyDown, { capture: true });
  }
}
