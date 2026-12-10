# Omschakel- en terugvalplan Frank!Console · #13

Dit plan beschrijft hoe de nieuwe console de upstream-console van Frank!Framework 10.3.0 vervangt op `/iaf/gui/`, hoe je in minder dan een minuut terugvalt, en welke bouw- en licentievereisten gelden. De proefuitrol is lokaal uitgevoerd op 10 december 2026 (zie [Proefuitrol](#proefuitrol-lokaal-uitgevoerd)).

## Uitgangspunten

- **Frank blijft ongewijzigd.** Geen nieuwe image, geen andere configuratie. De nieuwe console is statische bestanden plus een reverse proxy. Authenticatie, autorisatie en alle API's blijven bij Frank (`/iaf/api`, servlets onder `/iaf/*`).
- **Zelfde URL's.** De nieuwe console gebruikt dezelfde hashroutes als de upstream-console (bewezen in `parity.spec.ts`). Bladwijzers en gedeelde links werken in beide richtingen, behalve routes die alleen de nieuwe console kent (`#/advanced`, `#/testing`): upstream valt daar terug op Status.
- **Upstream blijft bereikbaar.** Tijdens de overgang staat de upstream-console naast de nieuwe op `/iaf/gui-upstream/`. Upstream leidt zijn API-pad af uit het deel vóór `/iaf/gui` in de locatie, dus dat pad werkt zonder aanpassing.
- **Eén schakelaar.** Omschakelen en terugvallen is één instelling in de proxy, geen deploy van Frank.

## Architectuur

```
browser ──► reverse proxy (tools/serve.mjs lokaal, of nginx/ingress)
              ├─ /iaf/gui/            → nieuwe console (dist/frank-console/browser)   [FRANK_CONSOLE=new]
              │                       → Frank /iaf/gui/ (upstream)                    [FRANK_CONSOLE=upstream]
              ├─ /iaf/gui-upstream/   → Frank /iaf/gui/ (altijd, voor vergelijking en noodgebruik)
              ├─ /iaf/api/**, /iaf/api/ws (WebSocket), /iaf/larva, /iaf/ladybug,
              │  /iaf/testtool, /iaf/frankdoc → Frank, ongewijzigd
              └─ overige paden        → Frank (in productie) / 404 (lokaal)
```

`tools/serve.mjs` implementeert dit lokaal:

| Variabele | Waarden | Effect |
| --- | --- | --- |
| `FRANK_CONSOLE` | `new` (standaard), `upstream` | Wat `/iaf/gui/` levert. Een andere waarde stopt de server met een fout. |
| `FRANK_BACKEND_PORT` | standaard `18084` | Frank-instantie achter de proxy. |
| `FRANK_PREVIEW_PORT` | standaard `4201` | Luisterpoort. |
| `FRANK_STATIC_DIR` | standaard `dist/frank-console/browser` | Map met de build. |

De shell-HTML van de nieuwe console vraagt eerst `GET /iaf/api/server/info` en geeft Franks eigen `401`-challenge door, zodat aanmelden precies zo verloopt als bij upstream.

### Productievoorbeeld (nginx)

```nginx
# Omschakelen: zet $console op "new"; terugvallen: "upstream" en nginx -s reload.
map "" $console { default new; }

location = /iaf/gui { return 302 /iaf/gui/; }
location /iaf/gui-upstream/ {
    proxy_pass http://frank:8080/iaf/gui/;
}
location /iaf/gui/ {
    if ($console = upstream) { proxy_pass http://frank:8080; }
    # Laat Frank de sessie bewaken voordat de shell geladen wordt (zoals tools/serve.mjs).
    auth_request /iaf/api/server/info;
    alias /srv/frank-console/browser/;
    try_files $uri /iaf/gui/index.html;
}
location /iaf/ {
    proxy_pass http://frank:8080;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;      # /iaf/api/ws (STOMP)
    proxy_set_header Connection $connection_upgrade;
}
```

Het voorbeeld is niet tegen een echte nginx getest; de lokale proef gebruikt `tools/serve.mjs`. Toets `auth_request` met de authenticatiemethode van de doelomgeving (Basic, OAuth of container) voordat je het overneemt.

## Draaiboek

### 0. Voorbereiden (dag −5 tot −1)

1. Bouw met Node 24.21.0: `npm ci && npm run check`. Bewaar `dist/frank-console/` (inclusief `3rdpartylicenses.txt`) als artefact met de commit-hash.
2. Draai `npm run test:live` tegen een acceptatie-instantie met **dezelfde Frank-versie** als productie. De console is gebouwd en geverifieerd tegen 10.3.0; een andere versie vraagt eerst een nieuwe pariteitsrun (`parity.spec.ts`).
3. Leg de openstaande afwijkingen uit [pariteitsrapport.md](pariteitsrapport.md#afwijkingen-die-op-akkoord-wachten) voor; zonder akkoord op **A9** (Start/Stop All) niet naar productie.
4. Zet de proxy neer met `FRANK_CONSOLE=upstream`: gebruikers merken niets, `/iaf/gui-upstream/` werkt al.
5. Informeer operators: zelfde adres, zelfde aanmelding, oude console bereikbaar via `/iaf/gui-upstream/`, nieuwe zoekfunctie met Ctrl/Cmd+K, specialistische tools onder *Geavanceerd*.

### 1. Omschakelen (T)

1. Zet `FRANK_CONSOLE=new` (of `$console new`) en herstart/herlaad de proxy. Frank zelf herstart niet.
2. Rooktest (5 minuten), als Observer en als beheerrol:
   - `/iaf/gui/` vraagt aanmelding en toont *Adapterstatus* met instantie, DTAP-stadium en versie;
   - `#/status?configuration=<conf>&adapter=<adapter>` opent de adapter;
   - een logbestand, de scheduler en een berichtopslag openen;
   - `/iaf/gui-upstream/` toont nog steeds de upstream-console;
   - geen 5xx in de proxylog anders dan Franks eigen `500 Access Denied` voor geweigerde rollen.
3. Bij slagen: melden in het operatorkanaal met de link naar de fallback.

### 2. Terugvallen (binnen 1 minuut)

Criteria: shell laadt niet, aanmelding faalt, een onmisbare operatoractie ontbreekt of werkt anders dan upstream, of een beveiligingsmelding.

1. Zet `FRANK_CONSOLE=upstream` en herstart de proxy. `/iaf/gui/` levert dan weer de upstream-console; open tabbladen krijgen bij de volgende paginalading de upstream-console. Hashlinks blijven geldig.
2. Of laat de nieuwe console staan en verwijs operators voor één actie naar `/iaf/gui-upstream/` (zelfde sessie, geen nieuwe aanmelding).
3. Leg vast wat faalde en welke URL; die URL is direct herhaalbaar in beide consoles.

Er is geen data om terug te zetten: de nieuwe console bewaart niets aan serverzijde en in de browser alleen een terugkeerroute (`sessionStorage`) en weergavevoorkeuren.

### 3. Nazorg (T+1 tot T+14)

- Houd `/iaf/gui-upstream/` minstens één releasecyclus beschikbaar.
- Bij een Frank-upgrade: eerst `parity.spec.ts` tegen de nieuwe versie; upstream-routes of rechtenamen kunnen wijzigen.
- Verwijder de upstream-route pas na akkoord van de beheerders.

## Proefuitrol (lokaal uitgevoerd)

Instantie: `docker compose -p frank-console-issue4 -f compose.issue4.yml` (Frank 10.3.0, `127.0.0.1:18084`). Proxy: `tools/serve.mjs` op poort 4313. Gebruiker: `parity-observer`.

| Stap | Opdracht | `/iaf/gui/` | `/iaf/gui-upstream/` | `/iaf/api/server/info` |
| --- | --- | --- | --- | --- |
| 1. Naast elkaar (nieuw) | `FRANK_PREVIEW_PORT=4313 node tools/serve.mjs` | 200, `<title>Frank!Console` (nieuw) | 200, `<title>Frank!Console \| Loading...` (upstream) | 200 |
| 2. Terugval | `FRANK_CONSOLE=upstream FRANK_PREVIEW_PORT=4313 node tools/serve.mjs` | 200, upstream | 200, upstream | 200 |
| 3. Opnieuw omschakelen | `FRANK_PREVIEW_PORT=4313 node tools/serve.mjs` | 200, nieuw | 200, upstream | 200 |
| Foute waarde | `FRANK_CONSOLE=oud …` | server start niet: `FRANK_CONSOLE moet new of upstream zijn` | | |

Elke wissel duurde minder dan twee seconden (proces stoppen en starten); Frank bleef draaien. In de browser:

- `parity.spec.ts` laadt de upstream-console op `/iaf/gui-upstream/` en opent daar 37 matrixroutes per rol, en daarna dezelfde hashes in de nieuwe console op `/iaf/gui/`, in één browsersessie. Dat bewijst dat beide consoles naast elkaar werken met één aanmelding en dat links uitwisselbaar zijn.
- Handmatig gecontroleerd in de terugvalstand: upstream-routes `#/status`, `#/logging` en `#/scheduler` openen met de juiste kop; `#/jdbc/execute-query` als Admin wordt door de upstream-guard geweigerd, zoals verwacht.

## Bouw- en licentievereisten

### Bouwen

| Onderdeel | Eis |
| --- | --- |
| Node | 24.21.0 (`.nvmrc`; `engines` staat ^22.22.3, ^24.15.0 of ^26). |
| Pakketbeheer | `npm ci` met `package-lock.json`; geen runtime-afhankelijkheden buiten Angular 22, RxJS en tslib. |
| Controle | `npm run check` (ESLint, strikte productiebuild, Vitest, Playwright met Chrome) en `npm run test:live` tegen dezelfde Frank-versie als het doel. |
| Artefact | `dist/frank-console/browser/` (statisch, relatieve `base href`) plus `dist/frank-console/3rdpartylicenses.txt`. |
| Runtime | Elke statische webserver of proxy die `/iaf/gui/` levert en `/iaf/*` ongewijzigd naar Frank doorgeeft, inclusief WebSocket-upgrade op `/iaf/api/ws`. Same-origin is nodig: de iframes (Larva, Ladybug, Frank!Doc) vereisen `X-Frame-Options: SAMEORIGIN`. |
| Externe bronnen | Lettertypen via Google Fonts (`fonts.googleapis.com`, `fonts.gstatic.com`). Voor een afgeschermde omgeving zonder internet: zelf hosten (OFL 1.1 staat dat toe) of terugvallen op de systeemlettertypen in de tokens. Verder geen uitgaand verkeer (geen updatecheck, zie A14). |

### Licenties

| Bron | Licentie | Wat we ermee doen | Vereiste |
| --- | --- | --- | --- |
| Frank!Framework 10.3.0 (upstream-console en backend) | Apache-2.0 ([LICENSE](https://github.com/frankframework/frankframework/blob/v10.3.0/LICENSE), [NOTICE](https://github.com/frankframework/frankframework/blob/v10.3.0/NOTICE)) | Geen code gekopieerd. Wel overgenomen: hashroutes, API-contracten, discovery-rechtenamen, menuteksten (als "Was: …") en de URL's van de hulplinks. De upstream-console zelf wordt ongewijzigd door de Frank-container geleverd. | Vermelding van herkomst en licentie in `NOTICE` (aanwezig). Wordt later toch upstream-code overgenomen (bijvoorbeeld de flowweergave voor A11), dan: de Apache-licentiekop behouden in dat bestand, wijzigingen markeren (§4b) en de relevante regels uit de upstream-NOTICE overnemen in onze `NOTICE` (§4d). |
| Angular, `@angular/*` | MIT | Gebundeld | `3rdpartylicenses.txt` meeleveren. |
| RxJS | Apache-2.0 | Gebundeld | Idem; de licentietekst staat in `3rdpartylicenses.txt`. |
| tslib | 0BSD | Gebundeld | Idem. |
| Inter, Inter Tight, JetBrains Mono | SIL OFL 1.1 | Via Google Fonts geladen | Bij zelf hosten de OFL-tekst meeleveren. |
| WeAreFrank-ontwerpsysteem (Penpot ZWART) | Intern WeAreFrank | Tokens en componenten in `src/app/wearefrank/` | Intern gebruik; niet extern publiceren zonder akkoord. |
| Ontwikkelafhankelijkheden (Playwright, Vitest, ESLint, TypeScript, Prettier) | Apache-2.0 / MIT | Alleen bij bouwen en testen | Geen distributievereiste. |

**Open punt licentie:** deze repository heeft zelf nog geen `LICENSE`. De eigenaar moet kiezen (bijvoorbeeld Apache-2.0, in lijn met het Frank!Framework, wat bijdragen upstream eenvoudig maakt) voordat de console buiten WeAreFrank wordt verspreid.
