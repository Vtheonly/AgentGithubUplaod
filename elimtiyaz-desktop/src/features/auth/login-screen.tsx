/**
 * Login screen — email/password form.
 *
 * Staff authenticate against Supabase (or the mock layer in dev mode when
 * Supabase is not configured). Parent/Student emails trigger a redirect
 * message to the Web Portal (per plan §02.07).
 *
 * SECURITY (SEC-100, task T-001): this screen previously shipped a
 * DEMO_ACCOUNTS array with nine staff email/password pairs as quick-fill
 * buttons — the literals ended up in the production bundle. The array was
 * removed; demo-account policy is tracked as UNKNOWN-009. Do NOT reintroduce
 * credential literals here.
 */
import { useState } from "react";
import { LanguageSwitcher } from "../../i18n/language-switcher";
import { SchoolButton } from "./school-button";
import { DirectoryButton } from "./offline-directory";
import { useTranslation } from "react-i18next";
import { ArrowRight, Eye, EyeOff, LockKeyhole, Mail } from "lucide-react";
import { useAuth } from "../../app/providers/auth-provider";
import { useToast } from "../../app/providers/toast-provider";
import { Button } from "../../shared/ui/button";
import { Input } from "../../shared/ui/input";
import { Label } from "../../shared/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../../shared/ui/card";
import { AnimatedSchoolMark, SCHOOL_LOGO_SRC } from "../../shared/ui/particle-canvas";

export function LoginScreen() {
  const { t } = useTranslation();
  const { signIn, isLoading } = useAuth();
  const [network, setNetwork] = useState(false);
  const toast = useToast();
  const [reveal, setReveal] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setNetwork(false);
    const result = await signIn(email, password);
    if (!result.ok) {
      if (result.network) setNetwork(true);
      else if (result.invalid) toast.showError(t("auth.invalidCredentials"));
      else toast.showError(t("access.failed"), result.error);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-panel px-5 py-8">
      <div className="grid w-full max-w-md grid-cols-1 overflow-hidden bg-surface-panel lg:max-w-6xl lg:grid-cols-[1.1fr_1fr] lg:gap-10">
        {/* Brand panel */}
        <div className="hidden flex-col justify-between rounded-[2rem] bg-gradient-to-br from-primary/[0.08] via-primary/[0.035] to-cyan-500/[0.08] p-10 lg:flex">
          <div className="flex items-center gap-3">
            <div>
              <p className="text-2xl font-semibold tracking-tight text-foreground">El-Imtiyaz</p>
              <p className="text-xs text-muted-foreground">{t("access.brand")}</p>
            </div>
          </div>

          <div className="relative -mx-2 my-6 h-[42vh] min-h-[280px] max-h-[460px]">
            <AnimatedSchoolMark />
          </div>

          <p className="text-xs text-muted-foreground">
             {new Date().getFullYear()} El-Imtiyaz. {t("access.rights")}
          </p>
        </div>

        {/* Login form */}
        <Card className="flex flex-col justify-center rounded-none border-0 bg-surface-panel px-0 py-4 shadow-none sm:px-6 lg:px-10">
          <div className="flex justify-end"><LanguageSwitcher /></div>
          <CardHeader className="px-0 pb-8">
            <img src={SCHOOL_LOGO_SRC} className="h-16 w-24 object-contain brand-compact lg:hidden" alt="El-Imtiyaz" />
            <CardTitle className="text-3xl font-semibold tracking-tight">{t("auth.title")}</CardTitle>
            <CardDescription>{t("auth.subtitle")}</CardDescription>
          </CardHeader>
          <CardContent className="px-0">
            <form onSubmit={handleSubmit} className="space-y-6">
              <div className="space-y-2">
                <Label htmlFor="email">{t("auth.email")}</Label>
                <div className="relative">
                  <Mail aria-hidden className="pointer-events-none absolute left-4 top-1/2 size-[18px] -translate-y-1/2 text-muted-foreground" />
                  <Input
                  className="h-12 rounded-xl border-0 bg-muted/70 pl-12 shadow-none"
                  id="email" dir="ltr"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t("auth.emailPlaceholder")}
                  required
                  autoComplete="email"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">{t("auth.password")}</Label>
                <div className="relative">
                  <LockKeyhole aria-hidden className="pointer-events-none absolute left-4 top-1/2 size-[18px] -translate-y-1/2 text-muted-foreground" />
                  <Input
                  className="h-12 rounded-xl border-0 bg-muted/70 px-12 shadow-none"
                  id="password"
                  type={reveal ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t("auth.passwordPlaceholder")}
                  required
                  autoComplete="current-password"
                  />
                  <Button type="button" variant="ghost" size="icon"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground"
                    aria-label={t(reveal ? "access.hide" : "access.show")}
                    onClick={() => setReveal(v => !v)}>
                    {reveal ? <EyeOff /> : <Eye />}
                  </Button>
                </div>
              </div>
              <Button type="submit" disabled={isLoading} className="h-12 w-full rounded-xl font-semibold">
                {isLoading ? t("auth.signingIn") : t("auth.signIn")}
                <ArrowRight aria-hidden />
              </Button>
            </form>
            {network && <p role="alert" className="mt-3 text-sm leading-relaxed">{t("access.network")}</p>}
            <div className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
              <DirectoryButton compact />
              <SchoolButton compact />
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
