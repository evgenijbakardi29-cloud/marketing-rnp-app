# Деплой Marketing RNP

## Что уже подготовлено

- Регистрация и вход работают через Supabase Auth: email + password.
- После регистрации Supabase отправляет письмо подтверждения.
- Данные приложения хранятся в `public.app_states.data` под `user_id`.
- RLS-политики не дают пользователю читать или писать чужие данные.
- `config.js` генерируется из переменных окружения на Vercel.

## Supabase

1. Создай проект Supabase.
2. Открой SQL Editor и выполни `supabase/schema.sql`.
3. Authentication -> Providers -> Email:
   - Email provider: enabled.
   - Confirm email: enabled.
   - Autoconfirm: disabled.
4. Authentication -> URL Configuration:
   - Site URL: `https://www.evbacardi.online`
   - Redirect URLs: `https://www.evbacardi.online/auth/callback`
   - Redirect URLs: `https://www.evbacardi.online/auth/reset`
5. Authentication -> SMTP:
   - для продакшена включаем только custom SMTP, встроенную почту Supabase не используем;
   - рекомендованный простой вариант: Resend;
   - в Resend добавь отдельный почтовый поддомен, например `auth.ТВОЙ-ДОМЕН.ru`;
   - в REG.RU добавь DNS-записи, которые выдаст Resend: SPF, DKIM, DMARC;
   - после верификации домена в Supabase укажи:
     - Sender email: `no-reply@auth.ТВОЙ-ДОМЕН.ru`
     - Sender name: `РНП маркетинга`
     - Host: `smtp.resend.com`
     - Port: `587`
     - Username: `resend`
     - Password: Resend API key
   - затем Authentication -> Rate Limits: подними лимит отправки auth-писем минимум до `100/hour`, чтобы 500 регистраций в неделю не упирались в часовой пик.

## REG.RU и домен

1. В Vercel добавь домен в Settings -> Domains.
2. В REG.RU открой домен -> DNS-серверы и управление зоной.
3. Если используешь корневой домен, добавь A-запись на значение, которое покажет Vercel.
   Часто это `76.76.21.21`, но лучше брать точное значение в Vercel.
4. Для `www` добавь CNAME на значение из Vercel.
5. Для почты добавь DNS-записи, которые выдаст Resend/Postmark/SendGrid: SPF, DKIM, DMARC.

## Vercel

Переменные окружения проекта:

```text
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
SITE_URL=https://www.evbacardi.online
```

Build command:

```text
npm run build
```

Output directory:

```text
.
```

## Проверка

1. Открой сайт.
2. Зарегистрируй новый email и пароль.
3. Подтверди почту по ссылке.
4. Войди по email + password.
5. Создай воронку.
6. Выйди и зайди снова: воронка должна остаться.
7. Проверь восстановление пароля: кнопка "Забыли пароль?", письмо, страница `/auth/reset`.
