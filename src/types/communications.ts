import type {
  AnnouncementAudience,
  ComplaintCategory,
  ComplaintPriority,
  ComplaintStatus,
  DocumentCategory,
  DocumentScope,
  MessageSenderRole,
  TaskPriority,
  TaskStatus,
} from "@/lib/domain-enums";

/**
 * Serialized complaint from `/api/v1/complaints`. `property` is the denormalized
 * property title the tenant pages render; `unitName` is the denormalized unit
 * name ("" when the complaint is property-level); dates arrive as ISO strings
 * via JSON.
 */
export interface Complaint {
  _id: string;
  tenantId: string;
  propertyId: string;
  ownerId: string;
  unitId: string;
  subject: string;
  category: ComplaintCategory;
  message: string;
  status: ComplaintStatus;
  priority: ComplaintPriority;
  photos?: string[];
  resolution?: string;
  updatedById?: string;
  updatedByRole?: string;
  property: string;
  unitName: string;
  createdAt?: string;
  updatedAt?: string;
}

/** Serialized task from `/api/v1/tasks`. */
export interface Task {
  _id: string;
  title: string;
  propertyId: string;
  property: string;
  priority: TaskPriority;
  status: TaskStatus;
  assignedTo?: string;
  assignedToName?: string;
  createdBy: string;
  createdByRole: string;
  createdByName?: string;
  dueDate: string;
  completedAt?: string;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

/** Serialized chat message from `/api/v1/chat/threads/[id]/messages`. */
export interface ChatMessage {
  _id: string;
  threadId: string;
  senderUserId: string;
  senderRole: MessageSenderRole;
  sender: "me" | "them";
  text: string;
  at: string;
  createdAt?: string;
}

/** Lifecycle of an approved DM thread (absent on legacy in-property threads). */
export type ChatThreadStatus = "active" | "approved" | "pending" | "declined" | "cancelled";

/** Serialized chat thread list item (summary fields only; no message history). */
export interface ChatThread {
  _id: string;
  tenantId: string;
  propertyId: string;
  ownerId: string;
  agentUserId: string;
  agentRole: "owner" | "caretaker";
  contact: string;
  role: string;
  property: string;
  lastAt: string;
  lastMessageText: string;
  unread: number;
  status?: ChatThreadStatus;
  requestId?: string;
}

/**
 * Serialized cross-property conversation request from `/api/v1/chat/requests`.
 * `requesterName`/`propertyTitle` are display fields resolved by the API.
 */
export interface ChatRequest {
  _id: string;
  requesterId: string;
  recipientId: string;
  pairKey: string;
  propertyId: string;
  status: "pending" | "approved" | "declined" | "cancelled";
  decidedById?: string;
  decidedAt?: string;
  threadId?: string;
  requesterName?: string;
  propertyTitle?: string;
  createdAt?: string;
  updatedAt?: string;
}

/** Serialized announcement from `/api/v1/announcements`. */
export interface Announcement {
  _id: string;
  title: string;
  body: string;
  authorId: string;
  authorName: string;
  author: string;
  ownerId: string;
  propertyId: string;
  property: string;
  pinned: boolean;
  audience: AnnouncementAudience;
  createdAt?: string;
  updatedAt?: string;
}

/** Serialized document metadata row from `/api/v1/documents`. */
export interface DashboardDocument {
  _id: string;
  name: string;
  category: DocumentCategory;
  scope: DocumentScope;
  propertyId: string;
  tenantId: string;
  ownerId: string;
  uploadedById: string;
  uploadedByName: string;
  uploadedBy: string;
  size: string;
  uploadedAt: string;
  property: string;
  createdAt?: string;
  updatedAt?: string;
}
