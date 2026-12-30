# Meerdere instanties (cluster)

Hoe de console meerdere Frank!Framework-instanties toont via de cluster members van de managementbus. Terug naar de [README](../README.md).

## Opzet

In productie draaien meerdere Frank!Framework-instanties zonder eigen console (`HazelcastInboundGateway`) en één losse Frank!Console (`HazelcastOutboundGateway`) die ze allemaal toont. `compose.cluster.yml` bootst dat lokaal na: een losse console op poort 18090 en de service `frank` met twee replica's. Beide replica's heten `FrankCluster`; ze verschillen in member-id, adres (`frank-console-vibe-cluster-frank-1`, `-frank-2`) en containernaam.

```sh
npm run up:cluster   # docker compose -f compose.cluster.yml up -d
npm run build
FRANK_PREVIEW_PORT=4302 FRANK_BACKEND_PORT=18090 npm start
```

Open <http://localhost:4302/iaf/gui/> en meld je aan met `admin` / `admin`. Gebruik `localhost` en niet `127.0.0.1`: cookies horen bij de host en niet bij de poort, dus zo botst de sessie niet met de testinstantie op 4301. `FRANK_BACKEND_BASE=http://host:poort` kan in plaats van `FRANK_BACKEND_PORT`. De losse console levert de API net als de ingebedde onder `/iaf/api`; de upstream-console zelf staat daar op `/`.

## Wat je ziet

- **All instances** (`?member=all`, startpagina bij meer dan één worker; ook zonder `?member=` in de link): alles in één console.
  - *Adapter Status*: alle adapters van alle instanties in één lijst. Replica's staan standaard gegroepeerd per configuratie/adapter (*2/2 running*, *Not on …*), uit te klappen per instantie; *Per instance* toont een platte lijst met de instantie bij elke rij. Filter *Instance*, KPI's opgeteld, staafdiagram per configuratie en per instantie, tabel *Per instance* met bereikbaarheid en tijd van de laatste ophaling. *Needs attention* noemt de instantie.
  - Acties (start/stop, threads) en links vanuit een rij (foutopslag, berichten, testen, logs, Ladybug) gaan naar de instantie van die rij (`?member=<sleutel>`); de bevestiging noemt de instantie.
  - *Statistics* telt op over de instanties die antwoordden en toont per instantie verwerkt, fouten, foutpercentage en foutopslag op één schaal. Statistieken van één adapter voegen alle replica's samen: aantallen opgeteld, gemiddelden gewogen naar aantal metingen (nooit een gemiddelde van gemiddelden), minimum en maximum over alle instanties; een tabel noemt welke instanties meededen.
  - Een instantie die niet antwoordt (timeout na 8 s) staat in een banner *Partial data*; de rest blijft werken.
  - Schermen die per instantie werken (logging, testen, configuraties, scheduler, beheer) kiezen niet stil een instantie: ze vragen eerst welke. Daarna geldt het gedrag van één instantie.
  - Het zoekpalet vindt adapters van alle instanties, elk met de instantie erbij; kiezen opent die instantie.
  - Kies in de wisselaar een instantie om in te zoomen, of *All instances* om terug te gaan.
- **Instances**: een kaart per instantie met naam, host, adres, versie, starttijd (oudste adapter), bereikbaarheid en laatste ophaling, plus een matrix configuraties × instanties met status, adapters in fout en berichten. Een cel opent die configuratie op die instantie.
- **Instantiebadge** in de kop: van welke instantie de getoonde data komt. Klik erop om te wisselen; de pagina blijft, alleen de data laadt opnieuw. Bevestigingsdialogen noemen de instantie.
- **`?member=`** staat in elke link en deeplink: de naam, of bij dubbele namen de host uit het adres. UUID, volledig adres of containernaam werken ook.
- Het zoekpalet vindt instanties; adapters tonen de instantie als context.

## Hoe het werkt

Alle samengevoegde schermen en het overzicht Instances delen één ophaaldienst (`Aggregator`, `src/app/aggregator.ts`): per member serieel, resultaat per member bewaard, een lopende ronde wordt gedeeld en verse data (minder dan 15 s oud) niet opnieuw opgehaald. Het rekenwerk (groeperen, optellen, gewogen gemiddelden) staat los in `src/app/aggregate.ts`.

Frank 10.3.0 kent per HTTP-sessie één doel-member (`POST /iaf/api/cluster/members {id}`, met de `XSRF-TOKEN`-cookie als `X-XSRF-TOKEN`-header). Het overzicht vraagt de members daarom na elkaar op (maximaal 8 s per member), zet het doel daarna terug en ververst elke 30 s. Een trage instantie blokkeert de rest niet en wordt als *Timed out* gemeld. Zonder workers (de ingebedde console geeft `[]`) blijft alles als vanouds: geen badge, geen Instances. Rechten gelden voor de hele console; `ClusterService.can(action, memberId)` is het haakje voor rechten per instantie.

## Live test

De live clustertest draait tegen deze opzet:

```sh
FRANK_PREVIEW_PORT=4203 npm run test:live:cluster
```
