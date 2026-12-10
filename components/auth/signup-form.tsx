"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Github } from "lucide-react";

import { signUpWithEmail, signInWithGitHub, signInWithGoogle } from "@/app/actions/auth";
import { GoogleIcon } from "@/components/auth/google-icon";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";

const ROLES = [
  { value: "freelancer", label: "Freelancer", hint: "I deliver code & design work" },
  { value: "client", label: "Client", hint: "I hire and fund milestones" },
] as const;

export function SignupForm({ next = "" }: { next?: string }) {
  const [state, formAction, isPending] = useActionState(signUpWithEmail, {
    error: null,
    message: null,
  });
  // Shared with the OAuth forms — the role picker lives in the email form,
  // so the chosen role must ride along explicitly for Google/GitHub signups.
  const [role, setRole] = useState<(typeof ROLES)[number]["value"]>("freelancer");

  return (
    <div className="space-y-5">
      {state.error && (
        <Alert variant="destructive">
          <AlertTitle>Sign-up failed</AlertTitle>
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      )}
      {state.message && (
        <Alert variant="accent">
          <AlertTitle>Confirm your email</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}

      <form action={formAction} className="space-y-4">
        <input type="hidden" name="next" value={next} />

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-primary">I am a…</legend>
          <div className="grid grid-cols-2 gap-2">
            {ROLES.map((r) => (
              <label
                key={r.value}
                className="cursor-pointer rounded-md border border-input bg-background px-3 py-2 text-sm transition-colors hover:border-primary/40 has-[:checked]:border-accent has-[:checked]:bg-accent/10"
              >
                <input
                  type="radio"
                  name="role"
                  value={r.value}
                  checked={role === r.value}
                  onChange={() => setRole(r.value)}
                  className="sr-only"
                />
                <span className="block font-medium text-foreground">{r.label}</span>
                <span className="block text-xs text-muted-foreground">{r.hint}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="space-y-2">
          <Label htmlFor="fullName">Full name</Label>
          <Input id="fullName" name="fullName" placeholder="Ada Lovelace" required />
        </div>

        <div className="space-y-2">
          <Label htmlFor="githubUsername">GitHub username (optional)</Label>
          <Input id="githubUsername" name="githubUsername" placeholder="adalovelace" />
        </div>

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
            autoComplete="new-password"
            placeholder="At least 8 characters"
            required
          />
        </div>

        {/* Primary #6C151E submit button (shadcn default variant) */}
        <Button type="submit" className="w-full" disabled={isPending}>
          {isPending ? "Creating account…" : "Create account"}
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
          <input type="hidden" name="role" value={role} />
          <Button type="submit" variant="outline" className="w-full" disabled={isPending}>
            <GoogleIcon className="h-4 w-4" /> Sign up with Google
          </Button>
        </form>
        <form action={signInWithGitHub}>
          <input type="hidden" name="next" value={next} />
          <input type="hidden" name="role" value={role} />
          <Button type="submit" variant="outline" className="w-full" disabled={isPending}>
            <Github aria-hidden /> Sign up with GitHub
          </Button>
        </form>
      </div>

      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href="/auth/login" className="font-medium text-primary underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
