"use client";

import { useState, useTransition } from "react";

import { createProject } from "@/app/actions/projects";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export function ProjectForm() {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(formData: FormData) {
    const input = {
      title: String(formData.get("title") ?? ""),
      description: String(formData.get("description") ?? ""),
      clientEmail: String(formData.get("clientEmail") ?? ""),
      totalAmount: Number(formData.get("totalAmount") ?? 0),
    };

    startTransition(async () => {
      const result = await createProject(input);
      setError(result.error);
      if (!result.error) {
        (document.getElementById("project-form") as HTMLFormElement | null)?.reset();
      }
    });
  }

  return (
    <form id="project-form" action={handleSubmit} className="grid gap-4 md:grid-cols-2">
      <div className="space-y-2 md:col-span-2">
        <Label htmlFor="title">Project title</Label>
        <Input id="title" name="title" placeholder="e.g. Marketing site rebuild" required minLength={3} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="clientEmail">Client email (invite)</Label>
        <Input id="clientEmail" name="clientEmail" type="email" placeholder="client@company.com" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="totalAmount">Total budget (₹)</Label>
        <Input id="totalAmount" name="totalAmount" type="number" min={1} step="1000" placeholder="80000" required />
      </div>
      <div className="space-y-2 md:col-span-2">
        <Label htmlFor="description">Description</Label>
        <Textarea
          id="description"
          name="description"
          placeholder="Scope, deliverables, and any acceptance criteria…"
          rows={3}
        />
      </div>
      <div className="md:col-span-2">
        <Button type="submit" variant="accent" disabled={isPending}>
          {isPending ? "Creating…" : "Create project"}
        </Button>
        {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
      </div>
    </form>
  );
}
