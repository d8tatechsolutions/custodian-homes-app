/**
 * Fields left out of every property sent to the public or to tenants: who owns or
 * created it, and internal bookkeeping (duplicate-detection hash, merge target,
 * lifecycle, soft delete), and staff ids that older records may still hold. One
 * list for every public response so they can't drift.
 */
export const PUBLIC_PROPERTY_FIELDS =
  "-ownerId -createdById -caretakerIds -custodianIds -identityHash -canonicalId -lifecycleState -deletedAt -listingCheck -billing -__v";
