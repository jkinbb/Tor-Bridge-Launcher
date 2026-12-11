# Tor Bridge Launcher v0.9.4

## English

This maintenance release hardens the Tor connection lifecycle and fixes several robustness issues found in a follow-up code audit.

### Tor lifecycle

Startup and shutdown now follow an explicit lifecycle state. A failed start (for example, a bootstrap timeout) stops the half-started Tor process instead of leaving it running without timers, and a repeated **Connect Tor** click can no longer return a stale status. **Stop** and quitting the launcher wait for Tor to actually exit, so `tor.exe` is not left orphaned while holding the local ports. A single-instance lock prevents a second launcher process from fighting over the fixed SOCKS5 and ControlPort numbers. Partial Tor log lines split across pipe chunks are buffered and flushed on exit, and concurrent probes or circuit changes are joined instead of racing each other.

### Settings and language switching

Settings are now written atomically (temporary file plus rename), so a crash during a write cannot truncate `settings.json`, and malformed settings values are sanitized when loaded. Switching the interface language no longer erases the diagnostic log or the selected-bundle hint.

### Probe metrics

Connection-check latency now measures time-to-first-byte through Tor, while the reported speed is measured over the response-body transfer only. Slow circuit setup no longer masquerades as a slow download in automatic mode.

## Русский

Это техническое обновление повышает надёжность жизненного цикла подключения Tor и исправляет несколько проблем, найденных при повторном аудите кода.

### Жизненный цикл Tor

Запуск и остановка теперь следуют явному состоянию жизненного цикла. Неудачный старт (например, таймаут bootstrap) останавливает полузапущенный процесс Tor, а не оставляет его работать без таймеров, и повторное нажатие **Connect Tor** больше не возвращает устаревший статус. **Stop** и закрытие лаунчера дожидаются фактического выхода Tor, чтобы `tor.exe` не оставался висеть с занятыми локальными портами. Блокировка единственного экземпляра не даёт второму процессу лаунчера бороться за фиксированные порты SOCKS5 и ControlPort. Неполные строки журнала Tor, разрезанные между кусками вывода, буферизуются и дописываются при завершении, а параллельные проверки и смены цепи присоединяются к уже идущему вызову вместо гонок друг с другом.

### Настройки и смена языка

Настройки теперь записываются атомарно (временный файл и переименование), поэтому сбой посреди записи не может испортить `settings.json`, а некорректные значения настроек при загрузке приводятся к безопасному виду. Смена языка интерфейса больше не стирает диагностический журнал и подсказку о выбранном бандле.

### Метрики проверки

Задержка проверки соединения теперь измеряет время до первого байта через Tor, а сообщаемая скорость измеряется только по передаче тела ответа. Медленное построение цепи больше не маскируется под медленную загрузку в автоматическом режиме.
