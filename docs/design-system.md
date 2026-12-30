# WeAreFrank-ontwerpsysteem voor Frank!Console (ZWART)

De bron is `designsystem WIP.penpot`, pagina **06 · Voorbeeldschermen - portal ZWART (copy)**. Dit document beschrijft hoe die pagina in de Angular-app is vertaald. De tokens staan in `src/styles.css`, de herbruikbare componenten in `src/app/wearefrank/`. Het oudere prototype [design-system.html](design-system.html) toont nog de brede witte zijbalk van issue #3 en is alleen nog historisch.

## Semantische tokens

Alle kleuren zijn CSS-variabelen op `:root` in `src/styles.css`. Gebruik in componenten altijd het token, nooit de hexwaarde.

| Groep             | Token en waarde                                                                                | Gebruik                                                                                                                            |
| ----------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Werkvlak          | `--color-workspace` `#f8f9fa`                                                                  | Achtergrond achter de inhoud.                                                                                                      |
| Oppervlak         | `--color-surface` `#ffffff`                                                                    | Rail, contextpaneel, kaarten, tabellen, dialogen.                                                                                  |
| Subtiel oppervlak | `--color-surface-subtle` `#f1f3f5`                                                             | Tabelkop, code-chips, `kbd`, uitgeschakelde knoppen, neutrale banner.                                                              |
| Tekst             | `--color-ink` `#17191d`                                                                        | Koppen en gewone tekst.                                                                                                            |
| Zwart             | `--color-black` `#1e1e1e`, hover `--color-black-hover` `#33363b`                               | Primaire knop en PRODUCTION-chip.                                                                                                  |
| Gedempte tekst    | `--color-muted` `#525963`, `--color-muted-2` `#6b7280`                                         | Subtitels, breadcrumb, beschrijvingen. `--color-muted-2` alleen voor uitgeschakelde tekst (4,35:1).                                |
| Decoratieve rand  | `--color-border` `#e7eaee`                                                                     | Kaarten, panelen, tabelscheiding, rail- en paneelrand.                                                                             |
| Besturingsrand    | `--color-control-border` `#8a919b`                                                             | Invoervelden, selects en secundaire knoppen. `#e7eaee` haalt geen 3:1 voor besturing (WCAG 1.4.11), `#8a919b` wel (3,18:1 op wit). |
| Merkaccent        | `--color-accent` `#fdc300`                                                                     | Merktegel “!” in de rail en de contextkop.                                                                                         |
| Accenttint        | `--color-accent-tint` `#fff6d6`                                                                | Actieve rail- en navigatie-items, actieve optie in het commandopalet.                                                              |
| Indigo            | `--color-indigo` `#4338ca`, `--color-indigo-tint` `#eef0ff`, `--color-indigo-border` `#c7cbf5` | Hover- en open-rand van adapterkaarten, info-banner.                                                                               |
| Focus             | `--color-focus` `#174ea6`                                                                      | 3px-focusring, 7,44:1 op het werkvlak.                                                                                             |
| Radius            | `--radius-sm` 5px, `--radius` 6px, `--radius-lg` 8px                                           | 5 voor rail-items en tegels, 6 voor knoppen, velden, kaarten, banners en tabellen, 8 voor dialogen en sessiekaarten.               |
| Schaduw           | `--shadow-modal`                                                                               | Alleen dialogen en het commandopalet. Kaarten hebben geen schaduw, behalve een lichte lift bij hover.                              |

### Typografie

Inter, Inter Tight en JetBrains Mono worden via Google Fonts geladen in `src/index.html` (de productiebuild inlinet de font-CSS). De `rem`-waarden rekenen met de browserbasis van 16px; de body staat op 13px.

| Rol                           | Font                | Maat                                          |
| ----------------------------- | ------------------- | --------------------------------------------- |
| Paginatitel (`h1`)            | Inter Tight 700     | 24px, `#17191d`                               |
| Sectietitel (`h2`)            | Inter Tight 700     | 18px; beschrijving 13px gedempt               |
| Kaarttitel                    | Inter Tight 700     | 15px; configuratie als 12px gedempte subtitel |
| Body                          | Inter 400           | 13px, regelhoogte 1,5                         |
| UI-labels, knoppen, navigatie | Inter Tight 600     | 13px                                          |
| Chips                         | Inter Tight 600/700 | 11–12px, nooit kleiner dan 11px               |
| Technisch                     | JetBrains Mono      | 12px, in tabellen en `code`                   |

