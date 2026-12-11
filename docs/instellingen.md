# Consoleinstellingen

Console Settings (`/settings`) bewaart voorkeuren per viewer: weergave Simple of Advanced, dichtheid, startpagina, verversinterval en het standaarddoel in een cluster. Ze veranderen niets aan het Frank!Framework.

## Onderdelen

| Bestand | Rol |
|---|---|
| `src/app/settings/registry.ts` | Het register. Elke instelling is één regel in `SETTINGS`, met de secties in `SETTING_SECTIONS`. |
| `src/app/settings/settings.service.ts` | `SettingsService` met een getypeerd signal per sleutel, plus `set`, `reset`, `resetAll`, `export` en `import`. |
| `src/app/settings/store.ts` | De `SettingsStore`-interface. `LocalStorageSettingsStore` bewaart onder `frank-console:settings` en vangt elke fout af. Verder staan hier `SCHEMA_VERSION` en `MIGRATIONS`. |
| `src/app/settings/view-mode.ts` | `ViewMode` volgt uit de instellingen. Het geeft `simple()`, `advanced()`, `compact()` en `columns()`, en zet `data-view` en `data-density` op `<html>`. |
| `src/app/settings/settings-page.ts` | De pagina. Die wordt volledig uit het register opgebouwd. |

## Een instelling toevoegen

Je voegt alleen een regel toe in `SETTINGS`, in `registry.ts`. Pagina, opslag, validatie, export en import pakken de instelling dan vanzelf op.

```ts
toggle({
  key: 'appearance.relativeTimes',      // <sectie>.<naam>, nooit hernoemen zonder migratie
  label: 'Relative times',
  description: 'Show “5 min ago” instead of the full timestamp.',
  section: 'appearance',
  default: false,
}),
```

Daarna lees je de waarde waar je die nodig hebt:

```ts
private readonly settings = inject(SettingsService);
readonly relative = this.settings.value('appearance.relativeTimes'); // Signal<boolean>
```

Voor elk type is er een hulpfunctie: `choice` (met `options`), `toggle` (boolean), `number` (met `min`, `max`, `step` en `unit`) en `text` (met `maxLength`). Elke instelling kan ook deze velden krijgen:

- `advancedOnly: true` laat de instelling alleen in de weergave Advanced op de pagina zien. De waarde geldt wel altijd.
- `requiredPermission: 'clusterMembers'` verbergt de instelling voor rollen zonder dat recht.
- `validate(value)` doet een extra controle. Het geeft een Engelse foutmelding terug, of `null` als de waarde goed is.

Hoort de instelling niet in een bestaande sectie, voeg dan eerst een sectie toe aan `SETTING_SECTIONS` en aan het type `SectionId`.

## Regels

- **Standaard is veilig.** Een ongeldige of onbekende opgeslagen waarde valt stil terug op `default`. Zonder localStorage (privévenster, geblokkeerd) werkt de console met de standaarden.
- **Sleutels zijn stabiel.** Hernoem je een sleutel of verander je de betekenis van een waarde? Hoog dan `SCHEMA_VERSION` op en voeg `MIGRATIONS[oud]` toe, met een test in `settings.spec.ts`. Exportbestanden uit oudere versies gaan door dezelfde migratie.
- **Alleen voorkeuren.** Bewaar nooit berichten, wachtwoorden, queries of andere data uit het framework. Een instelling verandert nooit rechten en verbergt nooit een functie helemaal: wat Simple uit het menu haalt, blijft via zoeken en directe URL bereikbaar.
- **Later naar de server.** Een serveropslag implementeert `SettingsStore` en vervangt `SETTINGS_STORE` in `app.config.ts`, zonder dat pagina of service veranderen.
- **Tests.** `settings.spec.ts` controleert dat elke standaard geldig is, dat elke sleutel bij zijn sectie hoort en dat ze uniek zijn. Een nieuwe regel valt daar automatisch onder. Voeg zelf een test toe voor bijzondere `validate`-logica.
