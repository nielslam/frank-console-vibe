# Frank!Console

Lokale Angular-appshell voor Frank!Framework 10.3.0. De navigatie, typografie, kleuren en focusstijl volgen het [WeAreFrank-ontwerpsysteem](docs/design-system.md). Herbruikbare componenten staan in `src/app/wearefrank/`. De [functionele baseline](docs/console-parity.md) beschrijft de bestaande operatortrajecten.

## Lokaal starten

Gebruik Node 24.21.0 (zie `.nvmrc`), npm, Docker Compose en voor de browsertests Google Chrome. Gebruik `CHROME_CHANNEL` voor een andere geïnstalleerde Playwright-browservariant.

```sh
npm ci
docker compose -p frank-console-issue4 -f compose.issue4.yml up -d
npm run build
npm start
```

Open <http://127.0.0.1:4201/iaf/gui/#/status>. Frank vraagt zelf om HTTP Basic-aanmelding. Kies `parity-observer` met testwachtwoord `local-observer-only`, of `parity-admin` met `local-admin-only`. Deze gegevens horen uitsluitend bij de synthetische, lokaal gebonden H2-testfixture. De Frank-container luistert op `127.0.0.1:18084`; de appshell en haar API-proxy luisteren op `127.0.0.1:4201`.

```sh
docker compose -p frank-console-issue4 -f compose.issue4.yml down
```

## Controleren

```sh
npm run check
npm run test:live
```

`check` draait ESLint, de productiebuild met strikte TypeScript- en templatecontrole, Angular-componenttests en Chrome-tests met nagebootste API-responses. `test:live` gebruikt de actieve Frank-container en de gebouwde bestanden. De tests gebruiken lokale poorten 4200 en 4201 en beëindigen hun tijdelijke webserver na afloop.

Voor lokale iteratie is er ook `npm run dev` op poort 4200 met de Angular API-proxy. Gebruik `npm start` voor het browser-aanmeldproces van Frank. De lokale Node-server geeft de bestaande Frank-aanmeldchallenge door. De appshell haalt rollen en toegestane links apart uit de Frank API, bewaart alleen een interne terugkeerroute bij sessieverloop en laat authenticatie en de uiteindelijke autorisatie bij Frank. De document- en API-paden blijven gescheiden, zodat de appshell ook onder een deploymentcontext te bundelen is met de relatieve base href.

## Adapterstatus

Open **Status** en kies een configuratie, of gebruik een directe link zoals
`/iaf/gui/#/status?configuration=PaymentsDemo&adapter=PaymentEcho`.
**Aandacht nodig** vindt onder meer gestopte receivers, foutberichten en waarschuwingen.
Details tonen de actuele receivers en waarschuwingen. **Statistieken** opent de bestaande
hashroute voor de geselecteerde adapter. Statusgegevens worden als verouderd gemarkeerd
na een mislukte herlaadactie of na twee minuten zonder geslaagde herlaadactie.

De lokale Compose-configuratie laadt de synthetische adapter `PaymentEcho` met receiver
`PaymentReceiver` en de lege configuratie `EmptyDemo`. Observer kan alleen lezen.
Administrator kan de synthetische receiver stoppen en starten na bevestiging van het doel.
Een geaccepteerde opdracht wordt pas als nieuwe toestand getoond nadat Frank deze terugmeldt.
De live test herstelt de receiver naar gestopt en controleert het verschil tussen de rollen.

## Berichtopslag

Open bij een adapter op **Status** de details en kies bij een receiver *Foutopslag*, *Wachtrij* of *Auditlog*, of een berichtlog van een pipe. De hashpaden van de bestaande console blijven werken, bijvoorbeeld
`/iaf/gui/#/MessagesDemo/adapters/InvoiceProcessor/receivers/InvoiceQueue/stores/Error`.
Filters, pagina en sortering staan in de URL. Opnieuw verwerken, verwijderen en verplaatsen vragen altijd eerst een bevestiging met bron, berichten en gevolgen. De configuratie `MessagesDemo` zet bij het opstarten synthetische orders en facturen klaar (waaronder een grote en een ongeldige factuur); gebruik `parity-dataadmin` / `local-dataadmin-only` om ze als DataAdmin te bekijken. Een herstart van de container vult de in-memory opslag opnieuw.

## Zoeken

Druk op **Ctrl+K** (macOS: **Cmd+K**) of kies **Zoeken** in de kopbalk. Het commandopalet vindt
pagina's, configuraties en adapters, ook onder namen uit de bestaande console zoals
*Adapter Status*, *Show Configurations* of *Log Files*. Resultaten zijn gegroepeerd en tonen
configuratie, instantie en omgeving. Elk resultaat is een directe link, zodat dezelfde adapternaam
in meerdere configuraties apart te openen is. Pijltjestoetsen kiezen, Enter opent en Escape sluit
en zet de focus terug.

Het palet toont alleen wat de rol mag openen en indexeert alleen namen van configuraties,
adapters en receivers. Berichten, payloads en instellingen worden niet opgevraagd.
Controleer nieuwe schermen met de [werkwijze voor zoekbaarheid](docs/werkwijze-zoekbaarheid.md).

**Logging** en **Configuraties** blijven routerbestemmingen. De inhoudelijke schermen volgen in afzonderlijke issues.
