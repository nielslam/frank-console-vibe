# Frank!Console Vibe

> **Dit is een vibe-coded proof of concept van de Frank!Console.** Het project is gemaakt om de
> mogelijkheden van een nieuwe console te verkennen en uit te proberen. Het is **geen officiële
> vervanging** van de Frank!Console en **niet bedoeld voor productie**. De code is grotendeels
> geschreven door AI-agents (Claude Code), in korte iteraties op basis van GitHub-issues en een
> Penpot-ontwerp.

Frank!Console Vibe is een Angular-console voor Frank!Framework 10.3.0. Ze praat met de bestaande
Frank API, gebruikt dezelfde routes en rechten als de huidige console en draait naast de
upstream-console achter een kleine proxy.

## Wat is verkend

- **Nieuwe UI op de WeAreFrank UI-library** (`@frankframework/ui-angular`), inclusief dark mode.
- **Taakgerichte navigatie** (Overview, Testing, Troubleshooting, Management, Other), een
  **Simple/Advanced-weergave** en **Console Settings** met voorkeuren per gebruiker.
- **Grafieken en statistieken**: kengetallen, toestand per configuratie, doorvoer en duur per pipe,
  telkens ook als tabel.
- **Meerdere instanties** via de cluster members van de managementbus: instantiebadge en -wisselaar,
  overzicht *Instances* en een samengevoegde weergave *All instances*.
- **Gemak voor operators**:
  - commandopalet (Ctrl/Cmd+K) met recente items en acties;
  - fouten groeperen in een foutopslag;
  - *Investigate*: van fout naar logregels, Ladybug en testbericht;
  - volglijst (*Watching*) met kleine doorvoerlijnen;
  - impactvoorbeeld bij elke muterende actie;
  - Monaco-viewer met XML-highlighting voor configuraties.

## Bekende beperkingen

- Frank 10.3.0 levert geen tijdreeksen, geen rechten per instantie en geen URL-filter voor Ladybug.
  De console meet doorvoer daarom zelf (alleen zolang ze openstaat), rechten gelden voor de hele
  console en Ladybug krijgt het correlatie-id via het klembord.
- Een cluster kent per HTTP-sessie één doel-member; de samengevoegde weergave vraagt instanties
  daarom na elkaar op.
- De UI-library mist nog onderdelen; zie de [knelpunten](docs/frankframework-ui.md#knelpunten).
- Afwijkingen ten opzichte van de upstream-console staan in het
  [pariteitsrapport](docs/pariteitsrapport.md#afwijkingen-die-op-akkoord-wachten).

## Snel starten

Nodig: Node 24 (zie `.nvmrc`), Docker met Compose en Google Chrome voor de browsertests.

```sh
npm ci
npm run up        # docker compose up -d: Frank 10.3.0 op 127.0.0.1:18084
npm run build
npm start         # console + proxy op 127.0.0.1:4201
```

| Wat | URL |
| --- | --- |
| Frank!Console Vibe | <http://127.0.0.1:4201/iaf/gui/> |
| Upstream-console ernaast | <http://127.0.0.1:4201/iaf/gui-upstream/> |
| Frank zelf | <http://127.0.0.1:18084/> |

Aanmelden met `admin` / `admin` (alle rollen) of met een rolgebruiker: `parity-observer` /
`local-observer-only`, `parity-admin` / `local-admin-only`, `parity-dataadmin` /
`local-dataadmin-only`, `parity-tester` / `local-tester-only`. Deze gegevens horen alleen bij de
synthetische, lokaal gebonden testopzet.

Stoppen: `npm run down`. Voor snelle iteratie is er `npm run dev` (Angular dev-server op 4200 met
API-proxy).

## Testopzetten

| Opzet | Bestand | Starten | Console |
| --- | --- | --- | --- |
| Eén instantie (standaard) | `compose.yml` | `npm run up` | 18084, preview via `npm start` |
| Cluster: losse console + 2 replica's | `compose.cluster.yml` | `npm run up:cluster` | 18090 |
| FF!Test-cluster (optioneel) | `compose.fftest.yml` | `npm run up:fftest` | 18095 |

Cluster bekijken met de nieuwe console:

```sh
FRANK_PREVIEW_PORT=4302 FRANK_BACKEND_PORT=18090 npm start
# open http://localhost:4302/iaf/gui/  (admin / admin)
```

Gebruik `localhost` en niet `127.0.0.1`, zodat de sessiecookie niet botst met de enkele instantie.
De FF!Test-opzet is zwaar: hij vereist `docker login private.docker.nexus.frankframework.org`, het
image bestaat alleen voor amd64 (emulatie op Apple Silicon) en opstarten duurt minuten. Stoppen met
`npm run down:fftest`. Meer in [multi-instance](docs/multi-instance.md).

## Controleren

```sh
npm run check              # ESLint, productiebuild, unittests, browsertests met gemockte API
npm run test:live          # live tegen compose.yml (start zelf een preview op 4201)
npm run test:live:cluster  # live tegen compose.cluster.yml
```

Is poort 4201 bezet, zet dan `FRANK_PREVIEW_PORT` (bijvoorbeeld `4202`). Een andere Chrome-variant
kies je met `CHROME_CHANNEL`.

## Projectstructuur

```
src/app/            Angular-app (schermen, services, src/app/wearefrank/ eigen componenten)
test/browser/       Playwright-tests: gemockt (*.spec.ts) en live (live, parity, accessibility, cluster-live)
test/configurations/ synthetische Frank-configuraties; test/fixtures, logs, larva, liquibase: testdata
tools/serve.mjs     statische server + proxy naar Frank, met upstream-console ernaast
vendor/             vastgezette builds van de Frank!Framework UI-library
```

## Documentatie

- [Functies per scherm](docs/functies.md): wat elk scherm doet, routes en testdata
- [Meerdere instanties](docs/multi-instance.md): clusteropzet en samengevoegde weergave
- [Instellingen](docs/instellingen.md): Console Settings en hoe je een instelling toevoegt
- [Ontwerpsysteem](docs/design-system.md) ([voorbeeldpagina](docs/design-system.html))
- [Migratie naar de UI-library en knelpunten](docs/frankframework-ui.md)
- [Functionele baseline](docs/console-parity.md) en [pariteitsrapport](docs/pariteitsrapport.md)
- [Omschakel- en terugvalplan](docs/omschakelplan.md)
- [Werkwijze zoekbaarheid](docs/werkwijze-zoekbaarheid.md): checklist voor nieuwe schermen

Licenties en herkomst: zie `NOTICE`.
