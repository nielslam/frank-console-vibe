import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { FrankApi } from './frank-api';
import { TestingApi } from './testing-api';
import {
  AVAILABILITY_TEXT,
  Availability,
  TESTING_TOOLS,
  TestingTool,
  ToolId,
  availabilityFor,
  availabilityTone,
  flagEnabled,
  servletUrl,
} from './testing';
import { FfCode, FfPageBanner, FfPanel } from '@frankframework/ui-angular';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';
import { StatusChip } from './wearefrank/status-chip';

/**
 * `/testing`: één Testing-sectie voor Pipeline testen, ServiceListener testen, Larva, Ladybug en
 * legacy Ladybug. Toont per tool of hij herontworpen of ingebed is, waarom, en of hij voor deze
 * rol en instantie beschikbaar is. De server blijft beslissen; dit is alleen een voorcontrole.
 */
@Component({
  selector: 'app-testing-hub',
  imports: [FfCode, FfPageBanner, FfPanel, Icon, PageHeader, RouterLink, StatusChip],
  templateUrl: './testing-hub.html',
  styleUrls: ['./scheduling.css', './testing.css'],
})
export class TestingHub implements OnInit {
  private readonly api = inject(TestingApi);
  private readonly frank = inject(FrankApi);
  private readonly destroy = inject(DestroyRef);

  readonly tools = TESTING_TOOLS;
  readonly text = AVAILABILITY_TEXT;
  readonly tone = availabilityTone;
  readonly probed = signal<Partial<Record<ToolId, Availability>>>({});
  readonly redesigned = TESTING_TOOLS.filter((tool) => tool.integration === 'redesigned');
  readonly embedded = TESTING_TOOLS.filter((tool) => tool.integration === 'embedded');

  readonly availability = computed(() => {
    const permissions = this.frank.permissions();
    const probed = this.probed();
    const result = {} as Record<ToolId, Availability>;
    for (const tool of TESTING_TOOLS) {
      if (tool.id === 'test-pipeline')
        result[tool.id] = permissions.has('testPipeLine') ? 'available' : 'denied';
      else if (tool.id === 'test-service-listener')
        result[tool.id] = permissions.has('getServiceListeners') ? 'available' : 'denied';
      else result[tool.id] = probed[tool.id] ?? 'checking';
    }
    return result;
  });

  /** Lezen mag iedere consolerol; versturen alleen IbisTester. */
  readonly serviceReadOnly = computed(
    () =>
      this.frank.permissions().has('getServiceListeners') &&
      !this.frank.permissions().has('postServiceListener'),
  );

  ngOnInit(): void {
    this.api
      .constants()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe((constants) => {
        for (const tool of this.embedded) this.check(tool, constants);
      });
  }

  private check(tool: TestingTool, constants: Record<string, string> | null): void {
    if (flagEnabled(tool, constants) === false) {
      this.probed.update((current) => ({ ...current, [tool.id]: 'disabled' }));
      return;
    }
    this.api
      .probe(servletUrl(this.api.consoleBase, tool))
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe((status) =>
        this.probed.update((current) => ({ ...current, [tool.id]: availabilityFor(status) })),
      );
  }
}
