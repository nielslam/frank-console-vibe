# WeAreFrank-ontwerpsysteem voor Frank!Console

Ontwerpspecificatie voor issue #3. Open [het lokale ontwerpvoorbeeld](design-system.html) in een browser. Het voorbeeld bevat synthetische gegevens. Het staat los van de Frank!Console-runtime.

## Semantische tokens

| Groep | CSS-token en voorbeeldwaarde | Gebruik |
| --- | --- | --- |
| Koppen | `--head` Inter Tight, daarna Arial Narrow of sans-serif | Pagina- en sectiekoppen, gewicht 700. |
| Interface | `--ui` Inter, daarna de systeemfont | Body 16 px met regelhoogte 1,5. Besturing 16 px, dicht gegevensoverzicht 14 px, metadata 12 px. |
| Technische tekst | `--mono` JetBrains Mono, daarna SF Mono of Consolas | Tijden, identifiers, logregels en technische waarden. |
| Oppervlakken | `--surface` `#ffffff`, `--workspace` `#f8f9fa` | Witte navigatie, kaarten en dialoog. Lichtgrijs werkvlak. |
| Tekst en links | `--ink` `#17191d`, `--muted` `#525963`, `--link` `#174ea6` | Antraciet voor nadruk. Gebruik onderstreping voor links tussen tekst. |
| Accent | `--accent` `#fdc300` met `--ink` | Merkaccent, selectie en primaire aandacht. Geef een selectie ook typografisch en programmatisch aan. |
| Scheiding | `--line` `#c6cbd2`, besturingsrand `#727983` | Zachte scheiding tussen panelen, zichtbaar omlijnde knoppen en invoervelden. |
| Afstand | `--s1`–`--s8` op een schaal van 4 px | 8–12 px tussen besturingen, 16–24 px in panelen en 24–32 px tussen secties. |
| Focus | `--focus` blauwe ring `#174ea6` | Zichtbaar bij toetsenbordbediening en buiten de rand van de besturing. |
| Dichtheid | Sidebar `--side: 15rem`, tabeltekst 14 px, rijpadding 11 × 14 px | Compacte rijen voor operationele lijsten. Knoppen en velden zijn minimaal 40 px hoog. Op smalle schermen valt de navigatie boven de inhoud en scrollen tabellen binnen hun regio. |

### Status en DTAP

| Betekenis | Zichtbare aanduiding | Voorgrond / achtergrond |
| --- | --- | --- |
| Status operationeel | stip en ‘Operationeel’ | `#176b3a` / `#e8f4ec` |
| Status waarschuwing | driehoek en ‘Waarschuwing’ of ‘Vertraagd’ | `#754700` / `#fff4d6` |
| Status fout | uitroepteken en ‘Fout’ | `#a12622` / `#fdebea` |
| Status informatief | stip en ‘Info’ | `#174ea6` / `#eaf1fb` |
| Development | commandosymbool en ‘Development’ | `#174ea6` / `#eaf1fb` |
| Test | zeshoek en ‘Test’ | `#5b3b91` / `#f1ebfa` |
| Acceptance | open ruit en ‘Acceptance’ | `#754700` / `#fff4d6` |
| Production | gevulde ruit en ‘Production’ | `#17191d` / `#e7eaee` |

Omgeving en gezondheid krijgen elk een eigen kolom of label. Ze blijven afzonderlijk zichtbaar wanneer een omgeving een storing heeft. Het label draagt de betekenis. Decoratieve iconen bij een al zichtbare naam zijn voor hulptechnologie verborgen.

## Vertaling van de Penpot-pagina

De bron is `designsystem WIP.penpot`, pagina **06 · Voorbeeldschermen - portal ZWART (copy)**. De drie v2-schermen zijn getoetst aan de bronvormen en kleurvullingen.

| Penpot | Toepassing in Frank!Console |
| --- | --- |
| **Screen — Applications (v2)** | Witte zijbalk, duidelijke toepassingsnaam en rustige groepering. Vertaal de kaarten naar scanbare rijen voor **Status** en adapteroverzicht. De applicatiekaart blijft een portaalpatroon. |
| **Screen — Application detail environment (v2)** | Zet omgeving, adapterstatus en waarschuwingen bij elkaar. Vertaal dat naar de bestaande status- en adapterdetails. Gebruik de variant **Warning banner — multiple warnings (options)** voor een samenvatting met een link naar de betreffende informatie. |
| **Screen — Log (A · Horizontal toolbar) (v2)** | Zet gelabelde zoek-, niveau- en datumfilters boven de regels. Koppel dit aan de bestaande **Logging**-bestemming en houd technische waarden leesbaar. Het prototype gebruikt één vaste lokale dataset. |

Portaalpatronen zoals applicaties registreren en een omgeving promoveren blijven herkenbare ontwerpvoorbeelden. Raadpleeg de [functionele baseline](console-parity.md) voor bestaande Console-acties en bijbehorende rechten.

## Componenten en varianten

- **Navigatie** gebruikt één actieve bestemming, een springlink naar de inhoud en zichtbare toetsenbordfocus.
- **Tabellen en filters** gebruiken kolomkoppen, een telmelding en een afzonderlijke scrollregio. Zoeken op naam of adapter werkt samen met omgeving- en statusfilters. De logfilters werken op de lokale voorbeeldregels.
- **Statuschips en waarschuwingen** combineren naam, symbool en kleur. De waarschuwing verwijst naar logs. Het detailpaneel klapt open met een native samenvatting.
- **Formulier en bevestiging** hebben zichtbare labels, hersteltekst en een lokaal statusbericht. De dialoog kiest eerst Annuleren en geeft de focus terug aan de knop die hem opende.
- **Leeg, laden en fout** hebben een eigen boodschap. Het lege overzicht biedt filterherstel, de laadvariant toont tekst naast de tijdelijke vorm en de foutvariant biedt opnieuw proberen. Hover maakt interactie zichtbaar. Toetsenbordfocus heeft een eigen ring.

## WCAG 2.2 AA

De controles richten zich op [WCAG 2.2](https://www.w3.org/TR/WCAG22/) 1.4.3 (tekstcontrast), 1.4.11 (contrast van besturing), 2.1.1 (toetsenbord), 2.4.7 (zichtbare focus), 2.4.11 (focus in beeld) en 2.5.8 (doelgrootte). Hanteer 4,5:1 voor gewone tekst, 3:1 voor grote tekst en voor relevante besturingsranden en focus. De minimumnorm voor pointerdoelen is 24 × 24 CSS-pixels, behoudens de uitzonderingen in 2.5.8.

Een lokale Chrome-controle mat de laagste geteste tekstcombinatie op 5,81:1, de focuskleur op het lichte werkvlak op 7,44:1 en de invoerrand op wit op 4,39:1. De bevestiging opent via Enter, houdt de tabfocus in de dialoog en geeft bij Escape de focus terug aan de opener. Ook zoeken, filters wissen, de lege staat, het detailpaneel en het formulier zijn gecontroleerd. Op 390 CSS-pixels bleef de horizontale scroll binnen de tabellen.

De gerichte controles gelden voor het lokale voorbeeld. Controle met een schermlezer, de uiteindelijke frontend en de echte Frank!Console hoort bij het latere bouwwerk.
