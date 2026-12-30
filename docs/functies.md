# Functies per scherm

Wat elk scherm doet, welke routes en rechten het gebruikt en welke synthetische testdata erbij hoort. Terug naar de [README](../README.md).

## Navigatie

De console is volledig Engelstalig en gebruikt de namen uit de oude console (*Adapter Status*,
*Test a PipeLine*, *Ibisstore Summary* enzovoort). Het hoofdmenu is gegroepeerd zoals operators werken:
**Overview**, **Testing**, **Troubleshooting**, **Management** en **Other** (Liquibase, Inline Stores,
WebSocket Test, Version Information, Ladybug (legacy), Advanced en Testing Overview, voor zover de rol
ze mag openen). Lege groepen vallen weg. Nederlandse namen blijven zoektermen in het palet. De rail links bevat snelkoppelingen naar
Adapter Status, Statistics, Test a PipeLine, Ladybug, Logging en Ibisstore Summary. Op een telefoon klapt
**Menu** het hoofdmenu uit. Alle bestaande routes en directe links werken als voorheen.

## Adapterstatus

Open **Adapter Status** en kies een configuratie, of gebruik een directe link zoals
`/iaf/gui/#/status?configuration=PaymentsDemo&adapter=PaymentEcho`.
**Needs attention** vindt onder meer gestopte receivers, foutberichten en waarschuwingen.
Bovenaan het ongefilterde overzicht staan vier kengetallen (adapters, berichten verwerkt en in
fout sinds start, berichten in foutopslag), een gestapelde balk met de toestand per configuratie
(elk segment filtert de lijst), **Needs attention** met de vijf adapters met de meeste foutberichten
en snelkoppelingen naar Test a PipeLine, Larva, Ladybug, Logging, Ibisstore Summary en Execute Query. Alles
komt uit de al geladen adapterlijst, zonder extra verzoeken. Elke adapterkaart heeft een vaste takenrij: Error store, Statistics, Test
(met configuratie en adapter ingevuld), Logs en Ladybug. Een adapter in fout klapt zijn details vanzelf open.
Details tonen de actuele receivers en waarschuwingen. **Statistics** opent de bestaande
hashroute voor de geselecteerde adapter. Daar staan kengetallen en grafieken: verwerkt zonder en met fout, ontvangen per uur van de dag sinds start (UTC), duur per pipe met
min–max (pipelinevolgorde of traagste eerst), grootte en wachttijd per pipe en per receiver
ontvangen, afgewezen en opnieuw. Bij elke grafiek kun je **Show as table** kiezen.
**Statistics** in het menu (`#/statistics`) zet alle adapters naast elkaar. Je kunt sorteren op verwerkt, in fout
of foutopslag, en er zijn voorinstellingen `?sort=fouten` en `?sort=verwerkt`. De pagina gebruikt alleen
`GET /adapters?expanded=all`. Statusgegevens worden als verouderd gemarkeerd
na een mislukte herlaadactie of na twee minuten zonder geslaagde herlaadactie.

De lokale Compose-configuratie laadt de synthetische adapter `PaymentEcho` met receiver
`PaymentReceiver` en de lege configuratie `EmptyDemo`. Observer kan alleen lezen.
Administrator kan de synthetische receiver stoppen en starten na bevestiging van het doel.
Een geaccepteerde opdracht wordt pas als nieuwe toestand getoond nadat Frank deze terugmeldt.
De live test herstelt de receiver naar gestopt en controleert het verschil tussen de rollen.

### Volglijst (Watching)

Met de stervormige knop **Pin** (tabelrij, detailpaneel, statistiekenpagina of de paletactie
_Pin/Unpin adapter …_) zet je een adapter op de volglijst. Die verschijnt bovenaan Adapter Status
als **Watching**, met toestand, verwerkt/fouten en een kleine doorvoerlijn. Per gebruiker worden
in localStorage alleen configuratie, adapternaam en instantie (of `all`) bewaard, maximaal 20.
Frank 10.3 heeft geen tijdreeks, dus de console meet zelf: bij elke verversing (zolang er iets
vastgepind is) de tellers, en rekent het verschil om naar berichten per minuut. De lijn beslaat
dus alleen de tijd sinds de console open is (maximaal 30 minuten, alleen in het geheugen); tot er
twee punten zijn staat er _collecting…_. Een lagere teller geldt als herstart; een gat van meer dan
drie intervallen levert geen punt. In _All instances_ telt de lijn de instanties op (uitsplitsing
in de tooltip); een pin op één instantie toont alleen die instantie.

