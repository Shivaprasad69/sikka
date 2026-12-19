import { useState } from 'react';
import { ShieldCheck, AlertCircle, Loader2 } from 'lucide-react';
import { signInWithGoogle } from '../lib/firebase';
import { sfx } from '../lib/sfx';

export function SignInScreen() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSignIn = async () => {
    sfx.click();
    setLoading(true);
    setError(null);
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      sfx.error();
      const message =
        err instanceof Error ? err.message : 'Unable to sign in with Google. Please try again.';
      setError(message);
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-dvh w-full flex-col items-center justify-center px-4 py-10">
      {/* Subtle gold halo behind card */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/3 h-64 w-64 -translate-y-1/2 rounded-full bg-[#D4AF37]/10 blur-3xl"
      />

      <div className="relative w-full max-w-md rounded-2xl border border-[#262626] bg-[#121212]/95 p-8 shadow-2xl backdrop-blur-md">
        <div className="flex flex-col items-center text-center">
          <div className="mb-5 flex h-20 w-20 items-center justify-center rounded-2xl border border-[#D4AF37]/30 bg-[#080808] p-2.5 shadow-[0_0_32px_rgba(212,175,55,0.14)]">
            <img
              src="/sikka-logo.png"
              alt="SIKKA logo"
              className="h-full w-full rounded-xl object-contain"
            />
          </div>

          <h1 className="font-heading text-3xl font-extrabold tracking-[0.22em] text-[#F5F5F5] uppercase">
            SIKKA
          </h1>
          <p className="mt-2 text-sm text-[#9A9A9A]">
            Obsidian-grade habit-backed casino. Earn chips through discipline.
          </p>
        </div>

        {error && (
          <div className="mt-6 flex items-start gap-2.5 rounded-xl border border-[#EF4444]/35 bg-[#EF4444]/10 p-3 text-left text-xs text-[#FCA5A5]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
            <span className="min-w-0 break-words">{error}</span>
          </div>
        )}

        <button
          type="button"
          onClick={handleSignIn}
          disabled={loading}
          className="btn-gold mt-7 flex h-12 w-full items-center justify-center gap-3 rounded-xl px-5 text-sm font-bold tracking-wide"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin text-[#080808]" />
              <span>Connecting to Google...</span>
            </>
          ) : (
            <>
              <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#080808"
                  d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                />
              </svg>
              <span>Sign in with Google</span>
            </>
          )}
        </button>

        <div className="mt-6 flex items-center justify-center gap-2 border-t border-[#262626] pt-5 text-xs text-[#9A9A9A]">
          <ShieldCheck className="h-4 w-4 text-[#D4AF37]" />
          <span>Isolated SIKKA wallet &amp; ledger storage</span>
        </div>
      </div>
    </div>
  );
}
