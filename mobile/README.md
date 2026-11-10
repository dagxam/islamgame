# Мобильная версия Ислам Квиз (предварительная сборка)

Текущая конфигурация Capacitor 8 открывает опубликованную игру по адресу https://game.dagstudio.ru. Это **пробная онлайн-оболочка** для проверки работы на Android и iPhone, а не готовый к App Store продукт. Домен и HTTPS обязательны; без подключения к интернету игровой процесс не работает.

**Важно:** параметр Capacitor `server.url` предназначен прежде всего для live reload и **не рекомендуется в production**. Для релиза в магазинах нужно перенести интерфейс в локальные ресурсы приложения, адаптировать авторизованные запросы к PHP API и протестировать работу с cookies/CSRF, а также добавить нативные функции. Не публикуйте эту оболочку как готовое приложение без доработки и тестирования.

## Android — APK для тестирования

Откройте GitHub → Actions → **Build Android APK (test)** → **Run workflow**.
После успешного выполнения скачайте `islamquiz-android-debug-apk` из Artifacts. Это тестовая подписанная debug-сборка `app-debug.apk`, её можно установить вручную на Android с разрешением установки приложений из файлов. Для стабильных обновлений и распространения потребуется **постоянный release keystore**, release-сборка и собственная иконка.

## iOS — IPA с подписью Apple

Для получения устанавливаемого IPA нужны Apple Developer Team и профиль подписи. Добавьте в GitHub Actions Secrets:
- `IOS_TEAM_ID`: идентификатор команды разработчика.
- `IOS_CERTIFICATE_P12_BASE64`: base64 экспортированного сертификата **Apple Distribution** (.p12).
- `IOS_CERTIFICATE_PASSWORD`: пароль .p12.
- `IOS_PROVISIONING_PROFILE_BASE64`: base64 provisioning profile для Bundle ID `ru.dagstudio.islamquiz`.

Откройте GitHub → Actions → **Build signed iOS IPA** → Run workflow. Режим `release-testing` предназначен для зарегистрированных тестовых iPhone (правильный ad hoc profile). Режим `app-store-connect` — для загрузки в TestFlight / App Store (App Store Connect profile). Профиль и сертификат должны соответствовать выбранному режиму. Сборка выполняется на macOS с Xcode. Без этих секретов pipeline остановится без создания IPA.

## Локальная подготовка

Нужны Node.js 22+, npm и Android Studio / Xcode для выбранной платформы.

```bash
cd mobile
npm install
npx cap add android
npx cap sync android
# На Mac с Xcode:
npx cap add ios
npx cap sync ios
```

`android/`, `ios/` и `node_modules/` генерируются локально и не публикуются на игровом сайте.

**Ограничения:** работа веб-игры внутри WebView, авторизация, звук, safe-area, поворот экрана, пауза при сворачивании и установка сборки на реальном устройстве требуют тестирования. iOS может отклонить оболочку сайта при публикации по критерию минимальной функциональности.

## Меры безопасности версии 1.1

API работает только по HTTPS. Результаты рассчитываются PHP-сервером, клиент не может установить счёт. После трёх попыток внедрить поля счёта в запрос за 15 минут учётная запись временно блокируется на 24 часа. Статистически подозрительные серии сохраняются в карантине до ручной проверки, без автоматического наказания.

В тестовом APK настроена онлайн-загрузка `https://game.dagstudio.ru`. APK запускается при наличии интернета; эта сборка предназначена для внутреннего тестирования на реальных Android, не для Google Play. `server.url` в Capacitor не рекомендуется для production; требуется отдельная полноценная локальная сборка фронтенда с безопасной авторизацией к API.

Для iOS workflow проверяет необходимые Apple signing secrets до выделения macOS runner. Без Apple Team, Distribution .p12 и provisioning profile устанавливаемый IPA создать нельзя.

Приложения используют фирменную квадратную иллюстрацию `assets/images/main-logo.png` как значок. В Android он подставляется в launcher manifest; в iOS — в Assets.xcassets после генерации Xcode-проекта.
