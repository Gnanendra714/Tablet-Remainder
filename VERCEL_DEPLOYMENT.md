# Vercel Deployment Guide — Tablet Time

## 1. Push Project to Git
Extract `Tablet-Time-Supabase-Vercel.zip`, initialize a private Git repository (ensure `.env.local` is NOT committed), and push to GitHub, GitLab, or Bitbucket.

## 2. Import into Vercel
1. In the [Vercel Dashboard](https://vercel.com/dashboard), click **Add New -> Project** and import your repository.
2. Vercel auto-detects **Vite** using `vercel.json`:
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
   - **SPA Rewrite**: `/(.*) -> /index.html`
   - **Security Headers**: `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`

## 3. Configure Environment Variables
Add these under **Project Settings -> Environment Variables** (Production, Preview, and Development):
```env
VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<your-anon-or-publishable-key>
```
> **Never** add `SUPABASE_SERVICE_ROLE_KEY` or `CARE_ALERTS_CRON_SECRET` to Vercel client environment variables. Those belong strictly in Supabase Edge Function secrets.

## 4. Update Supabase Redirect & CORS Settings
Once Vercel assigns your production domain (e.g. `https://tablet-time.vercel.app`):
1. In **Supabase -> Authentication -> URL Configuration**:
   - Set **Site URL** to `https://tablet-time.vercel.app`.
   - Add `https://tablet-time.vercel.app/**` to **Redirect URLs**.
2. Update Edge Function CORS origins:
   ```bash
   supabase secrets set ALLOWED_CORS_ORIGINS="https://tablet-time.vercel.app"
   ```

## 5. Deploy & Smoke Test
Trigger a deployment on Vercel and verify:
- Landing screen loads without configuration errors.
- Email signup/login and password reset redirect back to your Vercel domain.
- Creating a care profile, adding a medication, confirming a dose (`TAKEN` / `SKIPPED`), uploading a private document, and revoking a caregiver all enforce expected permissions.
