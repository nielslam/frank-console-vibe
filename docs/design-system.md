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

| Penpot (ZWART)                                                                                                              | Frank!Console                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 64px witte rail, merktegel `#fdc300` met “!”, iconen 40×40, actief `#fff6d6`, uitloggen onderaan                            | `.rail` in `app.html`. Merktegel linkt naar Status (`aria-label="Frank!Console home"`). Daaronder zes snelkoppelingen naar de taken waarvoor de console het vaakst open gaat (`RAIL` in `search-index.ts`): Adapter Status, Statistics, Test a PipeLine, Ladybug, Logging en Ibisstore Summary, elk met `aria-label`, tooltip (hover en focus) en `aria-current`; alleen wat de rol mag. Afmelden onderaan. |
| Contextpaneel 248px: terug-link, kop met gele tegel, vetgedrukte naam en subtitel, tekst-en-icoonlijst met actief `#fff6d6` | `.context-panel`: tegel, instantienaam, “Frank!Framework {versie}”, DTAP-chip en het gegroepeerde hoofdmenu (zie _Navigatie_) met `aria-current="page"`. De terug-link (“← Applications”) is weggelaten: er is nog geen instantie-overzicht om naar terug te gaan. De zijbalk is een kolom over de volle paginahoogte (witte achtergrond tot onderaan, ook op lange pagina's); rail en contextpaneel blijven daarin sticky bovenaan.                                                                                                                                       |
| Geen aparte witte topbalk; breadcrumb 13px gedempt met “›”, huidige pagina vet                                              | `.topbar` is transparant op het werkvlak. Rechts staan de zoekknop (veldstijl met vergrootglas en `kbd`) en de chip “Connected”.                                                                                                                                                                                                                                                                         |
| Titel 24/700 met gedempte subtitel, primaire actie rechtsboven, padding 32px                                                | `.page-header` (gedeeld) en de statuskop. Inhoud heeft 32px padding (16px op mobiel).                                                                                                                                                                                                                                                                                                                    |
| Kaarten met hover-lift en indigo rand                                                                                       | `.adapter-card`: indigo rand bij hover, focus-within en open details; lift alleen zonder `prefers-reduced-motion`. De kaart zelf is niet klikbaar: hij bevat al een detailknop en een statistiekenlink, en geneste interactieve elementen in één klikbare kaart zijn niet toegankelijk.                                                                                                                  |
| Detailtabel met grijze kop, mono-waarden en grijze key-chips                                                                | Receivers en waarschuwingen staan in `.table` binnen `.table-scroll`, met `<th scope>`. Receivernaam in mono, niveau als `.code-chip`.                                                                                                                                                                                                                                                                   |
| Banners info/succes/waarschuwing/neutraal/fout                                                                              | `.banner--info                                                                                                                                                                                                                                                                                                                                                                                           | success | warn | danger` (zonder modifier neutraal). Gebruikt voor de verouderde-statusmelding, de foutmelding, meldingen na acties en offline/serverfout. |
| Knoppen: zwart primair, wit secundair, grijs uitgeschakeld                                                                  | `.btn`, `.btn--primary`, `.btn--ghost`. Onopgemaakte `button`s krijgen de secundaire stijl.                                                                                                                                                                                                                                                                                                              |
| Dialogen: wit, radius 8, padding 24, titel 18/700, voettekst rechts [secundair][primair], grijzige overlay                  | `.modal`, `.modal__description`, `.modal__footer` in `styles.css` (klaar voor latere bevestigingen). Het commandopalet volgt dezelfde tokens.                                                                                                                                                                                                                                                            |
| Lege toestanden met gecentreerd icoon                                                                                       | `.empty-state` voor Logging, Configuraties, niet gevonden, foutpagina, geen toegang en nul zoekresultaten.                                                                                                                                                                                                                                                                                               |

## Navigatie

De console wordt vooral gebruikt voor statistiek, testen en foutopsporing; die taken liggen daarom vanaf elk scherm één klik ver.

- **Main menu** (`<nav aria-label="Main menu">`): vaste groepen uit `NAV_GROUPS` in `src/app/search-index.ts`, elk een `<section aria-labelledby>` met een `<h2>` (11px/700 hoofdletters, gedempt): **Overview** (Adapter Status, Statistics, Manage Configurations, Show Configuration), **Testing** (Test a PipeLine, Test Service Listener, Larva, Ladybug), **Troubleshooting** (Logging, Ibisstore Summary, Execute Query, Browse Tables, Browse Queue, Send Message), **Management** (Scheduler, Monitors, Environment Variables, Connection Overview, Webservices, Security Items, Log Settings) en **Other** (Liquibase, Inline Stores, WebSocket Test, Version Information, Ladybug (legacy), Advanced, Testing Overview). Ook Other is een gewone sectie, nooit ingeklapt. Lege groepen vallen weg.
- **Engelse namen uit de oude console.** Menu, titels en kruimelpad gebruiken de upstream-namen (Frank!Framework 10.3.0). Er is daarom geen ondertitel meer; `legacyName` verschijnt alleen nog als die echt afwijkt. Nederlandse namen staan als `synonyms` in de zoekindex.
- **Precies één actief item.** `menuItemFor` kiest de langste overeenkomst; toevoegschermen (`primary: false`) lichten hun ouder (`parent`) op. `/testing/ladybug` markeert dus alleen Ladybug.
- **Zoekknop** in de kopbalk met zichtbare tekst “Search adapter, tool or page…” en ⌘K/Ctrl K; op mobiel alleen het vergrootglas, de tekst blijft de toegankelijke naam.
- **Taken per adapter.** Elke adapterkaart en elke rij in _Needs attention_ heeft een vaste takenrij: Error store (badge met aantal, alleen met berichten en recht), Statistics, Test (`/test-pipeline?configuration=&adapter=`), Logs en Ladybug.

## Grafieken

Inline HTML/CSS in `src/app/wearefrank/chart/`, zonder afhankelijkheden. Gemaakt volgens de dataviz-methode: vorm eerst, kleur als laatste, kleuren gevalideerd.

- **`wf-chart-frame`**: elke grafiek is een `<figure>` met `<figcaption>` (titel plus gedempte toelichting) en een knop **Show as table** (`aria-pressed`) die dezelfde cijfers als echte `<table>` toont (WCAG 1.1.1). Het plotvlak is een `role="group"` met een samenvattend `aria-label` (aantal waarden en de hoogste). Het bevat ook de tooltip. Bij 390px scrolt het plotvlak binnen zijn eigen container, nooit de pagina.
- **`wf-bar-chart`**: één reeks, liggend (per pipe, per receiver, per slot) of staand (histogram per uur). Staven ≤ 24px, 4px ronde datakant op de basislijn, 2px lucht ertussen, raster 1px `--chart-grid`, as `--chart-axis`. Alleen de hoogste waarde staat direct gelabeld; de rest geeft de tooltip en de tabel. Optioneel een min–max-streepje met eindjes. Elke staaf is focusbaar (`tabindex="0"`, `role="img"`, naam “label: waarde”); het raakvlak is de hele rij of kolom, groter dan de staaf. Zonder gegevens toont hij tekst (“No messages processed yet.”), geen lege grafiek.
- **`wf-stacked-bar`**: delen van een geheel, één of meer rijen op één gedeelde schaal. Legenda met totalen (bij ≥ 2 segmenten altijd), 2px lucht tussen segmenten. Segmenten kunnen naar de gefilterde lijst linken.
- **`wf-stat`**: kengetal-tegel met label, waarde (24/700, tabelcijfers) en toelichting. Een statuskleur verschijnt alleen samen met een icoon en tekst, plus een gekleurde linkerrand.
- **Kleur** (`--chart-*` in `styles.css`): `--chart-1` `#4338ca` voor de reeks (hover `--chart-1-strong`), status alleen voor toestand: `--chart-ok` `#15803d`, `--chart-neutral` `#6b7280`, `--chart-warn` `#c2410c`, `--chart-error` `#b91c1c`. Fout krijgt ook arcering, zodat het niet alleen op kleur leunt. Elke kleur haalt ≥ 3:1 op wit (`validate_palette.js`). Reeks naast fout (`#4338ca`/`#b91c1c`) slaagt voor alle zes controles. Groen naast rood valt bij deuteranopie samen (ΔE 4,2), en daarom zit grijs ertussen, staat de arcering op fout en staat de legenda erbij. De console is alleen licht (`color-scheme: light`), dus er zijn geen donkere chartwaarden. `forced-colors` vervangt vlakken door `CanvasText`, `Canvas` en een arceerpatroon met rand.
- **Nooit twee y-assen.** Grootte, duur en wachttijd zijn aparte grafieken. Het histogram per uur heet “Per hour of the day since start (UTC)”: Frank telt per uur van de dag op, dus het is geen tijdreeks van de laatste 24 uur.

## Componenten

- **Knoppen.** Primair: `--color-black`, witte tekst, 13px/600, radius 6, minimaal 32px hoog, optioneel icoon vooraan. Gebruik: Sign in, Try again, Start/Stop adapter. Secundair: wit met `--color-control-border`. Gebruik: Refresh, Show more, Details (met chevron en `aria-expanded`), receiveracties, “Back to Adapter Status”. Uitgeschakeld: `#f1f3f5` met grijze tekst.
- **Icoon** (`wf-icon`): inline SVG-lijniconen, altijd `aria-hidden`. De naam komt van de link of knop.
- **Statuschip** (`wf-status-chip`) en **DTAP-chip** (`wf-dtap-chip`), zie de tabellen hierboven.
- **Commandopalet**: wit, radius 8, `--color-border`, lichte schaduw en grijze overlay. Het zoekveld heeft een vergrootglas en een focusindicator als 2px-onderlijn in `--color-focus`. Groepskoppen 11px/600 hoofdletters gedempt. Actieve optie (`aria-selected`) is `#fff6d6` met een gele binnenrand; hover is `#f1f3f5`, zodat selectie en hover verschillen. Gedrag, ARIA-ids en tests zijn ongewijzigd.
- **Laden**: skeletkaarten in rail, contextpaneel en inhoud, met een visueel verborgen `role="status"`-tekst.
- **Sessietoestanden** (aanmelden, offline, serverfout, geen toegang, afmelden): zonder rail of paneel, een gecentreerde kaart van maximaal 28rem met merktegel, titel, tekst of fout-banner en een zwarte primaire actie.

## Mobiel (≤ 760px)

De rail wordt een 60px horizontale balk met de zes snelkoppelingen (44×44) en Afmelden rechts; de merktegel valt weg (Status staat al in de rail). Het contextpaneel wordt een compact blok: naam en DTAP-chip op één regel en een knop **Menu** (`aria-expanded`) die het gegroepeerde hoofdmenu uitklapt. Het menu sluit na elke navigatie. Menu-items, taakknoppen en segmentknoppen zijn minimaal 44px hoog. Grafieken scrollen binnen hun eigen vak. Tabellen scrollen binnen hun eigen container. Op 390px is er geen horizontale paginascroll.

## WCAG 2.2 AA

Getoetst op 1.4.3 (tekstcontrast), 1.4.11 (contrast van besturing), 2.1.1 (toetsenbord), 2.4.7 (zichtbare focus), 2.4.11 (focus in beeld) en 2.5.8 (doelgrootte).

- Alle tekstcombinaties hierboven halen minimaal 4,5:1. Gedempte tekst `#525963` haalt 6,71:1 op het werkvlak.
- Invoervelden en secundaire knoppen hebben een rand van 3,18:1; de zwarte primaire knop zelf 16,67:1 op wit.
- Focus is overal de 3px-ring in `#174ea6`; in het palet een 2px-onderlijn in dezelfde kleur.
- Klikdoelen zijn minimaal 32px (knoppen), 34px (navigatie) en 40px (rail-iconen, paletopties).
- Icoon-only links in de rail hebben een `aria-label` en een `title`-tooltip. De springlink, `aria-current`, `role="alert"` en `role="status"` zijn behouden.
- Animaties (hover-lift, chevron, skelet) staan uit bij `prefers-reduced-motion: reduce`.

## Rust en weergaven

Elk scherm volgt hetzelfde patroon, zodat operators niet per pagina hoeven te zoeken. Pas deze regels toe bij elk nieuw of omgebouwd scherm.

### Paginasjabloon

1. Gebruik `wf-page-header` met een titel (`heading`) en één regel context (`context`), zoals een configuratie, opslag of aantal. Gebruik geen eyebrow, geen "← Terug naar …"-link en geen tweede kop die de titel herhaalt. De breadcrumb bovenin is genoeg.
2. Geef rechts **één primaire actie** (`<button primary class="btn btn--primary">`). Zet andere acties als secundaire knop (`secondary`) of in **Actions ▾** (`[actions]`). Gevaarlijke acties staan in het menu met `danger: true` en houden hun bevestiging.
3. Daaronder komt één rij met filters (zoeken, keuze, sorteren). Aantallen per pagina horen in de paginering.
4. Dan volgt de inhoud: liefst één compacte tabel (`wf-data-table`) met één rij per item. Details en rij-acties staan in het detailpaneel rechts, niet als knoppenrij op elke kaart.

### Minder ruis

- **Geen dozen in dozen.** Een sectie is een kop met inhoud, geen kaart in een kaart. Een lege sectie wordt één gedempte regel, of verdwijnt in Simple.
- **Kleur alleen voor status.** Gebruik statuschips (`wf-status-chip`) en geen gekleurde kaders of banners voor gewone uitleg. Een banner is alleen voor iets dat nu aandacht vraagt.
- **Niet herhalen.** Toon informatie die op elke rij gelijk is één keer in de context of als groepskop. Zet een kolom die bijna altijd "–" is in Advanced.
- **Rij-acties.** Gebruik geen vijf tekstknoppen per rij. De rij opent het detailpaneel. Snelle acties staan in een ⋯-menu (`wf-action-menu`) of in het paneel.

### Simple en Advanced

De keuze staat in Console Settings (`appearance.view`). Simple is de standaard.

| | Simple | Advanced |
|---|---|---|
| Kolommen | Naam, status en de één of twee getallen die tellen | Alles, ook ids, adressen, hosts, ruwe waarden en technische velden |
| Acties | Primaire actie plus Actions ▾ zonder `advancedOnly`-items | Alle acties zichtbaar |
| Grafieken en KPI's | Eén regel met tellingen, en "Needs attention" alleen als er iets mis is | Grafieken, tegels en tabellen per instantie |
| Menu | Zonder groep Other (behalve Advanced) en zonder specialistische tools (`SIMPLE_HIDDEN`) | Volledig |

Harde regels:

- **Simple verbergt, maar verwijdert nooit.** Elke functie blijft bereikbaar via zoeken (Ctrl/Cmd+K), de directe URL, het overzicht Advanced of het detailpaneel. Rechten veranderen niet.
- Gebruik in templates `*wfAdvancedOnly` of `*wfSimpleOnly` (`src/app/wearefrank/view-only.ts`). Zet bij kolommen `advancedOnly: true` in `TableColumn`. Zet bij menu-items `advancedOnly: true` in `MenuItem`. Lees in TypeScript `inject(ViewMode).advanced()`.
- Deep links blijven werken in beide weergaven. Een URL die een rij kiest, opent ook in Simple het detailpaneel.
- Test elk omgebouwd scherm in beide weergaven. Bestaande browserspecs draaien in Advanced (`storageState` in `playwright.config.ts`). Voor een Simple-spec zet je `test.use({ storageState: { cookies: [], origins: [] } })`.

### Dichtheid

`appearance.density` zet `data-density` op `<html>`. Gebruik de tokens `--row-pad-y`, `--row-pad-x`, `--table-font-size`, `--space-card` en `--space-section` (in `styles.css`) en geen vaste paddings, zodat Compact overal meeschaalt.

### Toegankelijkheid en 390px

- **Detailpaneel.** Vanaf 1100px staat het paneel naast de tabel. Smaller wordt het een lade (`role="dialog"`), op 390px schermvullend. Escape en Sluiten geven de focus terug aan de rij.
- **Rijen kiezen.** De eerste cel van een rij is een knop met `aria-expanded` en `aria-controls`. De hele rij is ook met de muis aan te klikken.
- **Tabellen op 390px.** Rijen worden blokken met label en waarde, zonder horizontale scroll. Lange sleutels krijgen `white-space: nowrap` met ellipsis in de tabel, en de volledige waarde staat in het paneel.
- **Actions ▾.** Dit volgt het ARIA-menupatroon: pijltjes, Home/End, Escape en focus terug naar de knop.
