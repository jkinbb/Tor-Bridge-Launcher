# Tor Bridge Launcher v0.9.3

## English

This maintenance release incorporates verified findings from an independent code audit.

### Fixed bridge transport configuration

Snowflake and Conjure bridge detection now uses correct word-boundary matching. The generated `torrc` now includes the required `ClientTransportPlugin snowflake` or `ClientTransportPlugin conjure` directive when the matching bridge is configured. Previously, the affected pattern could fail to detect these bridge types and omit the plugin directive.

### Safer custom translations

The observed-exit history table no longer inserts translation values or sample data through `innerHTML`. It now creates DOM cells and assigns all user-controlled text through `textContent`. This keeps community translation files useful while preventing their strings from being interpreted as HTML.

### Reproducible linting

A version-controlled ESLint flat configuration is now included in the repository, so `pnpm lint` works consistently for contributors and CI after a fresh clone.

The fallback current-exit lookup still uses the first available built circuit only when the trace service does not provide an IP address. This is a low-impact metadata limitation, not a route-selection or anonymity issue; the normal trace result remains the preferred source.

## Русский

Это техническое обновление включает подтверждённые результаты независимого аудита кода.

### Исправлена настройка транспортов мостов

Определение мостов Snowflake и Conjure теперь использует корректную проверку границ слова. Сгенерированный `torrc` теперь добавляет обязательную директиву `ClientTransportPlugin snowflake` или `ClientTransportPlugin conjure`, когда настроен соответствующий мост. Раньше шаблон мог не распознать эти типы мостов и пропустить нужную директиву.

### Безопаснее пользовательские переводы

Таблица наблюдаемых выходов больше не вставляет строки перевода или данные тестов через `innerHTML`. Она создаёт DOM-ячейки и присваивает весь пользовательский текст через `textContent`. Поэтому файлы переводов от сообщества остаются удобными, но их строки не интерпретируются как HTML.

### Воспроизводимая проверка линтера

В репозиторий добавлена версионируемая flat-конфигурация ESLint. Теперь `pnpm lint` стабильно работает у участников и в CI после чистого клонирования.

Резервное определение текущего выхода всё ещё использует первую доступную построенную цепочку только когда trace-сервис не вернул IP-адрес. Это малозначимое ограничение метаданных, а не проблема выбора маршрута или анонимности; обычный результат trace остаётся предпочтительным источником.
