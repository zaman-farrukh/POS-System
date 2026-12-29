import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { verifyInventoryPassword } from '@/utils/inventoryAuth';

interface InventoryPasswordGateProps {
  onUnlocked: () => void;
  onCancel: () => void;
}

const MAX_ATTEMPTS = 5;
const COOLDOWN_SECONDS = 5;

export const InventoryPasswordGate: React.FC<InventoryPasswordGateProps> = ({
  onUnlocked,
  onCancel,
}) => {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [cooldown, setCooldown] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(id);
  }, [cooldown]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cooldown > 0 || checking) return;

    setChecking(true);
    setError(null);
    try {
      const ok = await verifyInventoryPassword(password);
      if (ok) {
        setPassword('');
        setFailedAttempts(0);
        onUnlocked();
        return;
      }

      const nextAttempts = failedAttempts + 1;
      setFailedAttempts(nextAttempts);
      setPassword('');
      if (nextAttempts >= MAX_ATTEMPTS) {
        setCooldown(COOLDOWN_SECONDS);
        setFailedAttempts(0);
        setError(`Too many wrong attempts. Please wait ${COOLDOWN_SECONDS}s.`);
      } else {
        setError(
          `Incorrect password. ${MAX_ATTEMPTS - nextAttempts} attempt(s) left before cooldown.`
        );
      }
      inputRef.current?.focus();
    } catch {
      setError('Could not verify password in this browser context.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto bg-pos-bg p-4">
      <div className="w-full max-w-md rounded-2xl border border-pos-border bg-pos-surface p-6 shadow-2xl sm:p-8">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-500/35 bg-amber-500/15 text-amber-600 dark:text-amber-400">
          <Lock className="h-7 w-7" />
        </div>

        <div className="text-center">
          <h2 className="text-lg font-black text-pos-text sm:text-xl">
            Inventory Protected
          </h2>
          <p className="mt-1 text-xs text-pos-muted sm:text-sm">
            Enter the manager password to view, edit, or restock products.
          </p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-4">
          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/15 px-3 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="inventory-password-input"
              className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-pos-muted"
            >
              Manager Password
            </label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-pos-muted" />
              <input
                ref={inputRef}
                id="inventory-password-input"
                type={showPassword ? 'text' : 'password'}
                value={password}
                disabled={cooldown > 0}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError(null);
                }}
                placeholder="Enter password..."
                autoComplete="current-password"
                className="w-full rounded-xl border-2 border-pos-border bg-pos-panel py-3 pl-10 pr-11 text-sm font-semibold text-pos-text placeholder-pos-muted outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-50"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-pos-muted hover:bg-pos-hover hover:text-pos-text"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={checking || cooldown > 0 || !password}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3.5 text-sm font-black uppercase tracking-wide text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ShieldCheck className="h-4 w-4" />
            <span>
              {cooldown > 0
                ? `Locked (${cooldown}s)`
                : checking
                  ? 'Verifying...'
                  : 'Unlock Inventory'}
            </span>
          </button>

          <button
            type="button"
            onClick={onCancel}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-pos-border bg-pos-panel py-2.5 text-xs font-bold text-pos-secondary transition hover:bg-pos-hover hover:text-pos-text"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Billing</span>
          </button>
        </form>

        <p className="mt-4 text-center text-[11px] text-pos-muted">
          Auto-locks automatically when you switch back to Billing.
        </p>
      </div>
    </div>
  );
};
