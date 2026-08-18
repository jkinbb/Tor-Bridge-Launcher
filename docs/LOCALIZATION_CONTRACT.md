# Localization contract

Tor Bridge Launcher loads its built-in English and Russian translations from `src/locales/`. English is the canonical fallback language. A user may add an additional language without rebuilding the application by placing one JSON file in `data/locales/` beside the portable settings.

## File format

```json
{
  "$meta": {
    "code": "de",
    "name": "Deutsch"
  },
  "app.title": "Tor Bridge Launcher"
}
```

The `code` value must contain two to eight ASCII letters, digits, or hyphens. The `name` value is displayed in the Language selector. Translation keys are flat strings. Missing keys fall back to English. Values are text only; HTML is never interpreted.

## Security and compatibility

The launcher reads JSON only. It never loads JavaScript, executable code, or markup from a translation file. Custom locale files are size-limited and invalid files are ignored with a diagnostic message. Built-in English must contain every required key; built-in translations are checked against it during the test suite. A contributor can start from `src/locales/template.json` and submit a translation without modifying application logic.

## Runtime behavior

The top-bar selector is always labelled `Language`. The application uses English if a language is not yet configured. Selecting another language updates the interface immediately and stores its code in `data/settings.json`; Tor does not restart. Country names, dates, numbers, and plural forms use the selected locale where supported.

## Custom translation workflow

1. Copy `src/locales/template.example.json` to `data/locales/<code>.json`.
2. Translate text values but do not change keys or `$meta.code`.
3. Restart the launcher so it reads the new file into the Language list.
4. Select the new entry in `Language`.

A partial file is usable, but untranslated lines remain in English. The project test command validates the structure of the bundled English and Russian translations.
