# Pariteitsrapport Frank!Console · #13

Uitvoering van de [functionele baseline](console-parity.md) tegen **Frank!Framework 10.3.0** (`frankframework/frankframework:10.3.0@sha256:b0834456…`, `compose.issue4.yml`) met dezelfde synthetische testdata voor beide consoles:

- **Upstream-console**: de console uit het Frank-image, via `tools/serve.mjs` op `/iaf/gui-upstream/` (zelfde origin, zelfde sessie, zelfde API).
- **Nieuwe console**: de productiebuild uit `dist/` op `/iaf/gui/`.
- **Testdata**: `test/configurations/` (PaymentsDemo, MessagesDemo, SchedulerDemo, TestingDemo, AdvancedDemo, EmptyDemo, databaseconfiguratie ParityUpload), `test/logs/`, `test/larva/`, `test/liquibase/` en de gebruikers in `test/fixtures/parity-users.yml` (Observer, DataAdmin, Admin, Tester).

Stand: 10 december 2026, branch `orchestrator`. Alle tests hieronder draaien groen met `npm run check` (gemockte API) en `npm run test:live` (live 10.3.0).

## Hoe het bewijs is verzameld

| Code | Bron | Wat het bewijst |
| --- | --- | --- |
| **P** | `test/browser/parity.spec.ts` · *every matrix route opens or is refused in both consoles alike* (per rol) | Opent 37 matrixroutes met dezelfde hash in de upstream- en de nieuwe console, voor Observer, DataAdmin, Admin en Tester. Upstream telt een geannuleerde of omgeleide navigatie (routeguard) als *geweigerd*, de nieuwe console een kop *Geen toegang…*. Elk verschil moet in `accessDeviations` staan met een afwijkingscode uit dit rapport, anders faalt de test. Directe links en rollen in één toets. |
| **T** | `test/browser/accessibility.spec.ts` | Geautomatiseerde WCAG 2.2 AA-controle per route in licht en donker, zichtbare focus bij Tab, 390px zonder horizontaal scrollen, foutafhandeling live (backend onbereikbaar, serverfout per scherm, onbekende route). |
| **L** | `test/browser/live.spec.ts` | Operatortrajecten per rol tegen live 10.3.0, inclusief mutaties met bevestiging en terugcontrole via de API. |
| **M** | `test/browser/{shell,messages,configurations,logging,scheduling,testing,advanced}.spec.ts` | Browsertests met nagebootste API, voor randgevallen die live niet reproduceerbaar zijn (grote lijsten, gedeeltelijk mislukte batches, 403/500, geen JMS-factory). |
| **U** | `src/app/*.spec.ts` | Componenttests (Vitest), onder meer zoekindex en rechten. |

Uitkomst van **P** (o = opent, g = geweigerd; upstream/nieuw):

