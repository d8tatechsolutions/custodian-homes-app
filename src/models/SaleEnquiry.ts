import mongoose, { type InferSchemaType, model, Schema } from "mongoose";

/**
 * A buyer's enquiry on an owner's sale listing. It reaches the owner through
 * the platform (the owner's contact details are never shown). When it came
 * through the approved broker's share link, `brokerUserId` credits that
 * broker, who also sees it.
 */
const saleEnquirySchema = new Schema(
  {
    saleListingId: { type: String, required: true, trim: true },
    ownerId: { type: String, required: true, trim: true },
    brokerUserId: { type: String, trim: true, default: "" },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    phone: { type: String, required: true, trim: true, maxlength: 32 },
    email: { type: String, trim: true, lowercase: true, maxlength: 200, default: "" },
    message: { type: String, trim: true, maxlength: 2000, default: "" },
    status: { type: String, enum: ["new", "contacted", "closed"], default: "new" },
  },
  { timestamps: true },
);

saleEnquirySchema.index({ ownerId: 1, createdAt: -1 });
saleEnquirySchema.index({ brokerUserId: 1, createdAt: -1 });
saleEnquirySchema.index({ saleListingId: 1, createdAt: -1 });

export type SaleEnquiryDocument = InferSchemaType<typeof saleEnquirySchema>;

export const SaleEnquiry =
  mongoose.models.SaleEnquiry || model<SaleEnquiryDocument>("SaleEnquiry", saleEnquirySchema);