### Impactvoorbeeld bij acties

Elke bevestiging van een muterende actie (adapter/receiver starten of stoppen, threads, configuratie herladen, versies, scheduler, monitors, berichten herversturen/verwijderen/verplaatsen, acties uit het zoekpalet) toont een compacte lijst **Impact**: welke receivers stoppen, hoeveel berichten nu in verwerking zijn, welke adapters herstarten (eerste tien en "and N more"), welke versie actief is en wordt, welke run vervalt, en in een cluster welke instantie geraakt wordt. De berekening staat puur en getest in `src/app/impact.ts`; `impact-data.ts` haalt alleen vers op als de bekende data ouder is dan het verversinterval, plus de adapterstatistiek voor "in process". Lukt dat niet, dan staat er eerlijk "Impact unknown". Op ACC en PRD verschijnt een stagebanner; op PRD moet je voor destructieve acties de naam van de adapter of configuratie intypen.

## Berichtopslag

Open bij een adapter op **Adapter Status** de details en kies bij een receiver *Error store*, *Queue* of *Auditlog*, of een berichtlog van een pipe. De hashpaden van de bestaande console blijven werken, bijvoorbeeld
`/iaf/gui/#/MessagesDemo/adapters/InvoiceProcessor/receivers/InvoiceQueue/stores/Error`.
Filters, pagina en sortering staan in de URL. Opnieuw verwerken, verwijderen en verplaatsen vragen altijd eerst een bevestiging met bron, berichten en gevolgen. De configuratie `MessagesDemo` zet bij het opstarten synthetische orders en facturen klaar (waaronder een grote en een ongeldige factuur); gebruik `parity-dataadmin` / `local-dataadmin-only` om ze als DataAdmin te bekijken. Een herstart van de container vult de in-memory opslag opnieuw.

### Fouten groeperen

