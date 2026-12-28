# Светлый эфир

Самодостаточное православное PWA без framework, сборки и backend.

## Запуск локально

Из корня репозитория:

```bash
python3 -m http.server 8080 --bind 127.0.0.1
```

Откройте `http://127.0.0.1:8080/`. Для установки PWA и service worker нужен HTTP(S)-контекст; `localhost` и `127.0.0.1` подходят для локальной проверки.

## Файлы

- `index.html` — интерфейс, стили и вся клиентская логика.
- `manifest.json` — манифест и иконки для установки.
- `sw.js` — кэш оболочки и offline fallback для навигации.
- `icon.svg`, `icon-192.png`, `icon-512.png` — иконки приложения.

## Данные и ограничения

- Радио использует публичные HTTP(S) потоки станций. Каталог сверен с [«Азбукой веры»](https://azbyka.ru/audio/radio.html); доступность эфира зависит от провайдера. Свои потоки сохраняются только в localStorage браузера.
- Текст Библии в сбор не включён из-за отсутствия подтверждённой лицензии. Читалка показывает навигацию, закладки и ссылку на главу, а при отсутствии текста — явное fallback-состояние. Для добавления текста нужен юридически доступный источник с attribution.
- VK-лента работает только при прямом запросе к VK API. `owner_id` и token вводятся пользователями и хранятся локально; токен не выводится в интерфейс, логи или код. Кэш публикаций также находится в localStorage. Кнопка «Очистить VK данные» удаляет их.
- Календарь носит информационный характер и не заменяет типикон прихода.

## Проверки

```bash
python3 - <<'PY'
from pathlib import Path
import re
text = Path('index.html').read_text()
Path('/tmp/svetlyi-ehir-inline.js').write_text('\n'.join(re.findall(r'<script>(.*?)</script>', text, re.S)))
PY
node --check /tmp/svetlyi-ehir-inline.js
node --check sw.js
node -e "JSON.parse(require('fs').readFileSync('manifest.json', 'utf8'))"
node tests/smoke.cjs
git diff --check
```

Телефонное тестирование не входит в эти автоматические проверки.
