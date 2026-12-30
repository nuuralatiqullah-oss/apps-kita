# Apps Kita

A small web app for two partners (English / Bahasa Melayu): days together, a
daily question, notes, tasks, lists, calendar and money (RM). It installs to the
home screen on Android and iPhone.

Until `config.js` is filled in, it runs in **demo mode**: data stays on one phone.

## Connect the two phones (once)

1. Create a free project at <https://supabase.com> (region: Singapore).
2. **SQL Editor** → paste all of [`supabase/schema.sql`](supabase/schema.sql) → **Run**.
   (Set up before profile photos existed? Run `supabase/add-photo.sql` once.)
3. **Authentication → Sign In / Providers → Email**: turn **Confirm email** off.
4. **Project Settings → API**: copy the Project URL and the `anon` (or
   `publishable`) key into [`config.js`](config.js) and commit. Never use the
   `service_role` or secret key.
5. Open the app. You create an account; your partner creates one too and enters
   your invite code.
6. When both of you are in, turn off **Allow new users to sign up** in the
   Authentication settings so nobody else can register.

## Install

- Android (Chrome): menu → **Install app**
- iPhone (Safari): Share → **Add to Home Screen**

## Sambung dua telefon (BM)

1. Buat projek percuma di supabase.com (rantau: Singapore).
2. **SQL Editor** → tampal semua `supabase/schema.sql` → **Run**.
3. Tutup **Confirm email** di tetapan Email.
4. Salin Project URL dan kunci `anon`/`publishable` ke `config.js`, kemudian commit.
5. Kedua-duanya daftar akaun; pasangan masukkan kod jemputan.
6. Selepas itu, tutup **Allow new users to sign up**.

## Good to know

- There is no "forgot password" screen yet; reset it from the Supabase dashboard
  or ask for the feature.
- The app opens offline and shows the last copy; saving needs a connection.
- A free Supabase project may pause after a period without use; resume it from
  the dashboard.
- Not in this version: push notifications, drawing, wish lists, home screen widgets.

## Tests

`node tests/ui.js` (demo mode, needs Playwright) and `sh tests/db.sh` (database
rules, needs a local PostgreSQL).