Met **Group by error** (in Simple standaard aan voor een foutopslag) groepeert de lijst berichten op hun foutreden (veld `comment` van de lijst-API). Variabele delen (getallen, ID's/UUID's, tijden, waarden tussen aanhalingstekens, host:poort, URL's, paden en geciteerde XML/JSON) worden plaatshouders, zodat bijvoorbeeld `3× Connection refused to <host>:<port> (JdbcSender)` ontstaat. De groepering geldt alleen voor de geladen berichten en zegt dat ook (*based on N loaded messages of M*); **Load all** haalt per 100 hooguit 1000 berichten op. Een groep openen toont de berichten en biedt opnieuw verwerken, verplaatsen en verwijderen voor de hele groep, met dezelfde rechten en een bevestiging die groep, aantal en instantie noemt. De URL bevat alleen `?groupBy=error&group=<hash>`, nooit de reden of payload.

### Van fout naar context (Investigate)

Een bericht in een foutopslag en elke adapter onder *Needs attention* hebben een rustig blok **Investigate**:

- **Logs around this moment** opent het logbestand dat het moment waarschijnlijk bevat met alleen de regels van ±30 s rondom (`?around=<epoch ms>&window=<seconden>`). De viewer toont het venster, kan verbreden (±2 min, ±10 min, ±1 uur) of alles tonen. Zonder recht `getFileContent` opent de logmap met hetzelfde venster en een voorgesteld bestand. Tijden worden in de tijdzone van de browser gelezen.
- **Ladybug report** opent Ladybug en kopieert het correlatie-id (of bericht-id) naar het klembord, met een melding op de Ladybug-pagina. Ladybug 10.3.0 kent geen filter via de URL.
- **Test with this message** opent *Test a PipeLine* voor dezelfde configuratie en adapter, met het bericht vooraf ingevuld via routerstatus (nooit in de URL); uitvoeren vraagt nog steeds een bevestiging.
- **Statistics** en **Adapter Status** van de adapter.

Links waarvoor de rol geen recht heeft, verschijnen niet. In een cluster blijft het gekozen member in de links; vanuit *All instances* gaat de instantie van de adapter mee.

## Configuraties

**Manage Configurations** in de zijbalk toont alle geladen configuraties met status, bron en versie; zoeken staat in de URL (`?q=`). Elke rij heeft een actiemenu met *Manage versions*, *Show XML*, *Show adapters* en *Herladen*; *Meer acties* bevat het downloaden van actieve configuraties, de configuratie-XML en *Reload all configurations*. Acties die de rol niet mag, blijven zichtbaar met de reden. Databaseconfiguraties openen `#/configurations/manage/<naam>` met startversie, draaiende versie, Auto Reload en een vergelijking tussen twee versies (`?compare=a,b`). **Upload Configuration** controleert type, zip-inhoud, `BuildInfo.properties` en een bestaande versie vóór verzenden. Elke mutatie vraagt eerst een bevestiging met doel en gevolg. De oude paden `#/configurations?name=…&adapter=…&loaded=false`, `#/configurations/manage` en `#/configurations/upload` blijven werken.

De Compose-fixture zet `configurations.database.autoLoad=true`; de live test uploadt zo nodig de synthetische databaseconfiguratie `ParityUpload` en laadt alleen die. Zie de [bevindingen bij de baseline](console-parity.md#bevindingen-configuratiebeheer-8-live-1030).

## Zoeken

Druk op **Ctrl+K** (macOS: **Cmd+K**) of kies **Search adapter, tool or page…** in de kopbalk. Per adapter
zijn er ook taken (*‹adapter› · statistieken / foutopslag / testen*), en wie test ziet bovenaan de groep **Recent**.
Daarin staan de laatste vijf adapters die via Test a PipeLine zijn getest. Alleen configuratie en adapter worden
per browser bewaard in `localStorage`, nooit het bericht. Het commandopalet vindt
pagina's, configuraties en adapters, ook onder namen uit de bestaande console zoals
*Adapter Status*, *Show Configurations*, *Manage Configurations*, *Upload Config*, *Log Files*, *Log Settings*, *Environment Variables*, *Connection Overview*, *Schedules* of *Monitoring*. Resultaten zijn gegroepeerd en tonen
configuratie, instantie en omgeving. Elk resultaat is een directe link, zodat dezelfde adapternaam
in meerdere configuraties apart te openen is. Pijltjestoetsen kiezen, Enter opent en Escape sluit
en zet de focus terug.

Met een leeg zoekveld staan bovenaan de laatste acht bezochte pagina's en objecten (adapters,
opslagen, logbestanden, configuraties, statistieken, testdoelen), in een cluster met hun instantie.
Per viewer in `localStorage`: alleen route en instantiesleutel, nooit bericht-id's of inhoud. Items
zonder recht vallen weg; een verdwenen instantie maakt een item grijs. Uitzetten of wissen kan in
Console Settings (*Remember recent items*, *Clear recent items*). De groep **Actions** voert
commando's uit: *Stop/Start adapter …*, *Reload configuration …*, *Resend error store of …* (opent
de opslag), *Refresh*, *Switch instance to …*, *Toggle Simple/Advanced view* en *Open Console
Settings*. Zoek op werkwoord plus naam (`stop invoice`) of begin met `>` voor alleen acties. Acties
volgen dezelfde rechten als de knoppen; elke wijziging opent eerst de bevestiging met doel, instantie
en gevolg.

Het palet toont alleen wat de rol mag openen en indexeert alleen namen van configuraties,
adapters en receivers. Berichten, payloads en instellingen worden niet opgevraagd.
Controleer nieuwe schermen met de [werkwijze voor zoekbaarheid](werkwijze-zoekbaarheid.md).

## Logging en runtime-informatie

**Logging** in de zijbalk toont de logmap met een horizontale werkbalk: zoeken (`?q=`), sorteren (`?sort=`) en, bij een afgebroken lijst boven `log.viewer.maxitems`, zoeken op de server (`?wildcard=`). Een bestand opent op `#/logging/<map>/<bestand>` met niveaufilter (`?level=`), zoekterm, aantal laatste regels (`?tail=`) en een gemarkeerde regel (`?line=`). Adapters en configuraties die in de getoonde regels voorkomen, linken terug naar **Adapter Status**. Grote bestanden stoppen zichtbaar bij 10 MiB; een mislukte verversing houdt het vorige resultaat met de melding *Possibly outdated*. Download, pop-out en pad kopiëren werken als in de bestaande console.

