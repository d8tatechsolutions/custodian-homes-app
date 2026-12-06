"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Mail, MapPin, Send } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { BRAND } from "@/lib/brand";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import { contactInput } from "@/lib/schemas/contact";

type FormValues = z.infer<typeof contactInput>;

export default function ContactForm() {
  const { toast } = useToast();
  const t = useT();
  const [submitting, setSubmitting] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(contactInput) });

  const onSubmit = async (values: FormValues) => {
    setSubmitting(true);
    try {
      const res = await fetch("/api/v1/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || "Failed to send message");
      }
      toast({
        title: t("Message sent"),
        description: t("We'll get back to you within one business day."),
      });
      reset();
    } catch (err) {
      toast({
        title: t("Could not send message"),
        description: isUserFacingError(err) ? err.message : t("Please try again later."),
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh bg-background">
      <main className="container py-16 md:py-24">
        <div className="mx-auto max-w-2xl">
          <p className="text-sm font-medium uppercase tracking-widest text-primary">
            <T>{"Contact"}</T>
          </p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight md:text-5xl">
            <T>{"Get in touch"}</T>
          </h1>
          <p className="mt-4 text-muted-foreground">
            <T>
              {
                "Have a question about a listing, a lease, or the platform? Send us a message and we'll reply within one business day."
              }
            </T>
          </p>

          <div className="mt-6 flex flex-wrap gap-4 text-sm text-muted-foreground">
            <a
              href={`mailto:${BRAND.emails.info}`}
              className="inline-flex items-center gap-1.5 hover:text-foreground"
            >
              <Mail className="h-4 w-4" /> <T>{BRAND.emails.info}</T>
            </a>
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="h-4 w-4" /> <T>{"Nairobi, Kenya"}</T>
            </span>
          </div>

          <form onSubmit={handleSubmit(onSubmit)} className="mt-10 space-y-5" noValidate>
            <div className="grid gap-5 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="name">
                  <T>{"Name"}</T>
                </Label>
                <Input id="name" autoComplete="name" {...register("name")} />
                maxLength={120}
                {errors.name && <p className="text-sm text-destructive">{errors.name.message}</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="email">
                  <T>{"Email"}</T>
                </Label>
                <Input id="email" type="email" autoComplete="email" {...register("email")} />
                {errors.email && <p className="text-sm text-destructive">{errors.email.message}</p>}
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="subject">
                <T>{"Subject"}</T>
              </Label>
              <Input id="subject" {...register("subject")} />
              {errors.subject && (
                <p className="text-sm text-destructive">{errors.subject.message}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="message">
                <T>{"Message"}</T>
              </Label>
              <Textarea id="message" rows={6} {...register("message")} />
              {errors.message && (
                <p className="text-sm text-destructive">{errors.message.message}</p>
              )}
            </div>

            <Button type="submit" size="lg" className="rounded-full px-6" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> <T>{"Sending…"}</T>
                </>
              ) : (
                <>
                  <Send className="mr-2 h-4 w-4" /> <T>{"Send message"}</T>
                </>
              )}
            </Button>
          </form>
        </div>
      </main>
    </div>
  );
}
