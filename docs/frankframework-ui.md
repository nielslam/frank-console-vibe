# Frank!Console op de Frank!Framework UI-library

## Stand van de migratie

**Klaar (stap 1–3):** alle schermen gebruiken de library: shell, Adapter Status, Statistics, Instances,
Settings, configuraties, berichtopslag (lijst, foutgroepen, detail, actiedialoog als `ff-modal`), logging
(browser incl. Investigate-tijdvenster, logbestand, Log Settings, Add Logger), Environment Variables,
Connections, Testing (hub, Test a PipeLine, Test Service Listener, Larva/Ladybug), Scheduler, Monitors,
job- en triggerformulieren, het Advanced-overzicht met alle tools, Investigate, Impact preview en de
not-found/error-pagina's. De oude globale klassen `.btn`, `.banner*`, `.panel`, `.table`/`.table-scroll`,
`.empty-state`, `.skeleton`, `.page-header`, `.section-header` en `.modal` komen nergens meer voor en
zijn uit `styles.css` verwijderd, net als 17 ongebruikte token-aliassen. Zware routes (Adapter Status,
berichtopslag, Manage Configurations) laden lazy: initial JS 818 kB, totaal 906 kB (was 1,02 MB).

**Blijft van ons (bewust):** detailpaneel naast lijsten (12), instantiewisselaar (13), grafieken en
`wf-stat`, `wf-icon` (15), `wf-data-table`, de pager van de berichtopslag (50), het Columns-menu (39),
keuzes met uitleg per optie in Settings (26), het WebSocket-log (45), de keuzelijst met vinkjes in
triggers, twee bestandsinvoeren in Testing (48) en de `<pre>`-logweergave met regelnummers.

**Top-knelpunten voor de library-maintainers:**
1. `ff-page-banner` kiest zelf `role=alert` voor warning/error, ook voor vaste meldingen (21, 36).
2. `ff-form-field` overschrijft het `id` van het control; focus-bij-fout-code faalt stil (44).
3. `ff-select`: geen `disabled`-input, geen gecontroleerde modus, toegankelijke naam "waarde + label" (20, 41, 43).
4. Bundelgrootte: tailwind-variants/-merge runtime terwijl ui.css precompiled is (2, 30).
5. Rijke inhoud ontbreekt: `title`/`label` alleen tekst, geen beschrijvings-slot in `ff-page-header` (7, 37, 38).
6. Lege toestanden en iconen: `ff-empty-state` neemt alleen een rauwe `<svg>`; Lucide vs. eigen iconen (15, 25).

