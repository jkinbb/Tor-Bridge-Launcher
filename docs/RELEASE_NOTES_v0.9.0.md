# Tor Bridge Launcher v0.9.0

## English

Tor Bridge Launcher is a portable Windows application that uses an external Tor Expert Bundle to provide a local SOCKS5 proxy for browser extensions such as ZeroOmega. Tor itself is not included in the launcher: download the current Expert Bundle from the official Tor Project, extract it separately, and select its folder in the application.

Version 0.9.0 is the first public release. It includes static and automatic circuit modes, explicit exit-country selection in static mode, bridge input with automatic `Bridge` prefix handling, obfs4/Snowflake/Conjure support when supplied by the Expert Bundle, local diagnostics with masked bridge secrets, exit-relay availability statistics through Tor, connection and circuit progress indicators, a confirmed restart when changing modes, and a shortcut to the official Expert Bundle download page.

The interface starts in English. The fixed **Language** selector offers Russian as an included translation and supports community translations without rebuilding the executable. Copy `locales/translation-template.json` from the portable archive to `data/locales/<code>.json`, translate its values, restart the launcher, and select the language. Missing values safely fall back to English.

### Download and setup

1. Download and extract `Tor-Bridge-Launcher-0.9.0-Portable.zip`.
2. Download the Windows x64 Tor Expert Bundle from the official Tor Project page opened by the application, then extract it separately.
3. Select the Bundle folder and connect Tor.
4. In ZeroOmega, configure SOCKS5 at `127.0.0.1:19050` with no username or password and enable remote DNS when available.

> The local proxy listens on localhost only. Do not expose its port to a network or router. This project is not a VPN service and does not guarantee a fixed IP, anonymity, performance, or availability.

### Release files

| File | SHA-256 |
|---|---|
| `Tor-Bridge-Launcher-0.9.0-Portable.zip` | `722333b63a68979e7e6367fde6e5ae76c7678450e62eb2e7c46a3668d5a5b3a2` |
| `tor-bridge-launcher-source-0.9.0.zip` | `1a9123a9a350a859c181f9a613ef60fee4f6aadcba582d7d529ab83e458ca31f` |

## Русский

Tor Bridge Launcher — переносимое Windows-приложение, которое использует внешний Tor Expert Bundle и поднимает локальный SOCKS5-прокси для браузерных расширений, например ZeroOmega. Tor не включён в лаунчер: актуальный Expert Bundle нужно скачать с официального сайта Tor Project, распаковать отдельно и выбрать его папку в приложении.

Версия 0.9.0 — первый публичный релиз. В ней есть статичный и автоматический режимы цепочки, явный выбор страны выхода в статичном режиме, ввод мостов с автоматическим добавлением префикса `Bridge`, поддержка obfs4/Snowflake/Conjure при наличии их во внешнем Expert Bundle, локальная диагностика с маскированием секретов мостов, статистика доступных выходных реле через Tor, индикаторы подключения и смены цепочки, подтверждённый перезапуск при смене режима и кнопка официальной загрузки Expert Bundle.

По умолчанию интерфейс запускается на английском. Постоянный селектор **Language** содержит русский перевод и поддерживает переводы от сообщества без пересборки EXE. Скопируйте `locales/translation-template.json` из portable-архива в `data/locales/<code>.json`, переведите значения, перезапустите лаунчер и выберите язык. Недостающие строки безопасно остаются на английском.

### Загрузка и настройка

1. Скачайте и распакуйте `Tor-Bridge-Launcher-0.9.0-Portable.zip`.
2. Скачайте Windows x64 Tor Expert Bundle с официальной страницы Tor Project, которую открывает приложение, и распакуйте его отдельно.
3. Выберите папку Bundle и подключите Tor.
4. В ZeroOmega настройте SOCKS5: `127.0.0.1:19050`, без логина и пароля; при наличии включите удалённый DNS.

> Локальный прокси слушает только localhost. Не открывайте его порт в сети или роутере. Это не VPN-сервис; проект не гарантирует постоянный IP, анонимность, скорость или доступность.

### Файлы релиза

| Файл | SHA-256 |
|---|---|
| `Tor-Bridge-Launcher-0.9.0-Portable.zip` | `722333b63a68979e7e6367fde6e5ae76c7678450e62eb2e7c46a3668d5a5b3a2` |
| `tor-bridge-launcher-source-0.9.0.zip` | `1a9123a9a350a859c181f9a613ef60fee4f6aadcba582d7d529ab83e458ca31f` |
