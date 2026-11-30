# Hobby Tracker

A small web app for doing hobbies with friends: check in with a photo, voice note or note, keep streaks, and see each other's progress. Works on iPhone and Android as an installable web app (PWA).

- **Frontend:** plain JavaScript + [Vite](https://vitejs.dev), hosted on Vercel
- **Backend:** [Supabase](https://supabase.com): login, Postgres database, file storage
- **Privacy:** enforced by database rules in `supabase/schema.sql`. Private hobbies are visible only to their owner, together hobbies only to their members, and public hobbies only to the group.

## Run it locally

```bash
npm install
npm run dev          # http://localhost:5173
npm run build        # production build into dist/
npm run test:privacy # checks the database privacy rules in a local test database
```

## One-time setup

1. **Supabase:** create a project, then run `supabase/schema.sql` and every file in `supabase/migrations/` (in order) in the SQL Editor.
2. **Supabase → Authentication → Sign In / Providers → Email:** turn **Confirm email** off. Supabase's built-in email only reaches project team members, so friends can't receive confirmation emails until a custom email service (e.g. Brevo) is set up.
3. Put the project URL and publishable key in `src/config.js`.
4. **Vercel:** import this GitHub repo. Vercel detects Vite automatically, so no settings are needed.
5. **Supabase → Authentication → URL Configuration:** set **Site URL** to your Vercel address.

## Project layout

```
index.html              app shell
src/main.js             screens, state and actions
src/api.js              all Supabase calls
src/avatar.js           generated avatars (one number per person)
src/media.js            photo shrinking and voice recording
src/style.css           design
public/sw.js            service worker (install + push notifications)
supabase/schema.sql     tables, privacy rules, storage bucket
supabase/tests/         privacy rule tests
```

## Next up

- Push notifications (Supabase Edge Function + Web Push), goal reminders, nudges
- Email sign-in links once a custom email service is connected
