# Werkwijze: routes, labels, rechten en zoekbaarheid

Loop deze lijst na bij elk nieuw of gewijzigd scherm. Bron voor bestaande namen en rechten is de [functionele baseline](console-parity.md).

1. **Route.** Voeg het pad toe aan `src/app/app.routes.ts`. Bewaar bestaande hashpaden en queryparameters uit de baseline, zodat oude directe links blijven werken. Een scherm zonder route komt nergens in navigatie of zoeken.
2. **Label.** Geef het scherm een Nederlandse titel in `NAVIGATION` (`src/app/search-index.ts`) en dezelfde titel in de routedata. Zet de naam uit de bestaande console (zijbalk of kop, bijvoorbeeld `Log Files` of `Show Configurations`) en gangbare Nederlandse varianten in `synonyms`.
3. **Recht.** Gebruik in `permission` exact de Frank-discoverynaam van de lees-GET uit de baseline. Dezelfde naam bepaalt zijbalk, directe route (`allowed` in `app.ts`) en zoekresultaat. Controleer met een rol zonder dat recht dat link, resultaat en pagina verdwijnen of `Geen toegang` tonen.
4. **Plaats.** Dagelijkse schermen staan in de zijbalk. Specialistische schermen krijgen `advanced: true`: ze verschijnen dan alleen onder **Geavanceerd** in zoeken en via contextlinks vanaf het verwante scherm.
5. **Objecten.** Indexeer alleen namen en context (configuratie, omgeving), nooit berichten, payloads, properties, wachtwoorden of andere waarden. Neem in `buildIndex` alleen expliciet gekozen velden over en haal objecten alleen op als het recht aanwezig is. Geef elk object een directe link met alle context in de URL, zoals `/status?configuration=X&adapter=Y`.
6. **Tests.** Breid `src/app/search-index.spec.ts` uit met de oude naam, een rol zonder recht en dubbele namen over configuraties. Voeg in `test/browser/shell.spec.ts` een taak toe die zowel via Ctrl/Cmd+K als via gewone navigatie slaagt. Draai `npm run check`.
7. **Contextschermen.** Schermen die bij een object horen (zoals berichtopslag onder een adapter) krijgen geen `NAVIGATION`-item. Registreer de route, controleer het recht in `allowed` (`app.ts`), link ernaar vanaf het verwante scherm en indexeer ze als objectgroep in `buildIndex`, met hun eigen leesrecht.