**Log Settings** (`#/logging/settings`, ook via *Log Settings* in het palet), **Add Logger**, **Environment Variables** en **Connection Overview** staan onder *Advanced* en zijn bereikbaar vanaf Logging. Elke wijziging van logniveaus of herconfiguratie vraagt eerst een bevestiging; Observer ziet alles alleen-lezen. De Compose-fixture koppelt `test/logs` als `/usr/local/tomcat/logs/parity`. Zie de [bevindingen](console-parity.md#bevindingen-logging-en-runtime-informatie-9-live-1030).

## Scheduler en monitors

**Scheduler** (`#/scheduler`, palet: *Schedules*) toont schedulerstatus en jobs met schema, volgende en vorige uitvoering en laatste melding. Alle tijden staan in de **servertijdzone** (`serverTimezone` uit `server/info`), met afwijking, en de pagina meldt het als de browser in een andere zone staat. Filters staan in de URL (`?group=`, `?q=`, `?state=`). Pauzeren, hervatten, nu uitvoeren, wijzigen en verwijderen (databasejobs) en de scheduler pauzeren of starten vragen eerst een bevestiging met job, groep, schema en tijdzone. **Add Job** (`#/scheduler/new`) verschijnt bij `loadDatabaseSchedules.active=true`.

**Monitors** (`#/monitors?configuration=…`, palet: *Monitoring*) toont per configuratie alarmstatus, bron, bestemmingen en triggers. Alarm activeren of wissen, monitor wijzigen of verwijderen, monitor en trigger toevoegen, wijzigen en verwijderen tonen vooraf configuratie en monitor. Bij een fout blijven ingevulde waarden staan. De Compose-fixture laadt de synthetische configuratie `SchedulerDemo`. Zie de [bevindingen](console-parity.md#bevindingen-scheduler-monitors-en-triggers-10-live-1030).

## Testen

**Testing** (`#/testing`, palet: *Testing*) bundelt de testtools en toont per tool of hij herontworpen of ingebed is en of hij voor jouw rol beschikbaar is. **Test a PipeLine** (`#/test-pipeline?configuration=…&adapter=…`, palet: *Test a PipeLine*) en **Test Service Listener** (`#/test-service-listener?service=…`) zijn herontworpen: tekst of bestand (ZIP voert elk bestand apart uit), tekenset en sessiesleutels, eerst een bevestiging met omgeving en doel, daarna status en uitvoer met links naar Status en Ladybug. Bericht en resultaat komen nooit in de URL of browseropslag. **Larva**, **Ladybug** en **Ladybug (legacy)** (`#/testing/larva`, `#/testing/ladybug`, `#/testing/ladybug-legacy`) blijven de bestaande servlets in een kader met pop-out; de servlet beslist zelf over toegang.

Frank reserveert testen voor IbisTester: meld je aan als `parity-tester` / `local-tester-only`. De Compose-fixture laadt `TestingDemo` (adapters `GreetingEcho` en `RejectingCheck`) en het Larva-scenario uit `test/larva/`. Zie de [bevindingen](console-parity.md#bevindingen-testing-sectie-11-live-1030).

## Geavanceerd

**Advanced** (`#/advanced`, palet: *Advanced*) is de vaste plek voor specialistische beheertools, gegroepeerd op taak, met de oude hashpaden: **Execute Query** (`#/jdbc/execute-query`, alleen IbisTester; elke query behalve een leesquery na bevestiging), **Browse Tables** (`#/jdbc/browse-tables?datasource=…&table=…`), **Ibisstore Summary** (`#/ibisstore-summary?datasource=…`), **Liquibase**, **Browse Queue** en **Send Message** (na bevestiging), **Inline Stores**, **Webservices**, **Security Items**, **WebSocket Test**, **Version Information** (`#/iaf-update`, zonder externe updatecheck) en custom views (`#/customView/<naam>`). Alle tools zijn ook te vinden via Ctrl/Cmd+K op hun oude consolenaam. De Compose-fixture voegt `AdvancedDemo` (een ApiListener) en twee custom views toe; `test/liquibase/` bevat een synthetische changelog. Zie de [bevindingen](console-parity.md#bevindingen-12-geavanceerd).

## Upstream-console ernaast en terugvallen

`npm start` levert de upstream-console van Frank ook op <http://127.0.0.1:4201/iaf/gui-upstream/>. `FRANK_CONSOLE=upstream npm start` laat `/iaf/gui/` weer de upstream-console leveren (terugval). Zie [omschakelplan](omschakelplan.md).