### Status

Statuspillen zijn randloos en volledig rond, met een getinte achtergrond, gekleurde tekst en een stip (driehoek bij aandacht). De Penpot-tekstkleuren zijn voor kleine tekst te licht en zijn daarom donkerder gekozen.

| Betekenis         | Label      | Tekst / achtergrond                                   | Contrast |
| ----------------- | ---------- | ----------------------------------------------------- | -------- |
| Actief, Verbonden | stip       | `#15803d` / `#dcfce2` (Penpot `#16a333` haalt 3,02:1) | 4,55:1   |
| Gestopt, neutraal | stip       | `#525963` / `#f1f3f5`                                 | 6,36:1   |
| Aandacht nodig    | driehoek ▲ | `#9a3412` / `#fdf0e1`                                 | 6,52:1   |
| Fout              | stip       | `#b91c1c` / `#fee2e2`                                 | 5,30:1   |

### DTAP

`wf-dtap-chip` kiest de variant op de eerste letter van `dtap.stage`.

| Omgeving          | Chip                                                        | Contrast |
| ----------------- | ----------------------------------------------------------- | -------- |
| TEST              | teal `#0f766e` op `#ccfbf1` (Penpot `#0d9488` haalt 3,32:1) | 4,86:1   |
| ACC               | violet `#6d28d9` op `#ede9fe`                               | 5,98:1   |
| PRODUCTION        | wit op zwart `#1e1e1e` met gele stip `#fdc300`              | 16,67:1  |
| Overig (LOC, DEV) | `#525963` op `#f1f3f5`                                      | 6,36:1   |

## Vertaling van de Penpot-pagina

| Penpot (ZWART)                                                                                                              | Frank!Console                                                                                                                                                                                                                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 64px witte rail, merktegel `#fdc300` met “!”, iconen 40×40, actief `#fff6d6`, uitloggen onderaan                            | `.rail` in `app.html`. Merktegel linkt naar Status (`aria-label="Frank!Console startpagina"`). Eén rail-icoon voor de huidige instantie (`aria-label`/`title` “Instantie …”), Afmelden als icoon onderaan. De rail bevat geen paginalinks, zodat iedere bestemming één toegankelijke naam heeft. |
| Contextpaneel 248px: terug-link, kop met gele tegel, vetgedrukte naam en subtitel, tekst-en-icoonlijst met actief `#fff6d6` | `.context-panel`: tegel, instantienaam, “Frank!Framework {versie}”, DTAP-chip en de werkruimtenavigatie (Status, Logging, Configuraties) met `aria-current="page"`. De terug-link (“← Applications”) is weggelaten: er is nog geen instantie-overzicht om naar terug te gaan.                    |
| Geen aparte witte topbalk; breadcrumb 13px gedempt met “›”, huidige pagina vet                                              | `.topbar` is transparant op het werkvlak. Rechts staan de zoekknop (veldstijl met vergrootglas en `kbd`) en de chip “Verbonden”.                                                                                                                                                                 |
| Titel 24/700 met gedempte subtitel, primaire actie rechtsboven, padding 32px                                                | `.page-header` (gedeeld) en de statuskop. Inhoud heeft 32px padding (16px op mobiel).                                                                                                                                                                                                            |
| Kaarten met hover-lift en indigo rand                                                                                       | `.adapter-card`: indigo rand bij hover, focus-within en open details; lift alleen zonder `prefers-reduced-motion`. De kaart zelf is niet klikbaar: hij bevat al een detailknop en een statistiekenlink, en geneste interactieve elementen in één klikbare kaart zijn niet toegankelijk.          |
| Detailtabel met grijze kop, mono-waarden en grijze key-chips                                                                | Receivers en waarschuwingen staan in `.table` binnen `.table-scroll`, met `<th scope>`. Receivernaam in mono, niveau als `.code-chip`.                                                                                                                                                           |
| Banners info/succes/waarschuwing/neutraal/fout                                                                              | `.banner--info                                                                                                                                                                                                                                                                                   | success | warn | danger` (zonder modifier neutraal). Gebruikt voor de verouderde-statusmelding, de foutmelding, meldingen na acties en offline/serverfout. |
| Knoppen: zwart primair, wit secundair, grijs uitgeschakeld                                                                  | `.btn`, `.btn--primary`, `.btn--ghost`. Onopgemaakte `button`s krijgen de secundaire stijl.                                                                                                                                                                                                      |
| Dialogen: wit, radius 8, padding 24, titel 18/700, voettekst rechts [secundair][primair], grijzige overlay                  | `.modal`, `.modal__description`, `.modal__footer` in `styles.css` (klaar voor latere bevestigingen). Het commandopalet volgt dezelfde tokens.                                                                                                                                                    |
| Lege toestanden met gecentreerd icoon                                                                                       | `.empty-state` voor Logging, Configuraties, niet gevonden, foutpagina, geen toegang en nul zoekresultaten.                                                                                                                                                                                       |

