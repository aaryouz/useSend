import { z } from "zod";

export const createEmailForwardingSchema = z.object({
  name: z.string().min(1, "Name is required").max(100, "Name too long"),
  sourceEmail: z.string().email("Invalid source email address"),
  webhookUrl: z.string().url("Invalid webhook URL"),
  webhookSecret: z.string().optional(),
  retryAttempts: z.number().min(1).max(10).default(3),
});

export const updateEmailForwardingSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  webhookUrl: z.string().url().optional(),
  webhookSecret: z.string().optional(),
  retryAttempts: z.number().min(1).max(10).optional(),
  isActive: z.boolean().optional(),
});

export const emailForwardingResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  sourceEmail: z.string(),
  forwardToEmail: z.string(),
  webhookUrl: z.string(),
  isActive: z.boolean(),
  retryAttempts: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const inboundEmailResponseSchema = z.object({
  id: z.string(),
  messageId: z.string(),
  from: z.string(),
  to: z.array(z.string()),
  cc: z.array(z.string()),
  bcc: z.array(z.string()),
  subject: z.string(),
  status: z.enum(["RECEIVED", "PROCESSING", "WEBHOOK_PENDING", "DELIVERED", "FAILED"]),
  webhookDelivered: z.boolean(),
  webhookAttempts: z.number(),
  receivedAt: z.string(),
  processedAt: z.string().nullable(),
});

export type CreateEmailForwardingRequest = z.infer<typeof createEmailForwardingSchema>;
export type UpdateEmailForwardingRequest = z.infer<typeof updateEmailForwardingSchema>;
export type EmailForwardingResponse = z.infer<typeof emailForwardingResponseSchema>;
export type InboundEmailResponse = z.infer<typeof inboundEmailResponseSchema>;