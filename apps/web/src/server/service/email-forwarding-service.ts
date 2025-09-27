import { db } from "../db";
import { logger } from "../logger/log";

export interface InboundEmailData {
  messageId: string;
  from: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  textContent?: string;
  htmlContent?: string;
  headers?: Record<string, string>;
}

export interface EmailWebhookPayload {
  id: string;
  timestamp: string;
  eventType: "email.received";
  messageId: string;
  from: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  textContent?: string;
  htmlContent?: string;
  headers: Record<string, string>;
  forwardingRule: {
    id: string;
    name: string;
    sourceEmail: string;
  };
}

export class EmailForwardingService {
  /**
   * Process incoming email and create webhook payload
   */
  static async processInboundEmail(
    forwardToEmail: string,
    emailData: InboundEmailData
  ) {
    try {
      // Find the forwarding rule for this email
      const forwarding = await db.emailForwarding.findUnique({
        where: { forwardToEmail },
        include: { team: true },
      });

      if (!forwarding || !forwarding.isActive) {
        logger.warn(
          { forwardToEmail, messageId: emailData.messageId },
          "No active forwarding rule found for email"
        );
        return null;
      }

      // Check for duplicate processing using messageId
      const existingEmail = await db.inboundEmail.findUnique({
        where: { messageId: emailData.messageId },
      });

      if (existingEmail) {
        logger.info(
          { messageId: emailData.messageId },
          "Email already processed, skipping"
        );
        return existingEmail;
      }

      // Store the inbound email
      const inboundEmail = await db.inboundEmail.create({
        data: {
          forwardingId: forwarding.id,
          messageId: emailData.messageId,
          from: emailData.from,
          to: emailData.to,
          cc: emailData.cc || [],
          bcc: emailData.bcc || [],
          subject: emailData.subject,
          textContent: emailData.textContent,
          htmlContent: emailData.htmlContent,
          status: "PROCESSING",
        },
      });

      logger.info(
        {
          inboundEmailId: inboundEmail.id,
          forwardingId: forwarding.id,
          messageId: emailData.messageId,
        },
        "Inbound email processed and stored"
      );

      // Update status to webhook pending
      await db.inboundEmail.update({
        where: { id: inboundEmail.id },
        data: {
          status: "WEBHOOK_PENDING",
          processedAt: new Date(),
        },
      });

      // Create webhook payload
      const webhookPayload: EmailWebhookPayload = {
        id: inboundEmail.id,
        timestamp: inboundEmail.receivedAt.toISOString(),
        eventType: "email.received",
        messageId: emailData.messageId,
        from: emailData.from,
        to: emailData.to,
        cc: emailData.cc,
        bcc: emailData.bcc,
        subject: emailData.subject,
        textContent: emailData.textContent,
        htmlContent: emailData.htmlContent,
        headers: emailData.headers || {},
        forwardingRule: {
          id: forwarding.id,
          name: forwarding.name,
          sourceEmail: forwarding.sourceEmail,
        },
      };

      return { inboundEmail, webhookPayload, forwarding };
    } catch (error) {
      logger.error(
        { error, messageId: emailData.messageId },
        "Failed to process inbound email"
      );
      throw error;
    }
  }

  /**
   * Generate a unique forwarding email address
   */
  static generateForwardingEmail(): string {
    const randomId = Math.random().toString(36).substring(2, 15) +
                     Math.random().toString(36).substring(2, 15);
    return `${randomId}@inbound.usesend.dev`;
  }
}