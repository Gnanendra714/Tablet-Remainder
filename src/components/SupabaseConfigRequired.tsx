import { AlertTriangle, ShieldCheck, Terminal } from 'lucide-react';

export function SupabaseConfigRequired() {
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="max-w-xl w-full bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 space-y-5 shadow-sm">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              Supabase Configuration Required
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Tablet Time requires real Supabase credentials to run. No demo or fake medical data is displayed.
            </p>
          </div>
        </div>

        <div className="bg-slate-900 text-slate-100 rounded-2xl p-4 text-xs font-mono space-y-1.5 overflow-x-auto">
          <div className="flex items-center gap-1.5 text-slate-400 mb-1">
            <Terminal className="w-3.5 h-3.5" />
            <span>.env.local (or Vercel Environment Variables)</span>
          </div>
          <p>VITE_SUPABASE_URL="https://&lt;your-project-ref&gt;.supabase.co"</p>
          <p>VITE_SUPABASE_ANON_KEY="&lt;your-supabase-publishable-or-anon-key&gt;"</p>
        </div>

        <div className="space-y-2 text-xs sm:text-sm text-slate-700">
          <p className="font-semibold text-slate-900">Next steps:</p>
          <ol className="list-decimal list-inside space-y-1 text-slate-600">
            <li>Copy <code className="px-1 py-0.5 rounded bg-slate-100">.env.example</code> to <code className="px-1 py-0.5 rounded bg-slate-100">.env.local</code>.</li>
            <li>Paste your Supabase Project URL and anon/publishable key.</li>
            <li>Apply migrations in <code className="px-1 py-0.5 rounded bg-slate-100">supabase/migrations/</code>.</li>
            <li>Restart <code className="px-1 py-0.5 rounded bg-slate-100">npm run dev</code>.</li>
          </ol>
        </div>

        <div className="rounded-xl bg-blue-50 border border-blue-200 px-3.5 py-2.5 flex items-center gap-2 text-xs text-blue-900">
          <ShieldCheck className="w-4 h-4 shrink-0 text-blue-700" />
          <span>Never place a Supabase <code>service_role</code> key in frontend environment variables.</span>
        </div>
      </div>
    </div>
  );
}