## Componenten

- **Knoppen.** Primair: `--color-black`, witte tekst, 13px/600, radius 6, minimaal 32px hoog, optioneel icoon vooraan. Gebruik: Aanmelden, Opnieuw proberen, Adapter starten/stoppen. Secundair: wit met `--color-control-border`. Gebruik: Vernieuwen, Meer tonen, Details (met chevron en `aria-expanded`), receiveracties, “Terug naar status”. Uitgeschakeld: `#f1f3f5` met grijze tekst.
- **Icoon** (`wf-icon`): inline SVG-lijniconen, altijd `aria-hidden`. De naam komt van de link of knop.
- **Statuschip** (`wf-status-chip`) en **DTAP-chip** (`wf-dtap-chip`), zie de tabellen hierboven.
- **Commandopalet**: wit, radius 8, `--color-border`, lichte schaduw en grijze overlay. Het zoekveld heeft een vergrootglas en een focusindicator als 2px-onderlijn in `--color-focus`. Groepskoppen 11px/600 hoofdletters gedempt. Actieve optie (`aria-selected`) is `#fff6d6` met een gele binnenrand; hover is `#f1f3f5`, zodat selectie en hover verschillen. Gedrag, ARIA-ids en tests zijn ongewijzigd.
- **Laden**: skeletkaarten in rail, contextpaneel en inhoud, met een visueel verborgen `role="status"`-tekst.
- **Sessietoestanden** (aanmelden, offline, serverfout, geen toegang, afmelden): zonder rail of paneel, een gecentreerde kaart van maximaal 28rem met merktegel, titel, tekst of fout-banner en een zwarte primaire actie.

## Mobiel (≤ 760px)

De rail wordt een 56px horizontale balk (merktegel, instantie-icoon, Afmelden rechts). Het contextpaneel wordt een compact blok: naam en DTAP-chip op één regel, de navigatie horizontaal scrollbaar. Tabellen scrollen binnen hun eigen container. Op 390px is er geen horizontale paginascroll.

## WCAG 2.2 AA

Getoetst op 1.4.3 (tekstcontrast), 1.4.11 (contrast van besturing), 2.1.1 (toetsenbord), 2.4.7 (zichtbare focus), 2.4.11 (focus in beeld) en 2.5.8 (doelgrootte).

- Alle tekstcombinaties hierboven halen minimaal 4,5:1. Gedempte tekst `#525963` haalt 6,71:1 op het werkvlak.
- Invoervelden en secundaire knoppen hebben een rand van 3,18:1; de zwarte primaire knop zelf 16,67:1 op wit.
- Focus is overal de 3px-ring in `#174ea6`; in het palet een 2px-onderlijn in dezelfde kleur.
- Klikdoelen zijn minimaal 32px (knoppen), 34px (navigatie) en 40px (rail-iconen, paletopties).
- Icoon-only links in de rail hebben een `aria-label` en een `title`-tooltip. De springlink, `aria-current`, `role="alert"` en `role="status"` zijn behouden.
- Animaties (hover-lift, chevron, skelet) staan uit bij `prefers-reduced-motion: reduce`.
