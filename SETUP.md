# Local VS Code Setup — Tablet Time

## Prerequisites
- **Node.js** 20+ (LTS recommended) and `npm` 10+
- **Visual Studio Code** (recommended extensions: ESLint, Tailwind CSS IntelliSense)
- **Supabase Account** (cloud project) or **Supabase CLI + Docker** (for local stack)

## 1. Extract & Open in VS Code
```bash
unzip Tablet-Time-Supabase-Vercel.zip
cd Tablet-Time
code .
```

## 2. Install Dependencies
```bash
npm install
```

## 3. Configure Environment Variables
```bash
cp .env.example .env.local
```
Fill in:
```env
VITE_SUPABASE_URL="https://<your-project-ref>.supabase.co"
VITE_SUPABASE_ANON_KEY="<your-anon-or-publishable-key>"
```
See [`ENVIRONMENT_VARIABLES.md`](./ENVIRONMENT_VARIABLES.md) for all optional and server-side secrets.

## 4. Connect Supabase Backend
Follow [`SUPABASE_SETUP.md`](./SUPABASE_SETUP.md) to push the two SQL migrations (`20261222000000_tablet_time_schema.sql` and `20261222000100_tablet_time_rls.sql`), configure private Storage buckets, set Edge Function secrets, and deploy Edge Functions.

## 5. Run Locally
```bash
npm run dev
```
Open `http://localhost:3000`. If `.env.local` is missing or still contains placeholder values, Tablet Time shows the configuration guidance screen (`SupabaseConfigRequired`) rather than fake data.

## 6. Useful Scripts
| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Vite dev server on port 3000 |
| `npm run build` | Build production bundle into `dist/` |
| `npm run preview` | Preview production build locally |
| `npm run lint` | Run TypeScript type check (`tsc --noEmit`) |
| `npm test` | Run Node built-in unit tests via `tsx` |
