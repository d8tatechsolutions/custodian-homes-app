"use client";

import { Suspense } from "react";
import { CrmApp } from "@/components/crm/CrmApp";

/** The developer sales system (CRM, decision 2026-12-10); the path picks the screen. */
export default function CrmPage() {
  return (
    <Suspense>
      <CrmApp account="caretaker" />
    </Suspense>
  );
}
