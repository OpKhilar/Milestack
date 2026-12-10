"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { CheckCircle2, Loader2, Wallet } from "lucide-react";

import { updatePayoutProfile } from "@/app/actions/auth";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";

/** Accent #0F3D3A focus ring, matching the other app forms. */
const FIELD =
  "focus-visible:ring-accent focus:ring-accent focus-visible:border-accent/60 focus:border-accent/60";

function SaveButton() {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      variant="accent"
      disabled={pending}
      className="transition-colors duration-200 hover:bg-accent/85"
    >
      {pending ? (
        <>
          <Loader2 className="animate-spin" aria-hidden /> Saving…
        </>
      ) : (
        <>
          <Wallet aria-hidden /> Save details
        </>
      )}
    </Button>
  );
}

/**
 * Payout/profile form — full name, GitHub username, UPI VPA. The action
 * validates the VPA (mirroring the DB guard) and RLS scopes the write to
 * the caller's own row, so this form is presentation only.
 */
export function ProfileSettingsForm({
  email,
  role,
  fullName,
  githubUsername,
  upiId,
}: {
  email: string;
  role: string | null;
  fullName: string;
  githubUsername: string;
  upiId: string;
}) {
  const [state, formAction] = useActionState(updatePayoutProfile, {
    error: null,
    message: null,
  });

  return (
    <form action={formAction} className="grid gap-4 md:grid-cols-2">
      <div className="space-y-2">
        <Label htmlFor="ps-email">Email</Label>
        <Input
          id="ps-email"
          value={email}
          disabled
          className="opacity-70"
          aria-describedby="ps-email-hint"
        />
        <p id="ps-email-hint" className="text-xs text-muted-foreground">
          Sign-in email — fixed.{" "}
          {role && (
            <Badge variant="secondary" className="ml-1 align-middle">
              {role}
            </Badge>
          )}
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="ps-name">Full name</Label>
        <Input
          id="ps-name"
          name="fullName"
          defaultValue={fullName}
          placeholder="Ada Lovelace"
          maxLength={120}
          className={FIELD}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="ps-github">GitHub username</Label>
        <Input
          id="ps-github"
          name="githubUsername"
          defaultValue={githubUsername}
          placeholder="octocat"
          maxLength={39}
          className={FIELD}
        />
        <p className="text-xs text-muted-foreground">
          Shown on contracts so clients can match PRs to you.
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="ps-upi">UPI ID (VPA for payouts)</Label>
        <Input
          id="ps-upi"
          name="upiId"
          defaultValue={upiId}
          placeholder="yourname@okhdfcbank"
          maxLength={256}
          className={FIELD}
        />
        <p className="text-xs text-muted-foreground">
          Escrow releases transfer here. Required before your first payout.
        </p>
      </div>

      <div className="md:col-span-2">
        {state.error && (
          <Alert variant="destructive" className="mb-3">
            <AlertTitle>Could not save</AlertTitle>
            <AlertDescription>{state.error}</AlertDescription>
          </Alert>
        )}
        {state.message && (
          <p className="mb-3 flex items-center gap-2 text-sm font-medium text-accent">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
            {state.message}
          </p>
        )}
        <SaveButton />
      </div>
    </form>
  );
}
