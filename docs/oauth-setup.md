# Подключение музыкальных сервисов

Пользователь Nothing не вводит `client_id` и `secret_key`. Нажимает «Войти в аккаунт» → открывается официальная страница сервиса → Nothing получает токен и сохраняет его локально.

Для этого приложение один раз регистрируется у каждого провайдера. Данные регистрации лежат **только в `config.json`** (блок `oauth`) и не показываются в интерфейсе.

Deezer, Apple Music, Bandcamp, SoundCloud и поиск Яндекс Музыки работают **без регистрации и входа** — для них не нужны ключи и этот документ не требуется. Bandcamp и SoundCloud отдают полные треки, остальные — 30-секундные фрагменты.

Если Яндекс отвечает `HTTP 403` с капчой, Nothing сначала обходит TLS-блокировку через системный `curl`; если сеть блокирует сервис целиком, включите прокси для Яндекса в «Настройки → Прокси» (адрес можно задать отдельно или использовать общий с Bandcamp). Вход в аккаунт нужен только для полных треков.

## Вход в Nothing через GitHub

Это не вход в музыкальный сервис, а альтернатива локальному паролю и Google OAuth. Создайте OAuth App в [GitHub Developer Settings](https://github.com/settings/developers) и добавьте callback URI:

```
http://127.0.0.1:45871/api/auth/github/callback
```

Scopes: `read:user`, `user:email`. Client ID и Client Secret положите в блок `github` файла `config.json`:

```json
"github": {
  "clientId": "",
  "clientSecret": "",
  "redirectUri": "http://127.0.0.1:45871/api/auth/github/callback"
}
```

Переменные окружения: `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_REDIRECT_URI`. Не путайте их с `GITHUB_OWNER` и `GITHUB_REPO` — те нужны только для обновлений из GitHub Releases. Если порт Nothing отличается от `45871`, измените его и в callback URI, и в `redirectUri`.

## YouTube Music

Использует уже существующий блок `google` из `config.json`, отдельная регистрация не нужна. В Google Cloud Console должен быть разрешён redirect URI:

```
http://127.0.0.1:45871/api/auth/google/callback
```

Nothing запросит доступ с scopes `youtube.readonly`, `openid`, `email`, `profile`.

## Spotify

Client ID и Client Secret уже заполнены в `config.json`. Если вы регистрируете приложение заново:

1. Откройте [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) → **Create app**.
2. В настройках приложения добавьте Redirect URI:
   ```
   http://127.0.0.1:45871/api/integrations/spotify/callback
   ```
3. Скопируйте Client ID и Client secret в `config.json`:
   ```json
   "oauth": {
     "spotify": {
       "clientId": "…",
       "clientSecret": "…"
     }
   }
   ```

## Яндекс Музыка

Client ID и Client Secret уже заполнены в `config.json`. Если вы регистрируете приложение заново:

1. Создайте приложение в [Yandex OAuth](https://oauth.yandex.ru/client/new), разрешите доступ к Music API.
2. Redirect URI:
   ```
   http://127.0.0.1:45871/api/integrations/yandex/callback
   ```
3. Заполните `oauth.yandex.clientId` и `oauth.yandex.clientSecret`.

Поиск и 30-секундные превью работают и без этих ключей. Если API возвращает `HTTP 403`, включите прокси в «Настройки → Прокси»; при желании задайте `network.yandexProxyUrl` в `config.json`. Если поле пустое, Nothing использует `network.bandcampProxyUrl`.

## VK Музыка

VK требует, чтобы Redirect URI начинался с `https://`. Nothing поднимает локальный HTTPS-прокси на порту `45872` и пробрасывает callback на основной сервер (`45871`).

1. Создайте приложение типа «Веб-сайт» в [VK Developers](https://vk.com/dev).
2. В поле Redirect URI укажите **точно**:
   ```
   https://localhost:45872/api/integrations/vk/callback
   ```
3. Скопируйте Client ID и Client Secret в `config.json`:
   ```json
   "oauth": {
     "vk": {
       "clientId": "…",
       "clientSecret": "…",
       "redirectUri": "https://localhost:45872/api/integrations/vk/callback"
     }
   }
   ```
4. Сертификат `certs\localhost.pfx` самоподписанный. Если браузер показывает предупреждение, установите сертификат в «Доверенные корневые центры сертификации» текущего пользователя или подтвердите переход вручную.

VK ID может использовать другие адреса авторизации; если ваше приложение создано через VK ID, сообщите — поменяем endpoints в `server/integrations.js`.

## Переменные окружения

Вместо правки `config.json` можно задать:

```
SPOTIFY_CLIENT_ID
SPOTIFY_CLIENT_SECRET
YANDEX_CLIENT_ID
YANDEX_CLIENT_SECRET
DEEZER_CLIENT_ID
DEEZER_CLIENT_SECRET
VK_CLIENT_ID
VK_CLIENT_SECRET
GOOGLE_CLIENT_ID
GOOGLE_CLIENT_SECRET
NOTHING_HOST
NOTHING_UPDATE_URL
GITHUB_OWNER
GITHUB_REPO
NOTHING_AUTO_UPDATE
```

Для перенаправления на другой адрес — `DEEZER_REDIRECT_URI`, `SPOTIFY_REDIRECT_URI`, `YANDEX_REDIRECT_URI`, `VK_REDIRECT_URI`. Redirect URI Deezer: `http://127.0.0.1:45871/api/integrations/deezer/callback`. Для VK можно также выключить локальный HTTPS-прокси через `VK` → `config.httpsProxy = false`, если callback уже терминируется на внешнем HTTPS-домене. Старые имена переменных `NOTHING_HOST`, `NOTHING_UPDATE_URL` и `NOTHING_AUTO_UPDATE` поддерживаются как алиасы.

### Deezer (опционально)

Поиск и 30-секундные превью Deezer работают **без входа и без ключей**. Кнопка «Войти в аккаунт» в интеграциях открывает официальную страницу Deezer — там можно зарегистрироваться или войти. Если позже заполнить `oauth.deezer` в `config.json`, та же кнопка запустит полноценный OAuth с redirect URI выше. Поиск от состояния входа не зависит.

## Общий сервер, сообщения и автообновление

Сообщения и «Площадка» хранятся в `data/social.json` конкретного экземпляра Nothing. По умолчанию сервер доступен только с этого компьютера (`127.0.0.1`). Для доступа с других машин локальной сети задайте `NOTHING_HOST=0.0.0.0` (или `"host": "0.0.0.0"` в `config.json`) — тогда пользователи открывают `http://<IP-хоста>:45871` и видят одну и ту же ленту и список собеседников. Используйте только доверенную сеть: авторизация идёт по обычному HTTP.

Установленная версия обновляется из GitHub Releases (`nothingii/Nothing`). Настройки находятся в «Настройки → Обновления»; в `config.json` используется блок `updates`, а переменные `NOTHING_UPDATE_URL`, `GITHUB_OWNER`, `GITHUB_REPO` и `NOTHING_AUTO_UPDATE=false` позволяют переопределить источник или выключить автопроверку. Portable-сборка обновляется только вручную со страницы https://github.com/nothingii/Nothing/releases/.

## Проверка

После заполнения конфигурации перезапустите Nothing и откройте «Настройки → Интеграции». Кнопка «Войти в аккаунт» у Spotify, Яндекс Музыки, VK и YouTube Music выполнит полный OAuth-вход. Статус «Аккаунт подключён» и имя аккаунта появятся в строке сервиса.
