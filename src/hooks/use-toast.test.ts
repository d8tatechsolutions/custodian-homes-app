import { beforeEach, describe, expect, it, vi } from "vitest";

const sonner = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: sonner }));

import { useToast } from "@/hooks/use-toast";

describe("useToast", () => {
  beforeEach(() => {
    sonner.success.mockClear();
    sonner.error.mockClear();
  });

  it("shows messages through the mounted toast system", () => {
    useToast().toast({ title: "Message sent", description: "We'll reply soon." });
    expect(sonner.success).toHaveBeenCalledWith("Message sent", {
      description: "We'll reply soon.",
    });
  });

  it("shows destructive messages as errors", () => {
    useToast().toast({ title: "Could not send", variant: "destructive" });
    expect(sonner.error).toHaveBeenCalledWith("Could not send", undefined);
  });
});
