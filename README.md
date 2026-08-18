# Tor Bridge Launcher

**Tor Bridge Launcher** is a portable Windows application that starts an external [Tor Expert Bundle](https://www.torproject.org/download/tor/) and exposes a local SOCKS5 proxy for browser extensions such as ZeroOmega.

> This is not a VPN service and it does not contain Tor itself. Tor builds multi-relay circuits; the launcher shows the observed exit country and approximate measurements for the current circuit.

## Key properties

| Property | Behavior |
|---|---|
| Portable data | Settings, runtime files, Electron profile, and custom languages stay in `data/` next to the launcher. No application settings are written to AppData. |
| External Tor | `tor.exe`, GeoIP files, bridges, and pluggable transports come from a separately downloaded Tor Expert Bundle. |
| Local proxy | SOCKS5 listens only on `127.0.0.1:19050`; ControlPort listens only on `127.0.0.1:19051`. |
| Static mode | Browser and launcher tests share a long-lived exit circuit where possible. A country can be requested explicitly. |
| Automatic mode | The launcher requests a new circuit after a check error or two consecutive tests below 500 Kbit/s. High latency alone does not trigger a change. |
| Diagnostics | A local report masks bridge lines, certificates, and fingerprints. |
| Languages | The first launch uses English. The **Language** selector changes the interface immediately without restarting Tor. |

## Installation

1. Download and extract the portable launcher ZIP. Do not run it from inside the ZIP file.
2. Use **Download Tor Expert Bundle** in the launcher, or download the current Windows x64 Expert Bundle from the [official Tor Project page](https://www.torproject.org/download/tor/).
3. Extract the Expert Bundle next to the launcher, or put it anywhere and use **Choose folder** to select the extracted Bundle root or its `tor` directory.
4. Click **Connect Tor**.
5. Configure a ZeroOmega profile with the values below.

| ZeroOmega field | Value |
|---|---|
| Protocol | `SOCKS5` |
| Server | `127.0.0.1` |
| Port | `19050` |
| Username and password | Leave empty |
| Remote DNS / DNS through proxy | Enable when the extension offers it |

Never bind this proxy to `0.0.0.0` and do not open its port in a router.

## Folder layout

```text
Tor-Bridge-Launcher-Portable/
├── Tor Bridge Launcher.exe
├── data/                            # created by the launcher; portable settings and runtime state
│   ├── settings.json
│   └── locales/                     # optional user-supplied translation JSON files
└── tor-expert-bundle-windows-x86_64-*/
    ├── data/
    │   ├── geoip
    │   └── geoip6
    └── tor/
        ├── tor.exe
        └── pluggable_transports/
```

The Expert Bundle is intentionally not bundled into the launcher. It can therefore be updated independently.

## Modes and exit countries

**Static — shared exit** configures Tor to share the same SOCKS identity for the browser and launcher measurements. The launcher retains this circuit for new streams as long as it remains usable. When a country is selected, it is requested as an exit-country preference and takes effect only after reconnecting Tor.

**Automatic** leaves exit country unrestricted. The launcher checks the current route periodically and asks Tor for a new circuit when a test errors or two consecutive completed speed tests are below 500 Kbit/s. Tor can always replace a circuit itself if a relay or bridge path fails. Existing long-lived browser connections may keep their former circuit until the page reconnects.

Changing modes while Tor is running shows a confirmation dialog. Select **Restart Tor and apply** to make the selected mode actually take effect, or **Cancel** to keep the active configuration.

## Bridges

Paste one bridge per line. The `Bridge` prefix is optional; the launcher adds it only to its generated Tor configuration. Use bridges from the [Tor Project](https://bridges.torproject.org/) or another source you trust. Bridge credentials are masked in copied and saved diagnostic reports.

## Language and community translations

The Language selector is always named **Language**. English is used on a fresh portable installation. Russian is included as an additional built-in translation.

A person can create another translation without editing source code or rebuilding the application: copy `src/locales/template.example.json` from the source release to `data/locales/<code>.json`, set `$meta.code` and `$meta.name`, translate the values, restart the launcher, and select it under **Language**. Missing values fall back safely to English.

See [`docs/TRANSLATING.md`](docs/TRANSLATING.md) and [`docs/LOCALIZATION_CONTRACT.md`](docs/LOCALIZATION_CONTRACT.md) for the JSON contract, placeholder rules, and contribution workflow.

## Diagnostics

Use **Diagnostics → Copy report** or **Save .txt** to collect local troubleshooting information. The report states whether Tor is running, the selected mode, the external Bundle name, the local ports, and the latest masked log lines. Do not publish a diagnostic report until you have reviewed its contents.

## Development

```bash
pnpm install
pnpm lint
pnpm test
pnpm dist:win
```

`pnpm test` validates the English and Russian locale structure and tests custom locale loading, Tor configuration, bridge parsing, exit statistics, circuit handling, and diagnostic masking. Windows output is generated under `dist/win-unpacked/` by `pnpm dist:win`.

## License and notices

See [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md). Tor Expert Bundle, Tor, bridges, and external websites are not included in this repository or portable launcher archive.
