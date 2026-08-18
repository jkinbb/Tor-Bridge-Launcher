# Translating Tor Bridge Launcher

Tor Bridge Launcher starts in **English** when no language has been chosen. The Language selector is deliberately always labelled **Language**, regardless of the active translation.

## Use a custom translation without rebuilding

1. Start the portable launcher once. It creates `data/` next to `Tor Bridge Launcher.exe`.
2. Create `data/locales/` if it does not already exist.
3. Copy `src/locales/template.example.json` from the source release into that folder and rename it, for example, to `de.json`.
4. In `$meta`, set a short code and the language name shown in the selector:

   ```json
   "$meta": { "code": "de", "name": "Deutsch" }
   ```

5. Translate the values only. Do not rename keys and do not remove placeholders such as `{ip}`, `{country}`, `{count}`, `{time}`, `{path}`, or `{mode}`.
6. Restart the launcher, choose the new entry under **Language**, and report any missing text as an issue.

A custom translation is JSON data only. It cannot contain scripts, HTML, or executable content. The launcher ignores invalid or oversized files, and any missing text safely falls back to English.

## Contribute a translation

For a GitHub contribution, copy `src/locales/template.example.json` to `src/locales/<code>.json`, translate it, and run:

```bash
pnpm lint
pnpm test
```

The tests check that the required built-in locales retain all keys. Keep the JSON UTF-8 encoded and preserve the `$meta` block.
