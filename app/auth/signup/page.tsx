import { AuthShell } from "@/components/auth/auth-shell";
import { SignupForm } from "@/components/auth/signup-form";

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;

  return (
    <AuthShell
      title="Create your account"
      subtitle="Join as a freelancer to get paid, or as a client to fund work safely."
    >
      <SignupForm next={next ?? ""} />
    </AuthShell>
  );
}