| Route | Observer | DataAdmin | Admin | Tester |
| --- | --- | --- | --- | --- |
| status, statistics, configurations (XML), configurations/manage, logging (map, bestand, settings), jms/browse-queue, webservices, scheduler, environment-variables, security-items, connections, inlinestores/overview, monitors, ibisstore-summary, liquibase, testing/larva, testing/ladybug, websocket-test | o/o | o/o | o/o | o/o |
| berichtopslag (lijst en detail), configurations/upload, logging/settings/add, scheduler/new, scheduler/edit, jdbc/browse-tables, monitors/new, triggers (nieuw en wijzigen) | g/g | o/o | o/o | o/o |
| jms/send-message, test-pipeline, jdbc/execute-query | g/g | g/g | g/g | o/o |
| configurations/manage/:name | g/**o** (A1) | g/**o** (A1) | g/**o** (A1) | g/**o** (A1) |
| test-service-listener | g/**o** (A2) | g/**o** (A2) | g/**o** (A2) | o/o |
| customView/:name | g/**o** (A3) | g/**o** (A3) | g/**o** (A3) | g/**o** (A3) |

Er is geen route waar de nieuwe console méér weigert dan upstream, en geen route waar zij een upstream-weigering opheft zonder afwijkingscode. De server blijft overal beslissen: **L** toetst per rol dat de API een mutatie van een rol zonder recht weigert (op 10.3.0 als `500 Access Denied`).

## Matrix met bewijs

Regels in de volgorde van [console-parity.md](console-parity.md#route--en-functiematrix). *Gelijk* betekent: zelfde functie, route en rechten als upstream, bewezen met de genoemde tests. *Afwijking* verwijst naar de lijst hieronder.

| # | Matrixregel | Bewijs | Uitkomst |
| --- | --- | --- | --- |
| 1 | `/` en `/**` | M *connection retry and explicit error / unknown routes*; T *an unknown route says so and links back to Status* | Afwijking **A4** (onbekende route) |
| 2 | `/error`, stacktrace, opnieuw controleren | M *connection retry…*; T *an unreachable backend shows a retry that recovers the same direct link* | Afwijking **A5** (geen automatische herhaling na 60 s) |
| 3 | `/login` | L *Frank itself issues a login challenge for the HTML and API*; M *401 stores a local return route and login resumes that route* | Gelijk; `uwu`-presentatie: **A6** |
| 4 | `/logout` | L *opens the real 10.3.0 shell, maintains a direct route, and logs out* | Gelijk |
| 5 | Applicatie- en omgevingscontext, Information | L *opens the real 10.3.0 shell…* (instantie, LOC, 10.3.0); M *version info does not call an external release feed* | Gelijk |
| 6 | Clusterkeuze, `member-name` | M *switching instance keeps the page…*, *a deep link with member…*, *lands on All instances; a timeout stays isolated…*, *All instances: replicas grouped, error store opens on the owning instance*, *All instances: an action from a row goes to that instance…*, *All instances: per-instance pages ask for an instance…*, *single instance: no badge…*; L (cluster) *lists both replicas and fetches data per member*, *All instances is the default and lists adapters from both replicas* | Gebouwd; resterende verschillen: **A7** |
| 7 | Waarschuwingen, configuratieberichten, notificaties | L/M adapterdetails tonen waarschuwingen (*filters a large list by receiver and attention…*) | Deels; kopnotificaties: **A8** |
| 8 | `/status`, tabs, zoeken/filteren, adapterdetails | P; L *confirms receiver start and stop…*; M *direct URL, context, navigation…*, *filters a large list…* | Gelijk (filters in de URL i.p.v. sessie, zie #5) |
| 9 | Eén adapter starten/stoppen | L *stops and restarts only the selected synthetic adapter after confirmation* | Gelijk |
| 10 | Start/Stop All · zoekterm | Niet gebouwd | Afwijking **A9** |
| 11 | Start/Stop All · configuratie | Niet gebouwd | Afwijking **A9** |
| 12 | Start/Stop All · All | Niet gebouwd (Full Reload wel, regel 15) | Afwijking **A9** |
| 13 | Receiver starten/stoppen, threads | L *confirms receiver start and stop…*, *shows the receiver and permits statistics while hiding both lifecycle controls* (Observer) | Starten/stoppen gelijk; threads wijzigen: **A10** |
| 14 | Configuratie herladen | L *reloads one configuration only after confirmation* | Gelijk |
| 15 | Full Reload | M *overview: find a configuration through the URL filter and reach every action from the menu* | Gelijk (live niet uitgevoerd: herlaadt de hele testinstantie) |
| 16 | Adapter- en configuratieflow | Niet gebouwd | Afwijking **A11** |
| 17 | Statistics | P; L *confirms receiver start and stop… opens the statistics route* | Gelijk |
| 18 | Opslagroute (ouder) | P; L *walks from status to the error store, one message and back with filters* | Gelijk |
| 19 | `stores/:processState` | P; L idem; M *status to error store, one message and back with filters intact* | Gelijk |
| 20 | Berichtdetail | P; L idem; M *single delete from the detail uses the Base64 id…* | Gelijk |
| 21 | Downloaden enkel/ZIP | M *a large payload is bounded and can still be downloaded* (enkel), *a ZIP download of the selection posts Base64 ids and saves messages.zip* (batch) | Gelijk |
| 22 | Opnieuw verwerken | L *confirms a resend; Frank reports the failing synthetic pipe and keeps the message*; M *a batch resend shows source, messages and consequences and reports partial failure* | Gelijk |
| 23 | Verwijderen | M *single delete from the detail…* | Gelijk |
| 24 | Berichtstatus wijzigen | M *a batch move shows source, target state and consequence before POSTing to move*, messages.spec rechtenketen | Gelijk |
| 25 | `/configurations` XML | P; L *reads configurations, versions and XML…*; M *XML: shareable name, adapter and loaded/original choice* | Gelijk; regelfragment `#L12` niet (zie #8) |
| 26 | `/configurations/manage` | P; L *uploads a new version…*; M *overview…* | Gelijk |
| 27 | `/configurations/upload` | P; L *uploads a new version after checks and confirmation…*; M *upload: wrong type, conflict and success…* | Gelijk; veld *Encoding* vervalt (10.3.0 leest het niet) |
| 28 | `/configurations/manage/:name` | P; L *uploads… compares it and deletes it again*; M *versions: compare via a shareable URL…* | Afwijking **A1** |
| 29 | Startup-versie, Auto Reload, verwijderen | L idem; M idem | Gelijk |
| 30 | `/logging`, `/logging/:directory` | P; L *finds and reads a synthetic log file…*, *flags a directory above log.viewer.maxitems…* | Gelijk |
| 31 | `/logging/:directory/:file` | P; L idem; M *a very large file stops at the limit…* | Gelijk |
| 32 | `/logging/settings` | P; L *reads settings without edit controls; the server refuses changes* | Gelijk |
| 33 | `/logging/settings/add` | P; L *adds a logger, changes its level and removes it again by reconfiguring* | Gelijk |
| 34 | `/jms/browse-queue` | P; L *sees the hub…* (geen factories); M *JMS send asks for confirmation…* | Gelijk; live end-to-end: **O1** |
| 35 | `/jms/send-message` | P; M *JMS send asks for confirmation with the destination; browse does not* | Gelijk; live end-to-end: **O1** |
| 36 | `/test-pipeline` | P; L *runs the synthetic GreetingEcho pipeline…*, *shows the ERROR outcome…*, *does not find Test a PipeLine…* | Gelijk |
| 37 | `/test-service-listener` | P; L *calls the synthetic web service listener*, *sees the section… only views service listeners* | Afwijking **A2** |
| 38 | `/webservices` | P; L *sees the hub…* | Gelijk |
| 39 | `/scheduler` | P; L *reads jobs in server time without controls…* | Gelijk (tijden in serverzone, zie #10) |
| 40 | Job pauzeren/hervatten/triggeren/verwijderen | L *creates, pauses, resumes, edits and deletes a database job after confirmation*, *runs a configured job once…* | Afwijking **A12** (rechten volgen de API) |
| 41 | `/scheduler/new` | P; L idem; M *validates a new job…* | Gelijk |
| 42 | `/scheduler/edit/:group/:name` | P; L idem; M *edits a database job under its original key* | Gelijk |
| 43 | `/environment-variables` | P; L *shows masked properties as served…*; M *environment variables: … values never searchable* | Gelijk |
| 44 | `/jdbc/execute-query` | P; L *runs a read query directly and a mutation on an isolated table after confirming* | Gelijk |
| 45 | `/jdbc/browse-tables` | P; L *browses IBISSTORE…* | Gelijk |
| 46 | `/security-items` | P; L *sees the hub, reads summaries and security items…* | Gelijk |
| 47 | `/connections` | P; L *shows masked properties as served and connections with links to status* | Gelijk |
| 48 | `/inlinestores/overview` | P; M *inline stores, webservices and security items…* | Gelijk |
| 49 | InlineStore → berichtopslag | M idem (link alleen met `browseMessages`) | Afwijking **A13** |
| 50 | `/monitors` | P; L *reads monitors and triggers…* | Gelijk |
| 51 | Monitor-XML exporteren | M *acts on the monitor in the configuration from the URL…* (href van *XML exporteren* → `monitors?xml=true` van de gekozen configuratie) | Gelijk |
| 52 | `/monitors/new` | P; L *adds a monitor and trigger, raises and clears the alarm and removes both* | Gelijk |
| 53 | Monitor wijzigen/status/verwijderen | L idem; L *may raise and edit monitors but not delete them* (DataAdmin) | Gelijk |
| 54 | `/monitors/:monitor/triggers/new` | P; L idem; M *adds a trigger with threshold validation…* | Gelijk |
| 55 | Trigger wijzigen/verwijderen | P; L idem; M *edits destinations… and deletes a trigger* | Gelijk |
| 56 | `/ibisstore-summary` | P; L *sees the hub, reads summaries…* | Gelijk |
| 57 | Ibisstore → berichtopslag | M *ibisstore summary loads from a direct link and links to the message store* | Afwijking **A13** |
| 58 | `/liquibase` | P; L *browses IBISSTORE and generates Liquibase SQL without running it* | Gelijk |
| 59 | `/testing/larva` | P; L *frames Larva and runs the synthetic scenario inside the servlet* | Gelijk |
| 60 | `/testing/ladybug-legacy` | M *filters Ladybug… explains disabled, denied and missing servlets*; live 404 zonder flag | Gelijk |
| 61 | `/testing/ladybug` | P; L *opens Ladybug filtered on this instance* | Gelijk |
| 62 | `/customView/:name` | P; L *opens a custom view by name…*; M *custom view opens by name from a direct link…* | Afwijking **A3** |
| 63 | `/websocket-test` | P; L *…echoes a WebSocket test message* | Gelijk |
| 64 | `/iaf-update` | M *version info does not call an external release feed* | Afwijking **A14** |
| 65 | Frank!Manual, Frank!Doc, Feedback, Report a Bug, GitHub | M *hub groups tools by task…* (regio *Resources*); U *finds the old help links under Geavanceerd* | Gelijk via Geavanceerd → Resources; Report a Bug: **A15** |

Een afgelegde route via **Advanced** telt alleen als die vindbaar en bruikbaar is: elk Geavanceerd-scherm staat in de hub (`/advanced`, M *hub groups tools by task…*), in het palet onder zijn oude naam (M *palette finds old console names under Geavanceerd and respects the role*) en opent in **P** als dezelfde hashroute.

## Afwijkingen die op akkoord wachten

Geen van deze afwijkingen is al geaccordeerd. Een akkoord per code (of een besluit om alsnog te bouwen) sluit de bijbehorende matrixregel.

| Code | Afwijking | Reden en gevolg | Voorstel |
| --- | --- | --- | --- |
| **A1** | Configuratieversies (`/configurations/manage/:name`) zijn voor iedere rol leesbaar. | De API staat lezen en downloaden voor elke rol toe; upstream toont de link alleen bij `manageConfiguration` en weigert de directe link zonder browserstate. Activeren, Auto Reload en verwijderen blijven bij DataAdmin/Admin/Tester (server beslist). | Akkoord |
| **A2** | Test Service Listener is voor iedere rol te openen; versturen alleen met `postServiceListener`. | Volgt `GET /test-servicelistener` (iedere rol). Upstream-guard vraagt `postServiceListener` voor de pagina. Knop blijft zichtbaar en uitgeschakeld met reden. | Akkoord |
| **A3** | Custom view opent op naam vanuit een gedeelde link. | Upstream vereist browserstate `{view}` en weigert een gedeelde URL. Alleen relatieve paden komen in een iframe. | Akkoord |
| **A4** | Een onbekende route toont *Page Not Found* met een link naar Status. | Upstream stuurt stil door naar Status. Een kapotte gedeelde link wordt zo zichtbaar. | Akkoord |
| **A5** | Geen automatische herhaling van de healthcontrole na 60 s op de foutweergave. | Operator klikt *Try again*; de directe link blijft behouden (T). | Akkoord, of 60 s-herhaling bouwen |
| **A6** | Alternatieve presentatie `uwu` niet overgenomen. | Cosmetische easter egg; past niet bij ZWART. | Akkoord |
| **A7** | Clusterkeuze gebouwd: instantiebadge en -wisselaar in de kop, `?member=` in elke link (naam, of host bij dubbele namen; ook UUID, adres of containernaam werken), nieuw scherm *Instances* met matrix configuraties × instanties. Nieuw t.o.v. upstream: modus *All instances* (`?member=all`, standaard bij meer dan één worker) met samengevoegde Adapter Status (kolom/filter Instance, replica's gegroepeerd als '2/2 running' of per instantie), Statistics (opgeteld, uitsplitsing per instantie, gemiddelden gewogen naar aantal metingen) en zoekpalet; schermen per instantie (logging, testen, configuraties, beheer) vragen dan expliciet om een instantie. Upstream kent geen samengevoegde weergave. Verschillen met upstream: parameter heet `member` i.p.v. `member-name` en blijft staan na selectie; wisselen herlaadt alleen de data; geen `/event/cluster`-websocket (ledenlijst elke 30 s via polling). | Getest tegen `compose.cluster.yml` (losse console 18090, 2 replica's). Frank 10.3.0 kent alleen een doel per sessie: het overzicht wisselt serieel per member en zet het doel daarna terug. Rechten per instantie bestaan nog niet (haakje `can(action, memberId)`). | Akkoord, of upstream-voorstel voor doel per request en `/cluster/overview` |
| **A8** | Geen notificatiecentrum en live waarschuwingen in de kop. | Waarschuwingen staan bij de adapter en configuratie. | Besluit nodig |
| **A9** | Start/Stop All (zoekresultaat, configuratie, hele instantie) ontbreekt. | Alleen per adapter en per receiver. Full Reload en herladen per configuratie zijn er wel. | **Bouwen vóór productie** aanbevolen (veelgebruikte operatoractie) |
| **A10** | Receiverthreads verhogen/verlagen ontbreekt. | Threadtelling wordt wel getoond. | Bouwen of akkoord |
| **A11** | Adapter- en configuratieflow (diagram) ontbreekt. | Geen flowweergave of PNG-export. | Bouwen of akkoord |
| **A12** | Rechten van jobacties volgen de API (`trigger`, `updateSchedule`, `deleteSchedules`) in plaats van de monitorrechten van upstream. | Zie bevindingen #10; met `monitoring.enabled=false` blijven jobacties bruikbaar. | Akkoord |
| **A13** | Opslagknoppen bij InlineStore en Ibisstore verschijnen alleen met `browseMessages`. | Upstream toont knoppen die de routeguard daarna weigert. | Akkoord |
| **A14** | Geen automatische updatecheck naar de releasefeed met instantie-UID. | Geen uitgaand verkeer zonder vraag; `/iaf-update` linkt naar GitHub-releases. | Akkoord |
| **A15** | *Report a Bug* stuurt geen servergegevens mee in de GitHub-URL. | Voorkomt ongevraagd delen van omgevingsgegevens; de operator kopieert de versie uit Version Information. | Akkoord |

## Open verificaties

| Code | Wat | Waarom open |
| --- | --- | --- |
| **O1** | JMS browse en versturen end-to-end | De testinstantie heeft geen connection factory; alleen met gemockte API getest (M). Vraagt een ActiveMQ-fixture. |
| **O2** | Upstream Cypress-trajecten F1–F6 van de pin | Niet opnieuw gedraaid; de vergelijking loopt via **P** en **L** op dezelfde instantie. |

## Browserscenario's

| Scenario | Bewijs |
| --- | --- |
| Directe links | P (37 routes × 4 rollen, beide consoles); M *known deep links keep their existing hash path*, *legacy ?directory=&file= links go to the path segments*; T herstel van een directe link na storing. |
| Operator- en leesrollen | P; L per rol (Observer, DataAdmin, Admin, Tester), elk met een serverweigering voor mutaties. |
| Foutafhandeling | T *an unreachable backend…*, *a server error on one screen stays on that screen with the reason*, *an unknown route…*; M *a backend 403 is shown as access denied*, *upload: a server-side refusal is shown as insufficient rights*, *a failed refresh keeps the previous list and marks it as stale*. |
| Grote tabellen | M *filters a large list by receiver and attention, bounds rendering, and retains stale results*; M *a large payload is bounded and can still be downloaded*; M *a very large file stops at the limit…*; L *flags a directory above log.viewer.maxitems…*. |
| Toetsenbord | T *focus is always visible while tabbing through the main screens*; M *direct URL… and keyboard skip*; taken via Ctrl/Cmd+K in shell, configurations, logging, scheduling en testing specs. |
| Toegankelijkheid | T *every route passes the automated WCAG 2.2 AA checks* (licht en donker) en *no route scrolls horizontally at 390px*. |

### Wat de automatische toegankelijkheidscontrole toetst

`test/browser/a11y.ts` is een eigen, afhankelijkheidsvrije controle (geen axe-core), uitgevoerd op 39 routes als Tester:

- `lang` op `html`, precies één `main`, een zichtbare `h1` (1.3.1, 2.4.6, 3.1.1);
- unieke ID's; `img` met `alt`; een toegankelijke naam voor elke link, knop, invoer, keuzelijst, tab en optie (1.1.1, 4.1.2, 3.3.2);
- tekstcontrast ≥ 4,5:1, of ≥ 3:1 voor grote tekst, met doorrekening van semitransparante lagen (1.4.3);
- doelgrootte van knoppen ≥ 24×24 px, met de WCAG-uitzondering *equivalent* via `data-target-equivalent` (2.5.8);
- zichtbare focusindicator bij Tab (2.4.7, 2.4.11);
- geen horizontaal scrollen op 390px (1.4.10).

Bij de eerste run vond de controle de regelnummerknoppen in de logviewer (72×19 px). Die vallen onder de uitzondering *equivalent*: het veld *Ga naar regel* doet hetzelfde en voldoet. Dat is nu expliciet gemarkeerd. Een zelftest van de controle (lage contrast, lege knop, dubbele ID, kleine knop) gaf alle verwachte meldingen.

**Handmatig nog te doen vóór productie** (niet automatisch vast te stellen): schermlezer (VoiceOver/NVDA) op Status, berichtopslag en de bevestigingsdialogen; 200%/400% zoom; reflow van dialogen; betekenisvolle focusvolgorde na sluiten van een dialoog; foutmeldingen die met `aria-live` worden aangekondigd.

## Visuele samenhang met Penpot ZWART

Vergeleken: schermafdrukken van de nieuwe console op 1440×900 (Status met uitgeklapte adapter, logbestand, configuratiebeheer) met de Penpot-renders `e32fb673…` (Secret aliases, applicatieshell) en `e39e637b…` (applicatiedetail, kaarten en chips), en de upstream-console op dezelfde routes.

**Klopt met ZWART**

- Shell: smalle rail (64px) met geel logoblok, contextkolom (248px) met applicatienaam, frameworkregel en navigatie; actief item met gele tint en donkere tekst; afmeldicoon onderaan de rail.
- Typografie: Inter Tight voor koppen (28px paginatitel), Inter 13px voor tekst, JetBrains Mono voor ID's, paden en codechips.
- Kruimelpad boven de titel; primaire actie zwart gevuld, secundair wit met rand; kaarten wit op lichtgrijze achtergrond met 1px rand en 8px radius; tabellen met grijze kopregel.
- Statuschips met stip (groen *Started*, *Connected*), DTAP-chip naast de omgeving.
- Donkere modus volgt de tokens uit `docs/design-system.md`; de contrastcontrole draait in beide modi.

**Bewuste verschillen**

- De rail heeft alleen het werkruimte-icoon; Penpot toont ook Home en Account. De console heeft geen applicatieoverzicht of accountpagina om naartoe te gaan.
- De DTAP-chip toont `LOC` neutraal grijs; Penpot kent kleuren voor TEST, ACC en PRODUCTION. `wearefrank/dtap-chip` kleurt die stadia wel.
- Het zoekveld met ⌘K en de verbindingsstatus rechtsboven staan niet in Penpot; ze horen bij het commandopalet (#6).
- Een geselecteerde adapterkaart krijgt een lichte accentrand; Penpot gebruikt die rand voor de bekeken omgevingsrij (*Viewing*). Zelfde patroon, andere context.

**Tegenover upstream**: de upstream-console (Inspinia-thema, groene accenten, Font Awesome) deelt geen visuele taal met ZWART; alleen routes, termen en contracten zijn overgenomen.

## Opnieuw uitvoeren

```sh
docker compose -p frank-console-issue4 -f compose.issue4.yml up -d
npm run check
npm run test:live                      # inclusief parity.spec.ts en accessibility.spec.ts
PARITY_OUT=/tmp npm run test:live -- parity.spec.ts   # schrijft parity-<rol>.json
```

Zet `FRANK_PREVIEW_PORT` als poort 4201 bezet is.
