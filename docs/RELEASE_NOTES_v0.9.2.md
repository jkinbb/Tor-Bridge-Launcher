# Tor Bridge Launcher v0.9.2

## English

This maintenance release fixes a user-interface issue where a non-fatal raw warning emitted by Tor could remain in the main connection card after Tor had connected successfully. Technical Tor warnings are now retained in the local Diagnostics log only. The upper connection card returns to and keeps the normal connection status after a successful connection.

The change does not hide failures from diagnostics: raw warning and error lines remain available in **Diagnostics → Copy report** and **Save .txt**. User-facing controls still show actionable launcher errors, connection progress, manual circuit changes, and automatic-mode events.

## Русский

Это техническое обновление исправляет проблему интерфейса, при которой нефатальное сырое предупреждение Tor могло остаться в главной карточке подключения даже после успешного подключения. Технические предупреждения Tor теперь сохраняются только в локальном журнале **Diagnostics**. После успешного подключения верхняя карточка возвращается к обычному статусу и сохраняет его.

Исправление не скрывает проблемы из диагностики: строки предупреждений и ошибок Tor по-прежнему доступны через **Diagnostics → Copy report** и **Save .txt**. Пользовательские элементы интерфейса продолжают показывать важные ошибки лаунчера, этапы подключения, ручную смену цепочки и события автоматического режима.
