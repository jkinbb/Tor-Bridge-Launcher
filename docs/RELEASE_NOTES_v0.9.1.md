# Tor Bridge Launcher v0.9.1

## English

This maintenance release fixes a critical behavior in **Static — shared exit** mode.

Previously, the launcher started an automatic connection check every minute after the initial connection. These repeated checks created unnecessary background Tor streams and made a static session look like it was continuously reconnecting. In v0.9.1, static mode performs only the initial connection check and checks explicitly requested with **Check now**. It creates no scheduled measurement traffic, makes no automatic circuit-change requests, and does not perform automatic exit-statistics refreshes while it remains connected.

Automatic mode is unchanged: it still performs its periodic checks and can request a new circuit when its configured conditions are met.

The release also protects the launcher’s own test requests with `socks5h`, so host name resolution for these requests is delegated to Tor rather than resolved locally.

## Русский

Это техническое обновление исправляет критичное поведение режима **Static — shared exit**.

Раньше после первого подключения лаунчер автоматически запускал проверку соединения каждую минуту. Эти повторные проверки создавали лишние фоновые потоки Tor и создавали впечатление, что статичная сессия постоянно переподключается. В v0.9.1 статичный режим выполняет только первый тест подключения и тесты, которые пользователь явно запускает кнопкой **Check now**. Пока Tor подключён, режим не создаёт фоновые запросы измерения, не запрашивает автоматическую смену цепочки и не обновляет статистику выходов автоматически.

Автоматический режим не изменён: он продолжает периодически проверять маршрут и может запросить новую цепочку по своим настроенным условиям.

Также собственные тестовые запросы лаунчера теперь используют `socks5h`: разрешение имён для них передаётся Tor, а не выполняется локально.
