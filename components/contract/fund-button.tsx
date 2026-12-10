"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, Wallet } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn, formatINR } from "@/lib/utils";

/**
 * "Fund Milestone in Escrow" — the contract page's primary CTA.
 *
 * Flow (all money logic stays server-side):
 *  1. POST /api/razorpay/order      → creates a Razorpay order for the
 *     milestone's DB amount (the client never sends a price).
 *  2. Razorpay Checkout SDK (loaded on demand) opens with that order.
 *  3. On success: POST /api/razorpay/verify → signature check + server-side
 *     payment fetch → milestone flips to funded_in_escrow (idempotent; the
 *     webhook is the authoritative fallback).
 *
 * Styling: Accent #0F3D3A fill with smooth hover transitions
 * (lift + soft shadow + slight tint shift, all on the accent palette).
 */

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (event: string, handler: (response: unknown) => void) => void;
    };
  }
}


function loadCheckoutSdk(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined") {
      reject(new Error("Checkout can only open in the browser."));
      return;
    }
    if (window.Razorpay) {
      resolve();
      return;
    }

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    const script = existing ?? document.createElement("script");

    script.addEventListener("load", () => resolve(), { once: true });
    script.addEventListener(
      "error",
      () => reject(new Error("Could not load the Razorpay Checkout SDK.")),
      { once: true }
    );

    if (!existing) {
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.async = true;
      document.body.appendChild(script);
    }
  });
}

type Phase = "idle" | "ordering" | "verifying" | "funded";

/** The payer's anonymous receipt — payment id + order id from /verify. */
interface PaymentReceipt {
  paymentId: string;
  orderId: string;
}

export function FundButton({
  projectId,
  milestoneId,
  milestoneTitle,
  amount,
}: {
  projectId: string;
  milestoneId: string;
  milestoneTitle: string;
  amount: number;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<PaymentReceipt | null>(null);

  const busy = phase === "ordering" || phase === "verifying" || isPending;

  async function startCheckout() {
    setError(null);
    setNote(null);
    setPhase("ordering");

    try {
      // 1) Order from the server (amount read from the DB there).
      const orderRes = await fetch("/api/razorpay/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId, milestoneId }),
      });
      const order = await orderRes.json().catch(() => null);
      if (!orderRes.ok || !order?.orderId) {
        throw new Error(order?.error ?? "Could not create the payment order.");
      }

      // 2) Checkout SDK (lazy-loaded).
      await loadCheckoutSdk();
      if (!window.Razorpay) {
        throw new Error("Razorpay Checkout is unavailable right now.");
      }

      setPhase("idle"); // the modal itself now indicates activity
      const checkout = new window.Razorpay({
        key: order.keyId as string,
        order_id: order.orderId as string,
        name: "MileStack",
        description: `${milestoneTitle} — milestone deposit`,
        theme: { color: "#0F3D3A" }, // Accent #0F3D3A
        prefill: { name: "", email: "", contact: "" },
        notes: { project_id: projectId, milestone_id: milestoneId },
        // Called when the customer closes the modal without paying.
        modal: {
          ondismiss: () => {
            setPhase("idle");
            setNote(
              "Payment cancelled — this milestone is still awaiting deposit."
            );
          },
        },
        handler: (response: unknown) => {
          const res = response as {
            razorpay_order_id?: string;
            razorpay_payment_id?: string;
            razorpay_signature?: string;
          };
          setPhase("verifying");
          startTransition(async () => {
            try {
              const verifyRes = await fetch("/api/razorpay/verify", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  orderId: res.razorpay_order_id,
                  paymentId: res.razorpay_payment_id,
                  signature: res.razorpay_signature,
                }),
              });
              const verify = await verifyRes.json().catch(() => null);
              if (!verifyRes.ok || !verify?.ok) {
                throw new Error(
                  verify?.error ??
                    "Payment received, but funding could not be confirmed."
                );
              }
              setReceipt(
                typeof verify.paymentId === "string" &&
                  typeof verify.orderId === "string"
                  ? { paymentId: verify.paymentId, orderId: verify.orderId }
                  : null
              );
              setPhase("funded");
              router.refresh(); // re-render: badge flips to "Funds in escrow"
            } catch (err) {
              setPhase("idle");
              setError(
                err instanceof Error
                  ? err.message
                  : "Payment could not be confirmed."
              );
            }
          });
        },
      });

      // A failed attempt (card declined, etc.) stays inside the modal;
      // surface it once Checkout reports the failure event.
      checkout.on("payment.failed", (response: unknown) => {
        const res = response as
          | { error?: { description?: string } }
          | undefined;
        setPhase("idle");
        setError(
          res?.error?.description ??
            "Payment failed. No money was transferred — try again."
        );
      });

      checkout.open();
    } catch (err) {
      setPhase("idle");
      setError(err instanceof Error ? err.message : "Payment failed to start.");
    }
  }

  if (phase === "funded") {
    return (
      <div className="space-y-1.5 rounded-md border border-accent/30 bg-accent/10 px-4 py-3">
        <p className="flex items-center gap-2 text-sm font-medium text-accent">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
          Funds locked in escrow — {formatINR(amount)} is now secured for this
          milestone.
        </p>
        {receipt && (
          <p className="break-all text-xs text-accent/90">
            Receipt — payment ID{" "}
            <code className="rounded bg-accent/10 px-1 font-mono">
              {receipt.paymentId}
            </code>{" "}
            · order ID{" "}
            <code className="rounded bg-accent/10 px-1 font-mono">
              {receipt.orderId}
            </code>
            . No account needed — this contract link always shows the payment
            status.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="accent"
        size="lg"
        onClick={startCheckout}
        disabled={busy}
        className={cn(
          "w-full bg-accent text-accent-foreground shadow-sm sm:w-auto",
          "transition-all duration-300 ease-out",
          "hover:-translate-y-0.5 hover:bg-accent/85 hover:shadow-md",
          "active:translate-y-0 active:bg-accent",
          "focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2",
          busy && "pointer-events-none opacity-70"
        )}
      >
        {phase === "ordering" ? (
          <>
            <Loader2 className="animate-spin" aria-hidden /> Preparing checkout…
          </>
        ) : phase === "verifying" ? (
          <>
            <Loader2 className="animate-spin" aria-hidden /> Confirming funds…
          </>
        ) : (
          <>
            <Wallet aria-hidden /> Fund Milestone in Escrow ·{" "}
            {formatINR(amount)}
          </>
        )}
      </Button>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {note && !error && (
        <p className="text-sm text-muted-foreground">{note}</p>
      )}
      {!error && !note && (
        <p className="text-xs text-muted-foreground">
          Paid via Razorpay · no platform fee — the deposit is the full
          milestone amount, held in escrow until it is verified or
          auto-released.
        </p>
      )}
    </div>
  );
}