De console stapt over van eigen componenten (`src/app/wearefrank/`, ZWART-tokens in `src/styles.css`) naar
de WeAreFrank / Frank!Framework UI-library: `@frankframework/ui-angular` en `@frankframework/ui-styles`.
Bron: branch `black-action-colour` van [nielslam/ui](https://github.com/nielslam/ui/tree/black-action-colour),
commit `bda7b96` (zwarte in plaats van indigo actiekleur). Die staat niet op npm; de tarballs zijn
gevendord in `vendor/frankframework-ui/` (zie de README daar voor herbouwen en terugzetten naar npm).

Dit document beschrijft wat de library biedt, hoe onze componenten en klassen daarop afbeelden, wat
in stap 1–3 is omgezet, het (afgeronde) plan per schermgroep en de **knelpunten** die we onderweg tegenkomen.

## Stap 1: wat er nu staat

- **Pakketten**: `@frankframework/ui-angular` en `@frankframework/ui-styles` (0.1.0-next.3 @ bda7b96) via
  `file:vendor/…tgz`, plus peers `@angular/aria` en `@angular/cdk` (^22.2, zelfde lijn als Angular 22).
  Een `overrides`-regel laat ui-angular ook onze gevendorde ui-styles gebruiken.
- **Stijlen**: de precompiled `ui.css` en `fonts.css` van de library, geïmporteerd in `src/styles.css`
  (geen Tailwind in onze build, zie _Keuze: ui.css_). Google Fonts is weg: Inter, JetBrains Mono en
  Poppins komen self-hosted mee (`@fontsource`).
- **Lagen**: `@layer properties, theme, base, console, components, utilities;`. Onze eigen globale
  element- en klassestijlen staan in `console`: boven de preflight (`base`), onder de componentklassen
  van de library (`utilities`). Een `button[ff-button]` krijgt dus altijd de library-stijl; scoped
  componentstijlen (ongelaagd) winnen van alles.
- **Tokens**: onze oude namen (`--color-surface`, `--color-ink`, `--color-black`, `--color-danger-text`,
  `--radius`, `--font-ui` …) zijn nu aliassen naar `--ff-*`. Daardoor werken licht/donker en dichtheid
  van de library meteen in alle schermen. Eigen tokens die de library niet heeft: rijpadding van onze
  tabellen (`--row-pad-*`, `--space-card`), grafiekkleuren (`--chart-*`, nu ook op `--ff-*`) en `--scrim`.
- **Thema en dichtheid**: Console Settings → _Theme_ (System/Light/Dark, nieuw) en _Density_
  (Compact/Comfortable). `ViewMode` zet `data-theme` en `data-density` op `<html>`; een klein inline
  script in `index.html` doet dat al vóór de eerste paint (geen witte flits in donker). Density mapt
  1-op-1 op de library (`compact` = app-dichtheid uit Penpot, `comfortable` = grotere controls en
  Poppins-koppen). De standaard is nu **Compact** (library-advies voor apps); was Comfortable.
- **Shell** (`app.html/.css/.ts`): logo = `ff-app-logo product="frank"` (vierkant, geel "!"), menu-items
  = `a[ff-nav-item]` met `[current]` (zet `aria-current="page"`), broodkruimel = `nav[ff-breadcrumb]`,
  Menu-knop en Sign in/Try again = `ff-button`, meldingen = `ff-page-banner`, "Go to Adapter Status" =
  `a[ff-button] variant=secondary`. Lade op mobiel, focusbeheer, inert, Escape, instantiewisselaar,
  zoekpalet, rechten en clusterfuncties zijn ongewijzigd.
- **Gedeelde componenten** (selectors en API's gelijk gebleven, schermen hoeven niets te doen):

| Ons component        | Nu gebouwd op                                                                             | Opmerking                                                                                                                                                                                      |
| -------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `wf-page-header`     | `ff-page-header` (titel + `header-actions`)                                               | Contextregel blijft van ons (`.wf-page-header__context`): de library kent alleen een tekst-`description`, wij projecteren chips.                                                               |
| `wf-action-menu`     | `ff-menu-trigger` + `ff-menu` + `ff-menu-item` (CDK-menu)                                 | Toetsenbord, typeahead en focus-terug van de CDK; `danger` → `destructive`, `disabledReason` → `disabled` + `title` + kleine tekst. Menu staat in een overlay (pas in de DOM als het open is). |
| `wf-status-chip`     | `ff-tag` met tone + statusglyph (● ▲ ✕ ◐ ○)                                               | Niet `ff-status-badge`: die heeft alleen vaste labels, wij projecteren eigen tekst.                                                                                                            |
| `wf-dtap-chip`       | `ff-env-chip` (dev/test/acc/prod)                                                         | Andere stages (LOC, …) als neutrale `ff-tag` met eigen naam.                                                                                                                                   |
| `wf-data-table`      | `table[ff-table]`, `tr[ff-header-row]`, `th[ff-header-cell]`, `tr[ff-row]`, `td[ff-cell]` | Rijkeuze, detailpaneel, Simple/Advanced-kolommen en mobiele kaartweergave blijven van ons.                                                                                                     |
| `wf-detail-panel`    | eigen paneel; sluitknop = `ff-icon-button`                                                | Library heeft geen paneel naast een lijst dat op smal scherm een lade wordt.                                                                                                                   |
| `app-confirm-dialog` | `ff-modal layout="confirm"` + `ff-button` + `ff-page-banner`                              | Gevolg = `subtitle` (dus `aria-describedby`), focus start op Cancel, achtergrondklik sluit niet.                                                                                               |

## Stap 2: overzicht- en configuratieschermen

Omgezet: Adapter Status (incl. volglijst, Needs attention, KPI's, filters, All instances, detail),
adapterstatistiek, Statistics, Instances, Console Settings, het zoekpalet (stijl) en de configuratieschermen
(Manage, Versions, Show Configuration, Upload).

- **Knoppen**: alle `.btn` in deze schermen → `button/a[ff-button]` (primary/secondary/ghost/
  danger-outline, `size="sm"` in tabellen en detail). Foutopslag-taak: `danger-outline` + `ff-count-badge`.
- **Meldingen**: `.banner--*` → `ff-page-banner` (titel = kernzin, inhoud = toelichting/knop).
- **Vlakken**: `.panel` → `[ff-panel]`; matrix op Instances in `ff-card [flush]`; vergelijken van
  versies in `section[ff-page-section]`.
- **Tabellen**: `.table`/`.table-scroll`/eigen volglijsttabel/matrix → `table[ff-table]` met
  `ff-header-row/-cell`, `ff-row`, `ff-cell` (kind `mono`/`muted`/`actions`) in `ff-table-container`.
  Statistics sorteert met de sorteerknop van `th[ff-header-cell] [sort]`.
- **Formulieren**: filters op Adapter Status, Show Configuration, versievergelijking, datasource bij
  upload en Start page → `ff-form-field` + `ff-select`; zoekvelden → `ff-search`; Replicas, Pipe order,
  Quick sort en Loaded/Original → `ff-segmented-control`; Theme → `ff-radio-group`; Remember recent →
  `ff-toggle`; Refresh interval → `input[ff-input]` in `ff-form-field` met `[error]`; uploadopties →
  `ff-checkbox`; bestand → `ff-file-drop-area`; uploadvoortgang → `ol[ff-stepper]`.
- **Leeg/laden**: `.empty-state` → `ff-empty-state`; `.skeleton` → `ff-skeleton shape="block"`.
- **Overig**: `.code-chip` → `code[ff-code]`, sneltoets in de zoekknop → `kbd[ff-kbd]`, eigen
  `<header class="page-header">` op configuratieschermen → `wf-page-header`.
- **Kleuren**: hardgecodeerde `#fff`/`#000`/`#555`/`rgba()` in deze schermen (investigate-panel,
  instances, adapter-status, configuration-upload, zoekpalet) → `--ff-*`-tokens.
- **Opgelost uit stap 1**: de _Investigate_-uitklapper was in donker dim (fallback `#555` op een
  niet-bestaand token) → `--ff-color-text-primary`. Dubbel actief menu op /settings: het tweede item
  “Console Settings” onderaan is weg; Settings staat alleen onder Management.

**Nog van ons in deze schermen** (op tokens): grafieken en `wf-stat`, `wf-data-table` +
detailpaneel, instantiewisselaar, zoekpalet (structuur; zie knelpunten), replica-`<details>`,
winkellinks per receiver (`.store-link`), Investigate-blok, diff-weergave van versies, KPI-strook in
Simple, keuzes mét uitleg per optie in Console Settings (View, Density, Default instance), toast van
het zoekpalet en van Investigate.

## Stap 3: overige schermen en opruimen

Omgezet: berichtopslag, logging, Environment Variables, Connections, Testing, planning, Advanced en
alle tools, Investigate/Impact (kleuren), not-found/error en de laad-skeletten van de shell.

- **Knoppen/meldingen/vlakken/leeg/laden**: zoals stap 2. Icoonknoppen (pad kopiëren, sessiesleutel of
  trigger verwijderen) → `ff-icon-button`. Advanced-tegels → `li[ff-panel]`, Log Settings-secties → `ff-card`.
- **Tabellen**: alle resterende tabellen → `ff-table` (ook "Show as table" van de grafieken).
- **Formulieren**: alle selects → `ff-select` (opties via `toOptions()` in `scheduling.ts`); zoekvelden →
  `ff-search`; tekst/getal/datum → `input[ff-input]`, berichten/SQL → `textarea[ff-textarea]`, alles in
  `ff-form-field` met `help` en `[error]`; vinkjes → `ff-checkbox`; Group by error → `ff-toggle`;
  triggerfilter → `ff-radio-group`; bestanden in JMS/Liquibase → `ff-file-drop-area`.
- **Tabs**: Environment Variables → `[ff-tabs]` (zie 42).
- **Dialoog**: berichtactie → `ff-modal layout="confirm"` met typ-om-te-bevestigen in een `ff-form-field`.
- **Overig**: `dl.facts` in Advanced → `dl[ff-key-value-list]`; query-uitvoer en SQL → `ff-code-block`;
  `<code>` → `code[ff-code]`.
- **Opruimen**: globale `.btn*`, `.panel`, `.page-header`, `.section-header`, `.banner*`, `.table*`,
  `.empty-state*`, `.skeleton` (+ keyframes) en `.modal*` weg uit `styles.css`; ongebruikte aliassen weg
  (`--color-indigo*`, `--color-success-tint/-soft/-border`, `--color-warn-tint/-border`,
  `--color-danger-border`, `--color-dtap-*`, `--color-black-hover`, `--row-pad-y`, `--space-card`,
  `--table-font-size`). Dode CSS uit scherm-CSS weg; Advanced en planning hangen niet meer van
  `logging.css` af. Laatste vaste kleur (arcering in `chart.css`) op `--ff-color-bg-surface`.
- **Bundel**: Adapter Status, berichtopslag (lijst + detail) en Manage Configurations lazy (30 opgelost).

**Nog van ons** (op tokens): zie _Stand van de migratie_. Kale `<button>`s zonder klasse houden een
basisstijl in `styles.css`; de globale veldregel voor native `input`/`select`/`textarea` blijft voor de
twee bestandsinvoeren in Testing en de regelnummers in het logbestand.

## Keuze: ui.css in plaats van Tailwind in de build

De library raadt Tailwind 4 aan (`@import 'tailwindcss'` + `tailwind.css`). Dat kan in `@angular/build`
via PostCSS, maar wij gebruiken (nog) geen enkele Tailwind-utility in eigen templates: alle eigen CSS is
component-CSS op tokens. Tailwind toevoegen levert dan alleen bouwtijd en een extra devDependency op.
De precompiled `ui.css` bevat precies de tokens, de preflight en de klassen die de library-componenten
gebruiken (≈ 70 kB, ≈ 12 kB gzip). Als we later in templates utilities willen (`bg-surface`, `px-inset-md`),
stappen we over op Tailwind met `tailwind.css`; de lagenvolgorde in `styles.css` blijft dan gelijk.

## Wat de library heeft

Alle componenten zijn standalone, prefix `Ff…`, selector `ff-…` of een attribuut op een native element.

- **Knoppen en acties**: `button/a[ff-button]` (primary, secondary, ghost, danger, danger-outline; sm/md/lg;
  `loading`), `button[ff-icon-button]`, `ff-copy-button`, `[ff-toolbar]`.
- **Status en labels**: `ff-status-badge` (healthy, needs-attention, starting-up, failed, nothing-deployed,
  not-ready, starting), `ff-tag` (neutral, success, warning, error, info, indigo, brand), `ff-count-badge`,
  `ff-file-type-tag`, `ff-check-mark`, `ff-tag-group`.
- **DTAP**: `ff-env-chip`, `ff-env-stripe`, `ff-env-switcher`, `[ff-env-summary]`, `[ff-env-version]`.
- **Meldingen**: `ff-page-banner` (info, success, warning, error), `ff-page-banner-grouped`,
  `ff-toaster` + `FfToasts`, `ff-empty-state`, `ff-skeleton`, `ff-spinner`, `ff-progress-bar`,
  `ff-progress-meter`, `ol[ff-stepper]`, `ol[ff-timeline]`.
- **Layout en shell**: `ff-app-layout`, `ff-app-rail` + `[ff-rail-item]`, `ff-sidebar` (+ `-back`, `-app`,
  `-divider`, `-nav`, `-toggle`), `a[ff-nav-item]`, `nav[ff-breadcrumb]`, `ff-page-header`,
  `ff-page-section`, `ff-card`, `[ff-panel]`, `[ff-stack]`, `[ff-grid]`, `[ff-container]`, `hr[ff-divider]`,
  `ff-app-logo`, `ff-avatar`, `ff-pane-layout`, `ff-split-view`, `ff-document-tabs`, `ff-accordion`,
  `ff-disclosure`.
- **Data**: `table[ff-table]` (+ rijen met uitklapdetail, sorteerbare kopcellen), `ff-table-container`,
  `ff-data-grid` (kolommen, selectie, sortering, getypte cellen), `ff-pagination`, `ff-filter-toolbar`,
  `dl[ff-key-value-list]`, `ff-stat`, `ff-tree`, `ff-feed`, `ff-reorder-list`, `ff-file-row`,
  `code[ff-code]`, `ff-code-block`, `kbd[ff-kbd]`.
- **Formulieren**: `ff-form-field` (label, hint, fout, `aria-*`), `input[ff-input]`, `textarea[ff-textarea]`,
  `ff-password-input`, `input[type=time][ff-time-field]`, `ff-number-field`, `ff-input-group`, `ff-select`,
  `ff-multi-select`, `ff-combobox`, `ff-search`, `ff-checkbox`, `ff-radio-group`, `ff-toggle`,
  `ff-segmented-control`, `ff-slider`, `ff-file-drop-area`, `ff-calendar`, `ff-date-picker`,
  `ff-date-range-picker`, `ff-date-time-picker`. Werken met `formControlName`, `ngModel` en `[(value)]`.
- **Overlays**: `ff-modal`, `ff-drawer`, `[ff-menu-trigger]`/`[ff-menu]`/`ff-menu-item`/`ff-menu-group`/
  `ff-submenu`, `[ff-context-menu]`, `[ff-popover-trigger]`/`ff-popover-panel`, `[ff-tooltip]`,
  `ff-command-palette`.
- **Tabs**: `[ff-tabs]`, `[ff-tab-list]`, `[ff-tab]`, `[ff-tab-panel]`.
- **Overig**: `FfTheme` (thema/dichtheid-store), `provideFfMessages` (eigen teksten), `announce()`,
  `chartColors`/`readChartColors` (grafiekpalet), `themeScript`.

## Afbeelding: ons → library

| Bij ons                                 | Library                                                                     | Status                                                            |
| --------------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `.btn`                                  | `button[ff-button] variant="secondary"`                                     | gedaan (0 over)                                                   |
| `.btn--primary`                         | `ff-button` (standaard `primary`, zwart)                                    | gedaan                                                            |
| `.btn--danger`                          | `ff-button variant="danger"`                                                | gedaan                                                            |
| `.btn--ghost`                           | `ff-button variant="ghost"`, of `ff-icon-button` bij alleen een icoon       | gedaan                                                            |
| `wf-status-chip`                        | `ff-tag` + glyph (nu); waar het een echte appstatus is `ff-status-badge`    | gedaan / per scherm                                               |
| `wf-dtap-chip`                          | `ff-env-chip`                                                               | gedaan                                                            |
| `.banner--info/success/warn/danger`     | `ff-page-banner status="info/success/warning/error"`                        | gedaan                                                            |
| `.empty-state`                          | `ff-empty-state`                                                            | gedaan                                                            |
| `.skeleton`                             | `ff-skeleton`                                                               | gedaan                                                            |
| `.panel`                                | `ff-card` / `[ff-panel]`                                                    | gedaan                                                            |
| `.table`, `.table-scroll`               | `table[ff-table]` in `ff-table-container`                                   | gedaan                                                            |
| `wf-data-table`                         | `ff-table` (nu); later eventueel `ff-data-grid`                             | gedaan                                                            |
| `wf-page-header`, `.page-header`        | `ff-page-header`                                                            | gedaan                                                            |
| `.section-header`                       | `ff-page-section`                                                           | gedaan                                                            |
| `wf-action-menu`                        | `ff-menu`                                                                   | gedaan                                                            |
| `<dialog class="modal">` (berichtactie) | `ff-modal`                                                                  | gedaan                                                            |
| `app-confirm-dialog`                    | `ff-modal layout="confirm"`                                                 | gedaan                                                            |
| `app-command-palette`                   | `ff-command-palette`                                                        | open, zie knelpunten (31)                                         |
| `select`, `input`, `textarea`           | `ff-form-field` + `ff-select` / `input[ff-input]` / `textarea[ff-textarea]` | gedaan; 2 native bestandsinvoeren in Testing (48)                 |
| zoekvelden                              | `ff-search`                                                                 | gedaan                                                            |
| `role="tablist"` (1×)                   | `[ff-tabs]`                                                                 | gedaan                                                            |
| `.code-chip`, `<code>`                  | `code[ff-code]`                                                             | gedaan                                                            |
| `kbd`                                   | `kbd[ff-kbd]`                                                               | gedaan                                                            |
| detail `<dl>`                           | `dl[ff-key-value-list]`                                                     | Advanced gedaan; elders eigen `<dl>`                              |
| eigen toasts/`role=status`              | `ff-toaster` + `FfToasts`                                                   | open: eigen toasts blijven (zoekpalet, Investigate)               |
| menu links, logo, kruimel               | `ff-nav-item`, `ff-app-logo`, `ff-breadcrumb`                               | gedaan                                                            |
| `data-density`, (nieuw) `data-theme`    | library-attributen                                                          | gedaan                                                            |

### Geen library-equivalent (blijft van ons, op library-tokens)

- **`wf-detail-panel`**: paneel naast de lijst ≥ 1100px, lade daaronder. `ff-drawer` is alleen overlay.
- **Instantiebadge en -wisselaar** (clusterleden met bereikbaarheid, "All instances"): `ff-env-switcher`
  is voor DTAP-omgevingen, niet voor replica's/leden. `ff-menu` kan het menu worden (stap 2).
- **Grafieken** (`wearefrank/chart`: staaf, gestapeld, sparkline, stat): de library heeft alleen
  `chartColors` en `ff-stat`. Onze grafieken lezen nu `--chart-*` op `--ff-*`.
- **`wf-icon`**: eigen SVG-paden; de library gebruikt `@lucide/angular`. Overstap per icoon kan, de set
  is al Lucide-achtig.
- **`*wfAdvancedOnly`/`*wfSimpleOnly`**: weergavelogica, geen stijl.
- **Impactvoorbeeld, volglijst, foutgroepen, XML-editor (Monaco)**: domeincomponenten; alleen restylen.

## Plan per schermgroep (afgerond in stap 1–3; stap 7 deels open)

1. **Stap 2 – Status en statistiek** (`adapter-status`, `statistics-overview`, `instances`, `watchlist`,
   `investigate-panel`, grafieken): knoppen → `ff-button`, banners → `ff-page-banner`, kaarten →
   `ff-card`, filters → `ff-search`/`ff-segmented-control`/`ff-filter-toolbar`, waar het past
   `ff-status-badge`. Instantiewisselaar → `ff-menu`.
2. **Stap 3 – Configuraties** (`configurations*`, `configuration-versions`, `-upload`, `-xml`):
   uploadformulier op `ff-form-field` + `ff-file-drop-area`, versietabel op `ff-table`.
3. **Stap 4 – Berichten en opslag** (`message-store*`, `message-detail`, `message-action-dialog`,
   `error-groups`): dialoog → `ff-modal`, lijst op `ff-table`/`ff-data-grid` met `ff-pagination`.
4. **Stap 5 – Logging en planning** (`log-*`, `logging`, `scheduler`, `job-form`, `trigger-form`,
   `monitors`): formulieren op `ff-form-field`, `ff-select`, `ff-date-time-picker`, `ff-toggle`.
5. **Stap 6 – Testen en Geavanceerd** (`testing*`, `test-pipeline`, `jdbc-*`, `jms`, `liquibase`,
   `security-items`, `webservices`, …): formulieren en resultaattabellen; `ff-code-block` voor uitvoer.
6. **Stap 7 – Opruimen**: `.btn`, `.banner*`, `.panel`, `.table`, `.empty-state` zijn weg (stap 3).
   Nog open: globale `input/select`-regels en de resterende token-aliassen (`--color-*` worden nog
   veel gebruikt in eigen componenten); nieuwe code alleen `--ff-*`. Eventueel Tailwind met
   `tailwind.css` (dan verdwijnen Tailwinds standaardkleuren en vallen restjes op).

Per scherm controleren (library-advies): Tab door alles, elke overlay open/dicht, donker thema,
Comfortable-dichtheid, tests op rollen en namen in plaats van klassen.

## Knelpunten

Lopende lijst; met concrete voorbeelden. Library-issues horen in
[frankframework/ui#26](https://github.com/frankframework/ui/issues/26).

1. **Niet op npm.** `black-action-colour` staat alleen in een fork-branch; npm heeft `0.1.0-next.3` van
   master (indigo actiekleur) met **hetzelfde versienummer**. Daarom gevendorde tarballs plus een
   `overrides`-regel; zonder die regel trekt npm de master-`ui-styles` binnen naast onze ui-angular.
2. **Bundelgrootte.** Initial JS van 650 kB naar 915 kB (+265 kB, gzip 155 → 213 kB). Grootste posten:
   `@angular/cdk` ≈ 119 kB (overlay, dialog, menu, a11y), `tailwind-variants` + tailwind-merge ≈ 100 kB
   (alleen om klassen samen te voegen, ook in de precompiled-variant), `@lucide/angular` ≈ 52 kB,
   ui-angular + ui-styles ≈ 51 kB. Budget in `angular.json` verhoogd (waarschuwing 1.1 MB, fout 1.5 MB).
   tailwind-variants draait runtime terwijl wij ui.css al precompiled hebben: een "class-only" build
   zonder tailwind-merge zou veel schelen.
3. **Globale stijlen botsen met componenten zonder `@layer`.** Onze oude regel `button { border; padding;
min-height }` raakt ook knoppen _binnen_ library-componenten (sluitknop van `ff-modal`, uitklapknop in
   `tr[ff-row]`). Opgelost met lagen en door de regel te beperken tot `.btn` en `button:not([class])`;
   `input`/`textarea` slaan `[ff-input]`/`[ff-textarea]` over. Gevolg: eigen knoppen met alleen een
   eigen klasse (bijv. `.instance-badge`) krijgen geen basisstijl meer en moeten die zelf hebben.
4. **Menu's in een overlay.** `ff-menu` rendert pas bij openen, in `.cdk-overlay-container`. Unittests
   die menu-items in het component zochten, moeten nu eerst openen (aangepast in `data-table.spec.ts`).
   Uitgeschakelde items slaat de CDK-toetsenbordnavigatie over (`skipPredicate`): de reden
   (`disabledReason`) is dan alleen met de muis (title) of visueel bereikbaar, niet met pijltjes.
   Voorheen konden toetsenbordgebruikers ook het uitgeschakelde item met reden bereiken.
5. **`ff-modal` zet focus op de dialoog zelf** (`autoFocus: 'dialog'`). Onze regel "focus op Annuleren"
   (veilige standaard bij mutaties) vergt een `setTimeout` en een `querySelector` in de overlay; er is
   geen `initialFocus`-optie. `role="alertdialog"` maakt de achtergrond niet-sluitbaar, maar onze tests en
   schermlezers kennen de bevestiging als `dialog`; daarom `role=dialog` + `[dismissable]="false"`.
   Een `ff-modal` beschrijft zich alleen via `subtitle` (`aria-describedby`); rijke inhoud (doelkaart,
   impact) valt erbuiten.
6. **Inhoudsprojectie in `@if`.** `ff-modal` heeft een `[footer]`-slot; met body en footer in één `@if`
   projecteert Angular de footer niet (NG8011). Oplossing: twee aparte `@if`-blokken.
7. **`ff-page-header` kent alleen een tekst-`description`.** Wij hebben een contextregel met chips
   (configuratie, instantie, aantallen). Die staat nu als eigen regel onder het library-blok, niet in
   het library-blok zelf. Een `[header-description]`-slot zou dit oplossen.
8. **`ff-status-badge` heeft vaste labels.** Alleen `label` als tekst, geen projectie, en de zeven
   canonieke statussen. Onze chips tonen vaak eigen tekst ("Connected", "3 errors", "Running"). Daarom
   `ff-tag` + glyph (via CSS, zodat `textContent` alleen het label is en tests op tekst blijven werken).
9. **`ff-env-chip` kent alleen dev/test/acc/prod.** Frank-stages als `LOC` of klantspecifieke namen
   vallen erbuiten; wij tonen die als neutrale `ff-tag`. Ook de `aria`-naam ("Test") wijkt af van
   de stage in `dtap.stage` ("TST").
10. **Dichtheid betekent iets anders.** Library-`comfortable` is bedoeld voor docs en landingspagina's
    (44px-controls, Poppins-koppen); onze oude "Comfortable" was alleen ruimere tabelrijen. Daarom is
    de standaard nu Compact. Wie Comfortable had opgeslagen, krijgt nu flink grotere controls.
11. **Twee bronnen voor het thema.** `FfTheme` bewaart zijn eigen keuze (`ff-theme`/`ff-density` in
    localStorage) en schrijft zelf `data-density` bij elke wijziging. Met Console Settings als bron
    zouden die elkaar overschrijven; we gebruiken `FfTheme` daarom niet en zetten de attributen zelf
    (plus een eigen pre-paint script i.p.v. `themeScript`). Een store-optie "geen opslag" zou helpen.
    `createThemeStore` roept ook `matchMedia` aan zonder te controleren of die bestaat (jsdom-tests).
12. **Geen paneel naast een lijst.** `ff-drawer` is altijd een overlay; ons detailpaneel (naast de
    tabel ≥ 1100px, lade daaronder) blijft eigen code.
13. **Instantiewisselaar.** `ff-env-switcher` is DTAP-specifiek (radiogroep van omgevingen); voor
    clusterleden met bereikbaarheid en "All instances" is er niets. Blijft eigen code.
14. **Hardgecodeerde kleuren in schermen.** Donker thema werkt via de aliassen, maar losse `#fff`/`rgb()`
    in scherm-CSS (o.a. `configuration-upload.css` 4×, `investigate-panel.ts` 4×, `instances.ts` 3×,
    `adapter-status.css` 3×, `impact-preview.ts` 2×) blijven licht. Opruimen per schermgroep.
15. **Iconen.** De library gebruikt Lucide als Angular-componenten (`<svg lucideX>`), wij `wf-icon` met
    eigen paden. Twee iconensets naast elkaar tot we overstappen.
16. **Tailwind-namen niet bruikbaar in onze templates.** Met ui.css zitten alleen de klassen die de
    library zelf gebruikt in de CSS; `class="gap-2"` in een eigen template werkt alleen toevallig. Wie
    utilities wil, moet naar Tailwind in de build (zie _Keuze: ui.css_).
17. **`class` is een input.** Op library-elementen is `class` een input (`hostClass`) die met
    tailwind-merge wordt samengevoegd. Statische klassen werken, maar `[class]="…"` vervangt de
    componentklassen niet zoals je zou verwachten; gebruik `[class.x]` of zet de klasse op een wrapper.
18. **Template-referenties op library-knoppen.** `<button #menuButton ff-button>` is een component:
    `viewChild<ElementRef>('menuButton')` geeft dan de `FfButton`-instantie, geen `ElementRef`. Focus
    teruggeven aan de Menu-knop na Escape faalde daardoor stil (gevangen door `overview.spec.ts`);
    oplossing `viewChild('menuButton', { read: ElementRef })`. Let hierop bij elke omgezette knop.
19. **Knoppen met alleen een eigen klasse verloren hun basisstijl** (zie 3). Voorbeeld: de zoekknop
    in de bovenbalk werd 22px hoog en faalde de axe-regel *target-size* (≥ 24px); nu `ff-button
    variant="secondary"`. Nog te controleren: `.log-line__num`; `.investigate__item` heeft nu
    eigen focusstijl, `.sort` in statistiek is vervangen door de sorteerknop van `ff-header-cell`.
20. **`ff-select` is geen `<select>`.** Combobox + lijst in een overlay: `selectOption` en
    `toHaveValue` werken niet meer. De toegankelijke naam is "waarde + label" (`aria-labelledby` op
    beide), dus `getByLabel('Configuration', { exact: true })` vindt hem niet. Testhulp
    `test/browser/ff.ts` (`chooseOption`) zoekt op een naam die op het label eindigt.
21. **`ff-page-banner` kiest de rol zelf**: warning/error altijd `role="alert"`. "Outdated status" en
    "Partial data" waren bewust `status` (beleefd): ze verschijnen tijdens polling en worden nu
    assertief voorgelezen. Een `politeness`-input zou helpen.
22. **Geen rijkop in `ff-table`**: alleen `td[ff-cell]`; `<th scope="row">` krijgt geen opmaak, en
    kopcellen staan vast op `text-left` (laag `utilities`), dus getallen rechts kan niet. Aanvulling
    zonder laag onderaan `styles.css` (`th[scope=row]`, `.num`).
23. **Sorteervolgorde van `ff-header-cell` ligt vast** (eerst oplopend). Statistics wil voor getallen
    eerst aflopend; we negeren de waarde van `sortChange` en zetten `[sort]` zelf terug. Werkt, maar
    leunt op het overschrijven van een model-input.
24. **Segmented control = radiogroep.** Tests van `button`/`aria-pressed` naar `radio`/`check()`.
    Zonder label buiten een form-field alleen `aria-label`; een zichtbaar "Order"-label ernaast is
    nu `aria-hidden`.
25. **`ff-empty-state` neemt alleen een rauwe `<svg>` als icoon** (`select="svg"`); `wf-icon` valt
    erbuiten, dus lege toestanden hebben geen icoon tot we op Lucide overstappen (15).
26. **`ff-radio-group` kent geen uitleg per keuze.** View, Density en Default instance blijven
    eigen radio's (met `accent-color` op het token); alleen Theme is `ff-radio-group`.
27. **`ff-checkbox`/`ff-toggle` hebben geen hulptekst.** Opgelost met `aria-describedby` naar een eigen
    `<small>`; niet in een `ff-form-field` te zetten.
28. **`ff-file-drop-area`**: verborgen `<input>` zonder label of `aria-describedby` (onze koppeling naar
    de bestandsstatus is weg; tests zoeken de input op CSS). `error` vervangt de instructie en wordt via
    `aria-live` voorgelezen, dubbel met ons `role="alert"`; we geven `error` daarom niet door, het vlak
    wordt bij een fout dus niet rood. Bestanden die `accept` weigert komen via `(rejected)` en laten
    we zelf uitleggen. Te controleren: hetzelfde bestand opnieuw kiezen na Delete (input-waarde
    wordt niet door ons gereset).
29. **Maten alleen via Tailwind-klassen** (`ff-skeleton`, kaartbreedtes): zonder Tailwind (16) zetten
    we hoogtes in scoped CSS op het host-element.
30. **Bundel groeit verder.** Initial JS 1,02 MB (gzip ≈ 230 kB) na stap 2, budgetwaarschuwing
    (1,10 MB totaal) net overschreden: `ff-select` trekt `@angular/aria` combobox/listbox + CDK-overlay
    in de hoofdbundel omdat Adapter Status niet lazy is. Opties: Adapter Status lazy laden of het
    budget verhogen.
31. **Zoekpalet**: `ff-command-palette` past nog niet (eigen acties met bevestiging, recente items,
    meldingen); alleen de stijl volgt nu de library (maten, groepskoppen, `action-subtle` voor actief).

32. **Klassenamen botsen met Tailwind-utilities.** `ff-button variant="ghost"` krijgt de utility
    `text-link`; onze oude globale `.text-link { text-decoration: underline }` onderstreepte daardoor
    alle ghost-knoppen (taken in Needs attention). Nu `:not([ff-button])`. Eigen klassen die op een
    Tailwind-naam lijken (`.hidden`, `.border`, `.text-*`) zijn een risico.
33. **Globale veldregel raakt inputs binnen library-componenten.** `input:not([ff-input])` gaf de
    binnen-input van `ff-search` een tweede rand. De regel slaat nu inputs binnen `ff-search`,
    `ff-combobox`, `ff-number-field` e.d. over; elke nieuwe samengestelde control moet op die lijst.
34. **Doelgrootte via pseudo-element.** Sorteerknoppen in `ff-header-cell` (18px) en "browse files" in
    `ff-file-drop-area` (20px) halen 24px alleen met een `::after`-uitbreiding; onze WCAG-check
    (accessibility.spec) meet het element zelf. Aanvulling `min-height: 24px` in `styles.css`.
    De verborgen bestandsinput van `ff-file-drop-area` krijgt van ons een `aria-label` na render.
35. **Library-vinkjes en -segmenten zijn `sr-only`.** Playwright `check()` wacht eindeloos op
    zichtbaarheid; tests klikken het omringende label (`pick` in `test/browser/ff.ts`).

36. **Vaste waarschuwingen worden alerts** (uitbreiding van 21). Meldingen die bij het laden al
    staan en bewust `note`/`status` waren, zijn met `ff-page-banner status="warning"` nu `role=alert`:
    "A query can change or delete data" (Execute Query), "Testing runs real adapters…" (/testing),
    "Your role may not …" (JMS, Test a PipeLine, job/trigger), "The scheduler is not running",
    "Certificates expiring soon", "not valid XML/JSON" en "non-printable characters" (berichtdetail),
    "List truncated" (logbrowser), "Loading stopped at 10 MiB" (logbestand, tijdens laden). Gevolg ook:
    twee alerts op een pagina, `getByRole('alert')` is niet meer uniek (tests filteren op tekst).
37. **`title` van `ff-page-banner` en `label` van `ff-form-field` zijn platte tekst.** Nadruk binnen de
    zin gaat verloren: "**Production (PRD)**: this action affects…" (Impact preview) is nu titel +
    inhoud; "Type **<naam>** to confirm" in de berichtactie verliest de vette monospace-naam.
38. **`ff-checkbox` zet `aria-label` ook op de host** als je hem statisch schrijft; axe meldt dan
    `aria-prohibited-attr` (generiek element). Altijd `[aria-label]` binden (select-all in de berichtlijst).
39. **Geen menu met vinkjes en geen eenvoudige popover voor formulierinhoud.** Het Columns-menu van de
    berichtopslag blijft een `<details>` met eigen opgemaakte `summary` (`ff-button` kan niet op `summary`).
40. **`ff-select` heeft geen `disabled`-input**; alleen via Angular forms (`setDisabledState`). De
    connection-factory-keuze in JMS toont nu alleen de placeholder "No connection factories" (de knop
    blijft wel uit). Log Settings geeft `[disabled]` via de fieldset + forms door.
41. **`ff-select` kent geen gecontroleerde modus.** Log Settings toont het serverniveau tot bevestiging;
    met `ff-select` moet je `value.set(from)` via een template-ref aanroepen, wat `valueChange` opnieuw
    afvuurt (de handler moet zijn eigen echo negeren). Een `[value]`-wint- of bevestig-API zou helpen.
42. **`ff-tabs` zijn voor panelen, niet voor filtertabs.** Environment Variables filtert met de tab één
    van drie secties; `ff-tab-panel` verbergt zich bij `current !== value` en `aria-controls` staat alleen
    op de gekozen tab. Nu één panel met `[value]="activeTab()"`; de andere secties staan erbuiten.
43. **Selects zonder zichtbaar label in werkbalken** (Sort, Level, Direction, Domain, per-logger Level,
    filters in Scheduler/Monitors): alleen `aria-label`. `chooseOption` matcht op een naam die op het
    label eindigt, dus "Level" botst met "… Level" zodra beide op één pagina staan.
44. **`ff-form-field` overschrijft het `id` van het control** met zijn eigen `controlId`. Focus-bij-fout
    met vaste ids (`#query-text`, `#pipeline-configuration`, `#session-key-N`, `monitor-name-N`) faalde
    stil. Nu twee hulpjes: `focusField(host, name)` via `data-field` (jdbc-query, ook jdbc-browse/jms) en
    `focusFieldById(id)` met het id op `ff-form-field` (scheduling.ts). Later samenvoegen.
45. **`ff-code-block` heeft een vaste `role=region` + `aria-label`.** Binnen een sectie met dezelfde naam
    ontstaan twee regio's met die naam (strict mode in Playwright); de SQL-uitvoer kreeg daarom
    "SQL statements". Een live log kan het niet gebruiken (geen `role=log`/`aria-live`): het
    WebSocket-log blijft een eigen `<pre role="log">`.
46. **`ff-checkbox` kent geen `aria-invalid`.** "Focus het eerste `[aria-invalid=true]`" bereikt geen
    vinkjesgroep meer (Events/Adapters/Sources in triggers); nu `.choice-list--invalid` (rode rand) en
    de focus-selector matcht die. Schermlezers horen de fout alleen via `aria-describedby` van de fieldset.
47. **`ff-page-banner` heeft geen marge en geen `id`-input.** Elke schermgroep zet eigen marge (`.gap`,
    `ff-page-banner { margin }` in scheduling.css); de foutbanner van het monitorformulier krijgt een
    `[id]` op de host omdat het naamveld er via `aria-describedby` naar wijst.
48. **`ff-file-drop-area` past niet overal.** In Test a PipeLine en Test Service Listener is een bestand
    een tweede optie naast het berichtveld; een groot dropvlak zonder label (28) is daar te zwaar, dus
    native `<input type=file>` met label en hint. Het vlak toont ook de gekozen bestandsnaam niet (JMS,
    Liquibase tonen "Chosen: …" zelf) en reset de input niet na Remove.
49. **Datum/tijd-filters** in de berichtopslag blijven `input[ff-input] type="datetime-local"`: de
    filters worden met `FormData` uit het formulier gelezen en het URL-formaat moet gelijk blijven; niet
    gedocumenteerd is of `ff-date-time-picker` onder zijn `name` een formulierwaarde levert.
50. **`ff-pagination` niet gebruikt**: andere teksten en rollen dan onze pager ("Page X of Y",
    Previous/Next) waar tests en gebruikers op leunen. Pager blijft eigen nav met `ff-button`s.
51. **Bundel (30) opgelost met lazy routes**: Adapter Status, berichtlijst/-detail en Manage
    Configurations lazy → initial 906 kB (main 818 kB, gzip ≈ 206 kB), onder de waarschuwing van 1,1 MB.
    Wel: de eerste paint van de startpagina wacht nu op één extra chunk.
52. **`ff-table-container` scrolt niet.** Het is alleen een blok met rand; een brede tabel (Scheduler,
    triggers) duwde de pagina op 390px 187px breder. Ook ontsnapte een `.visually-hidden`-span
    (absoluut) uit de container. Aanvulling onderaan `styles.css`: `overflow-x: auto; position:
    relative; min-width: 0`. Kaarten in een grid (Monitors) hebben `minmax(0, 1fr)` nodig, omdat
    `ff-button` `shrink-0` + `whitespace-nowrap` is.
53. **`ff-empty-state` kent alleen kopniveau 2–6** (`[level]="1"` valt stil terug op 3). De "No
    access"-pagina verloor zo zijn `h1`; nu `wf-page-header` (h1) + `ff-empty-state` niveau 2.
54. **Lazy routes en snelle navigatie.** Met Adapter Status lazy annuleert een `goto('#/status')` direct
    gevolgd door een andere `goto` de eerste navigatie; het oude component blijft dan staan. Eén test
    wacht nu eerst op de kop. In de dev-server (`ng serve`) kost de eerste lazy chunk soms > 5 s: losse
    tijdsflakes in de volle run, die alleen herhaald slagen.
