"use client";

import { Mail, MailOpen } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { T } from "@/components/i18n/T";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { relativeTime } from "@/lib/format";
import { isUserFacingError } from "@/lib/public-error";
import { cn } from "@/lib/utils";

interface ContactMessage {
  _id: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  status: "new" | "read";
  createdAt: string;
}

export const ContactMessagesList = () => {
  const [messages, setMessages] = useState<ContactMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"all" | "new" | "read">("all");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = filter !== "all" ? `?status=${filter}` : "";
      const res = await fetch(`/api/v1/contact${params}`);
      if (!res.ok) throw new Error("Failed to load messages");
      const data = await res.json();
      setMessages(data.data ?? []);
    } catch (err) {
      setError(isUserFacingError(err) ? err.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    void load();
  }, [load]);

  const markRead = async (id: string) => {
    const res = await fetch(`/api/v1/contact/${id}`, { method: "PATCH" });
    if (res.ok) {
      setMessages((prev) => prev.map((m) => (m._id === id ? { ...m, status: "read" } : m)));
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {(["all", "new", "read"] as const).map((t) => (
          <Button
            key={t}
            size="sm"
            variant={filter === t ? "default" : "outline"}
            className="rounded-full capitalize"
            onClick={() => setFilter(t)}
          >
            <T>{t}</T>
          </Button>
        ))}
        <Button size="sm" variant="ghost" className="ml-auto" onClick={() => void load()}>
          <T>{"Refresh"}</T>
        </Button>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {loading ? (
        <p className="text-sm text-muted-foreground">
          <T>{"Loading…"}</T>
        </p>
      ) : messages.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border py-16 text-center text-muted-foreground">
          <Mail className="mx-auto mb-3 h-8 w-8 opacity-60" />
          <T>{"No messages yet."}</T>
        </div>
      ) : (
        <div className="rounded-2xl border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>
                  <T>{"From"}</T>
                </TableHead>
                <TableHead>
                  <T>{"Subject"}</T>
                </TableHead>
                <TableHead>
                  <T>{"Message"}</T>
                </TableHead>
                <TableHead>
                  <T>{"Received"}</T>
                </TableHead>
                <TableHead className="w-24">
                  <T>{"Status"}</T>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {messages.map((m) => (
                <TableRow key={m._id} className={cn(m.status === "new" && "bg-primary/5")}>
                  <TableCell className="align-top">
                    <div className="font-medium">{m.name}</div>
                    <a
                      href={`mailto:${m.email}`}
                      className="text-xs text-muted-foreground hover:text-foreground"
                    >
                      {m.email}
                    </a>
                  </TableCell>
                  <TableCell className="align-top font-medium">{m.subject}</TableCell>
                  <TableCell className="align-top max-w-md whitespace-pre-wrap text-sm text-muted-foreground">
                    {m.message}
                  </TableCell>
                  <TableCell className="align-top text-xs text-muted-foreground">
                    <T>{relativeTime(new Date(m.createdAt))}</T>
                  </TableCell>
                  <TableCell className="align-top">
                    {m.status === "new" ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="rounded-full"
                        onClick={() => void markRead(m._id)}
                      >
                        <MailOpen className="mr-1 h-3.5 w-3.5" /> <T>{"Mark read"}</T>
                      </Button>
                    ) : (
                      <Badge variant="secondary">
                        <T>{"Read"}</T>
                      </Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
};
