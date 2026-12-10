"use client";

import { useState } from "react";
import { Check, Link2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Copies the contract's public URL to the clipboard. Lives on the shared
 * agreement page so both the freelancer (sending it) and the client
 * (re-sharing internally) can grab the link.
 */
export function CopyLinkButton({ className }: { className?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked (permissions/insecure context) — leave the label
      // unchanged; the URL is always visible in the address bar.
    }
  }

  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      onClick={copy}
      className={cn(
        "text-primary-foreground/85 transition-colors",
        "hover:bg-primary-foreground/10 hover:text-primary-foreground",
        className
      )}
      aria-label="Copy contract link"
    >
      {copied ? (
        <>
          <Check aria-hidden /> Copied
        </>
      ) : (
        <>
          <Link2 aria-hidden /> Copy link
        </>
      )}
    </Button>
  );
}
