"use client";

import { useActionState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { Github } from "lucide-react";

import { loginWithEmail, signInWithGitHub, signInWithGoogle } from "@/app/actions/auth";
import { GoogleIcon } from "@/components/auth/google-icon";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";

function LoginFormInner() {
  const searchParams = useSearchParams();
  const next = searchParams.get("next") ?? "";
  const urlError = searchParams.get("error");

  const [state, formAction, isPending] = useActionState(loginWithEmail, {
    error: null,
    message: null,
  });

  const error = urlError ?? state.error;

  return (
    <div className="space-y-5">
      {error && (
        <Alert variant="destructive">
          <AlertTitle>Sign-in failed</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <form action={formAction} className="space-y-4">
        <input type="hidden" name="next" value={next} />
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="email" placeholder="you@example.com" required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            placeholder="••••••••"
            required
          />
        </div>
        {/* Primary #6C151E submit button (shadcn default variant) */}
        <Button type="submit" className="w-full" disabled={isPending}>
          {isPending ? "Signing in…" : "Sign in"}
        </Button>
      </form>

      <div className="relative">
        <Separator />
        <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-background px-2 text-xs text-muted-foreground">
          or
        </span>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <form action={signInWithGoogle}>
          <input type="hidden" name="next" value={next} />
          <Button type="submit" variant="outline" className="w-full" disabled={isPending}>
            <GoogleIcon className="h-4 w-4" /> Continue with Google
          </Button>
        </form>
        <form action={signInWithGitHub}>
          <input type="hidden" name="next" value={next} />
          <Button type="submit" variant="outline" className="w-full" disabled={isPending}>
            <Github aria-hidden /> Continue with GitHub
          </Button>
        </form>
      </div>
    </div>
  );
}

export function LoginForm() {
  return (
    <Suspense>
      <LoginFormInner />
    </Suspense>
  );
}
