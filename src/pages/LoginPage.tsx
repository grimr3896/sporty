import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/src/context/AuthContext';
import { Button } from '@/src/components/ui/button';
import { Input } from '@/src/components/ui/input';
import { Label } from '@/src/components/ui/primitives';
import { ApiError } from '@/src/lib/api';

const HERO_IMAGE = '/src/assets/images/galaxy_inn_lounge_hero_1797639884875.jpg';

export function LoginPage() {
  const { setup, loading, login, claimAdmin } = useAuth();
  const navigate = useNavigate();

  // Standard Sign In state
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  // One-time temporary credential setup (shown only when no admin credentials exist yet)
  const [fullName, setFullName] = useState('Galaxy Inn Admin');
  const [email, setEmail] = useState('admin@galaxyinn.co.ke');
  const [username, setUsername] = useState('admin');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const user = await login(identifier, password);
      toast.success(`Welcome back, ${user.fullName}`);
      navigate(user.role === 'CASHIER' ? '/pos' : '/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in. Please check your credentials.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleClaim(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const user = await claimAdmin({
        fullName,
        email,
        username,
        password: newPassword,
        confirmPassword,
      });
      toast.success(`Temporary login ready. Signed in as ${user.fullName}`);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not set temporary login credentials.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-12 items-stretch bg-white">
      {/* Editorial Hospitality Left Split */}
      <div className="relative hidden lg:flex lg:col-span-6 xl:col-span-7 flex-col justify-between overflow-hidden bg-[#0F172A]">
        <img
          src={HERO_IMAGE}
          alt="Galaxy Inn lounge counter and illuminated spirits shelves"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0F172A]/90 via-[#0F172A]/40 to-[#0F172A]/30" />

        <div className="relative z-10 p-10">
          <span className="font-display text-lg font-semibold tracking-tight text-white">
            GALAXY INN
          </span>
        </div>

        <div className="relative z-10 p-10 max-w-xl">
          <h1 className="font-display text-3xl xl:text-4xl font-semibold tracking-tight text-white leading-tight">
            Hospitality Point of Sale and Stock Accountability
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[#E2E8F0]">
            Real-time PostgreSQL sales ledger, whole-bottle and shot volume deduction, waiter tab settlement tracking, and cashier shift reconciliation.
          </p>
        </div>
      </div>

      {/* Right Sign-In Panel */}
      <div className="flex flex-col justify-center px-6 py-12 sm:px-12 lg:col-span-6 xl:col-span-5 bg-[#F7F8FA]">
        <div className="mx-auto w-full max-w-md">
          <div className="mb-8 lg:hidden">
            <span className="font-display text-xl font-semibold tracking-tight text-[#0F172A]">
              GALAXY INN
            </span>
          </div>

          <div className="rounded-lg border border-[#E2E6EC] bg-white p-8">
            {loading ? (
              <div className="space-y-4">
                <div className="h-5 w-44 rounded bg-[#F1F5F9] animate-pulse" />
                <div className="h-4 w-full rounded bg-[#F1F5F9] animate-pulse" />
                <div className="h-10 w-full rounded bg-[#F1F5F9] animate-pulse" />
              </div>
            ) : setup?.setupRequired ? (
              <>
                <h2 className="font-display text-xl font-semibold text-[#0F172A]">
                  Set temporary sign-in password
                </h2>
                <p className="mt-1.5 text-sm text-[#64748B]">
                  No administrator login exists yet. Choose a temporary password once to unlock Sign In. This setup locks immediately after saving.
                </p>

                {error && (
                  <div className="mt-4 flex items-start gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#B91C1C]">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <form onSubmit={handleClaim} className="mt-6 space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="claim-email">Email</Label>
                      <Input
                        id="claim-email"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="claim-user">Username</Label>
                      <Input
                        id="claim-user"
                        required
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="claim-name">Display Name</Label>
                    <Input
                      id="claim-name"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                    />
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="claim-pass">Temporary Password</Label>
                      <Input
                        id="claim-pass"
                        type="password"
                        autoComplete="new-password"
                        required
                        minLength={8}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Min 8 characters"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="claim-confirm">Confirm Password</Label>
                      <Input
                        id="claim-confirm"
                        type="password"
                        autoComplete="new-password"
                        required
                        minLength={8}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Repeat password"
                      />
                    </div>
                  </div>
                  <Button type="submit" variant="amber" className="w-full" disabled={submitting}>
                    {submitting ? 'Setting Up...' : 'Save Temporary Login & Sign In'}
                  </Button>
                </form>
              </>
            ) : (
              <>
                <h2 className="font-display text-xl font-semibold text-[#0F172A]">
                  Sign in to Galaxy Inn
                </h2>
                <p className="mt-1.5 text-sm text-[#64748B]">
                  Enter your email or username and password to continue.
                </p>

                {error && (
                  <div className="mt-4 flex items-start gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#B91C1C]">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <form onSubmit={handleLogin} className="mt-6 space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="login-identifier">Email or Username</Label>
                    <Input
                      id="login-identifier"
                      autoComplete="username"
                      required
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="admin@galaxyinn.co.ke"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="login-password">Password</Label>
                    <Input
                      id="login-password"
                      type="password"
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                    />
                  </div>
                  <Button type="submit" variant="amber" className="w-full" disabled={submitting}>
                    {submitting ? 'Signing In...' : 'Sign In'}
                  </Button>
                </form>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
