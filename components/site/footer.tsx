import Link from "next/link";

export function Footer() {
  return (
    <footer className="border-t border-primary/20 bg-primary text-primary-foreground">
      <div className="container flex flex-col items-center justify-between gap-3 py-8 text-sm text-primary-foreground/80 md:flex-row">
        <p>© {new Date().getFullYear()} MileStack — Code &amp; Design Escrow MVP.</p>
        <div className="flex gap-6">
          <Link href="/#how-it-works" className="hover:text-primary-foreground">
            How it works
          </Link>
          <Link href="/dashboard" className="hover:text-primary-foreground">
            Dashboard
          </Link>
        </div>
      </div>
    </footer>
  );
}
