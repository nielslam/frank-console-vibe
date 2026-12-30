import { Directive, TemplateRef, ViewContainerRef, effect, inject } from '@angular/core';
import { ViewMode } from '../settings/view-mode';

abstract class ViewOnly {
  private readonly template = inject(TemplateRef);
  private readonly container = inject(ViewContainerRef);
  protected readonly view = inject(ViewMode);
  private shown = false;
  protected abstract wanted(): boolean;
  private readonly sync = effect(() => {
    const show = this.wanted();
    if (show === this.shown) return;
    this.shown = show;
    if (show) this.container.createEmbeddedView(this.template);
    else this.container.clear();
  });
}

/** `<th *wfAdvancedOnly>Storage ID</th>`: alleen in de weergave Advanced. */
@Directive({ selector: '[wfAdvancedOnly]' })
export class AdvancedOnly extends ViewOnly {
  protected wanted(): boolean {
    return this.view.advanced();
  }
}

/** `<p *wfSimpleOnly>…</p>`: alleen in Simple (bijvoorbeeld een samenvatting die Advanced uitschrijft). */
@Directive({ selector: '[wfSimpleOnly]' })
export class SimpleOnly extends ViewOnly {
  protected wanted(): boolean {
    return this.view.simple();
  }
}
