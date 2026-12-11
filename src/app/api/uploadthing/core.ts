import { createUploadthing, type FileRouter } from "uploadthing/next";
import { UploadThingError } from "uploadthing/server";
import { authenticateSession } from "@/lib/auth-scope";
import { isBrokerBidsEnabled, isTasksV2Enabled } from "@/lib/feature-flags";
import { connectToDatabase } from "@/lib/mongoose";
import { uploadRejection } from "@/lib/upload-rules";
import { User } from "@/models/User";

const f = createUploadthing();

/** Who may upload property photos: the people who add and edit homes. */
const PROPERTY_UPLOAD_ROLES = new Set(["admin", "custodian", "caretaker", "system-admin"]);
const TASK_UPLOAD_ROLES = new Set(["admin", "custodian", "caretaker", "system-admin"]);

export const ourFileRouter = {
  propertyImages: f({
    image: { maxFileSize: "4MB", maxFileCount: 8, acl: "public-read" },
  })
    .middleware(async ({ req, files }) => {
      const auth = await authenticateSession(req);
      if (!auth) {
        throw new UploadThingError({ code: "FORBIDDEN", message: "Unauthorized" });
      }
      const rejected = uploadRejection(files, { allowPdf: false });
      if (rejected) throw new UploadThingError({ code: "BAD_REQUEST", message: rejected });
      // Re-verify against the database: the JWT alone would let a deactivated
      // account keep uploading until its 7-day token expires.
      await connectToDatabase();
      const user = await User.findById(auth.userId).select("isActive role").lean();
      if (!user?.isActive || !PROPERTY_UPLOAD_ROLES.has(String(user.role))) {
        throw new UploadThingError({ code: "FORBIDDEN", message: "Unauthorized" });
      }
      return {
        uploadedBy: auth.userId,
        role: user.role ?? auth.role,
        // Stable public prefix for the files this endpoint returns
        fileUrlPrefix: "https://utfs.io/f",
      };
    })
    .onUploadComplete(async ({ file, metadata }) => {
      return {
        uploadedBy: metadata.uploadedBy,
        role: metadata.role,
        fileUrlPrefix: metadata.fileUrlPrefix,
        ufsUrl: file.ufsUrl,
      };
    }),

  /**
   * Task photos and documents (quotes, receipts). Staff only, flag-gated.
   * Stored with unguessable links (UploadThing's free plan has no private
   * files); links are only ever shown inside the app to people who may see
   * the task.
   */
  taskMedia: f({
    image: { maxFileSize: "4MB", maxFileCount: 3 },
    pdf: { maxFileSize: "8MB", maxFileCount: 3 },
  })
    .middleware(async ({ req, files }) => {
      if (!isTasksV2Enabled())
        throw new UploadThingError({ code: "NOT_FOUND", message: "Not available" });
      const auth = await authenticateSession(req);
      if (!auth) throw new UploadThingError({ code: "FORBIDDEN", message: "Unauthorized" });
      const rejected = uploadRejection(files, { allowPdf: true });
      if (rejected) throw new UploadThingError({ code: "BAD_REQUEST", message: rejected });
      await connectToDatabase();
      const user = await User.findById(auth.userId).select("isActive role").lean();
      if (!user?.isActive || !TASK_UPLOAD_ROLES.has(String(user.role))) {
        throw new UploadThingError({ code: "FORBIDDEN", message: "Unauthorized" });
      }
      return { uploadedBy: auth.userId };
    })
    .onUploadComplete(async ({ file, metadata }) => ({
      uploadedBy: metadata.uploadedBy,
      ufsUrl: file.ufsUrl,
      key: file.key,
      name: file.name,
    })),

  /** A tenant's photos of a problem in their home (approved 2026-12-11). */
  complaintPhotos: f({
    image: { maxFileSize: "4MB", maxFileCount: 3 },
  })
    .middleware(async ({ req, files }) => {
      const auth = await authenticateSession(req);
      if (auth?.role !== "tenant")
        throw new UploadThingError({ code: "FORBIDDEN", message: "Unauthorized" });
      const rejected = uploadRejection(files, { allowPdf: false });
      if (rejected) throw new UploadThingError({ code: "BAD_REQUEST", message: rejected });
      return { uploadedBy: auth.userId };
    })
    .onUploadComplete(async ({ file, metadata }) => ({
      uploadedBy: metadata.uploadedBy,
      ufsUrl: file.ufsUrl,
      key: file.key,
      name: file.name,
    })),

  /** Photos and the owner's mandate letter for a broker's own listing. Brokers only, flag-gated. */
  brokerListingMedia: f({
    image: { maxFileSize: "4MB", maxFileCount: 10 },
    pdf: { maxFileSize: "8MB", maxFileCount: 1 },
  })
    .middleware(async ({ req, files }) => {
      if (!isBrokerBidsEnabled())
        throw new UploadThingError({ code: "NOT_FOUND", message: "Not available" });
      const auth = await authenticateSession(req);
      if (!auth) throw new UploadThingError({ code: "FORBIDDEN", message: "Unauthorized" });
      const rejected = uploadRejection(files, { allowPdf: true });
      if (rejected) throw new UploadThingError({ code: "BAD_REQUEST", message: rejected });
      await connectToDatabase();
      const user = await User.findById(auth.userId).select("isActive role").lean();
      if (!user?.isActive || user.role !== "broker")
        throw new UploadThingError({ code: "FORBIDDEN", message: "Unauthorized" });
      return { uploadedBy: auth.userId };
    })
    .onUploadComplete(async ({ file, metadata }) => ({
      uploadedBy: metadata.uploadedBy,
      ufsUrl: file.ufsUrl,
      key: file.key,
      name: file.name,
    })),

  /**
   * Documents an owner, property manager or developer sends to be verified
   * (decision 2026-12-03): photos or PDFs, owner accounts only. Stored with
   * hard-to-guess links and shown only to the account and Custodian Homes.
   */
  verificationDocs: f({
    image: { maxFileSize: "4MB", maxFileCount: 4 },
    pdf: { maxFileSize: "8MB", maxFileCount: 4 },
  })
    .middleware(async ({ req, files }) => {
      const auth = await authenticateSession(req);
      if (!auth) throw new UploadThingError({ code: "FORBIDDEN", message: "Unauthorized" });
      const rejected = uploadRejection(files, { allowPdf: true });
      if (rejected) throw new UploadThingError({ code: "BAD_REQUEST", message: rejected });
      await connectToDatabase();
      const user = await User.findById(auth.userId).select("isActive role").lean();
      if (!user?.isActive || user.role !== "admin")
        throw new UploadThingError({ code: "FORBIDDEN", message: "Unauthorized" });
      return { uploadedBy: auth.userId };
    })
    .onUploadComplete(async ({ file, metadata }) => ({
      uploadedBy: metadata.uploadedBy,
      ufsUrl: file.ufsUrl,
      key: file.key,
      name: file.name,
    })),

  /** Photos of damage for deposit deductions (decision DEP-2): owner accounts only. */
  depositEvidence: f({
    image: { maxFileSize: "4MB", maxFileCount: 6 },
  })
    .middleware(async ({ req, files }) => {
      const auth = await authenticateSession(req);
      if (!auth) throw new UploadThingError({ code: "FORBIDDEN", message: "Unauthorized" });
      const rejected = uploadRejection(files, { allowPdf: false });
      if (rejected) throw new UploadThingError({ code: "BAD_REQUEST", message: rejected });
      await connectToDatabase();
      const user = await User.findById(auth.userId).select("isActive role").lean();
      if (!user?.isActive || (user.role !== "admin" && user.role !== "system-admin"))
        throw new UploadThingError({ code: "FORBIDDEN", message: "Unauthorized" });
      return { uploadedBy: auth.userId };
    })
    .onUploadComplete(async ({ file, metadata }) => ({
      uploadedBy: metadata.uploadedBy,
      ufsUrl: file.ufsUrl,
      key: file.key,
      name: file.name,
    })),

  /** The logo on PDF invoices and receipts (INV-9): owner accounts, PNG or JPEG only. */
  invoiceLogo: f({
    image: { maxFileSize: "2MB", maxFileCount: 1 },
  })
    .middleware(async ({ req, files }) => {
      const auth = await authenticateSession(req);
      if (!auth) throw new UploadThingError({ code: "FORBIDDEN", message: "Unauthorized" });
      const rejected = uploadRejection(files, { allowPdf: false });
      if (rejected) throw new UploadThingError({ code: "BAD_REQUEST", message: rejected });
      // The PDF library reads PNG and JPEG only.
      if (files.some((file) => file.type !== "image/png" && file.type !== "image/jpeg")) {
        throw new UploadThingError({ code: "BAD_REQUEST", message: "Use a PNG or JPEG logo" });
      }
      await connectToDatabase();
      const user = await User.findById(auth.userId).select("isActive role").lean();
      if (!user?.isActive || user.role !== "admin")
        throw new UploadThingError({ code: "FORBIDDEN", message: "Unauthorized" });
      return { uploadedBy: auth.userId };
    })
    .onUploadComplete(async ({ file, metadata }) => ({
      uploadedBy: metadata.uploadedBy,
      ufsUrl: file.ufsUrl,
      key: file.key,
      name: file.name,
    })),

  /**
   * Sale documents and aftercare photos (CRM, decision 2026-12-10): IDs, PIN
   * certificates, signed letters and agreements, snag and defect photos. The
   * developer, their sales staff and buyers with a booking. Stored with
   * hard-to-guess links and shown only to the sale's people.
   */
  salesDocs: f({
    image: { maxFileSize: "4MB", maxFileCount: 8 },
    pdf: { maxFileSize: "8MB", maxFileCount: 4 },
  })
    .middleware(async ({ req, files }) => {
      const auth = await authenticateSession(req);
      if (!auth) throw new UploadThingError({ code: "FORBIDDEN", message: "Unauthorized" });
      const rejected = uploadRejection(files, { allowPdf: true });
      if (rejected) throw new UploadThingError({ code: "BAD_REQUEST", message: rejected });
      const { mayUploadSalesDocs } = await import("@/lib/crm/buyer");
      if (!(await mayUploadSalesDocs(auth.userId)))
        throw new UploadThingError({ code: "FORBIDDEN", message: "Unauthorized" });
      return { uploadedBy: auth.userId };
    })
    .onUploadComplete(async ({ file, metadata }) => ({
      uploadedBy: metadata.uploadedBy,
      ufsUrl: file.ufsUrl,
      key: file.key,
      name: file.name,
    })),
} satisfies FileRouter;

export type OurFileRouter = typeof ourFileRouter;
