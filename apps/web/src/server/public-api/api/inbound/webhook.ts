import { createRoute, z } from "@hono/zod-openapi";
import { PublicAPIApp } from "~/server/public-api/hono";
import { EmailForwardingService } from "~/server/service/email-forwarding-service";
import { WebhookService } from "~/server/service/webhook-service";
import { logger } from "~/server/logger/log";

// Schema for SES webhook payload (simplified version)
const sesWebhookSchema = z.object({
  Type: z.string(),
  Message: z.string(),
});

const route = createRoute({
  method: "post",
  path: "/v1/inbound/webhook",
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: sesWebhookSchema,
        },
      },
    },
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({ success: z.boolean() }),
        },
      },
      description: "Webhook processed successfully",
    },
  },
});

function inboundWebhook(app: PublicAPIApp) {
  app.openapi(route, async (c) => {
    try {
      const body = c.req.valid("json");

      // Handle SNS subscription confirmation
      if (body.Type === "SubscriptionConfirmation") {
        logger.info("SNS subscription confirmation received");
        return c.json({ success: true });
      }

      // Parse the SES message
      if (body.Type === "Notification") {
        const message = JSON.parse(body.Message);

        // Extract email data from SES notification
        const mail = message.mail;
        const receipt = message.receipt;

        // Get the destination email (should be our forwarding address)
        const destination = receipt.recipients[0];
        if (!destination) {
          logger.warn("No destination found in SES webhook");
          return c.json({ success: false });
        }

        // Extract email content
        const emailData = {
          messageId: mail.messageId,
          from: mail.commonHeaders.from[0],
          to: mail.commonHeaders.to || [],
          cc: mail.commonHeaders.cc || [],
          bcc: mail.commonHeaders.bcc || [],
          subject: mail.commonHeaders.subject,
          textContent: message.content?.textPart?.data,
          htmlContent: message.content?.htmlPart?.data,
          headers: mail.commonHeaders,
        };

        logger.info(
          {
            messageId: emailData.messageId,
            destination,
            from: emailData.from,
            subject: emailData.subject,
          },
          "Processing inbound email"
        );

        // Process the email
        const result = await EmailForwardingService.processInboundEmail(
          destination,
          emailData
        );

        if (result && typeof result === 'object' && 'inboundEmail' in result) {
          const { inboundEmail, webhookPayload, forwarding } = result;

          // Deliver webhook asynchronously
          WebhookService.deliverWebhook(
            inboundEmail.id,
            forwarding.webhookUrl,
            webhookPayload,
            forwarding.webhookSecret || undefined
          ).catch((error) => {
            logger.error(
              { error, inboundEmailId: inboundEmail.id },
              "Webhook delivery failed"
            );
          });

          logger.info(
            { inboundEmailId: inboundEmail.id },
            "Inbound email processed successfully"
          );
        }
      }

      return c.json({ success: true });
    } catch (error) {
      logger.error({ error }, "Failed to process inbound webhook");
      return c.json({ success: false }, 500);
    }
  });
}

export default inboundWebhook;