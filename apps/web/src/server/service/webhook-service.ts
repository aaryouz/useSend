import { db } from "../db";
import { logger } from "../logger/log";
import { createHmac } from "crypto";
import type { EmailWebhookPayload } from "./email-forwarding-service";

export class WebhookService {
  private static readonly WEBHOOK_TIMEOUT = 30000; // 30 seconds
  private static readonly MAX_RETRIES = 3;
  private static readonly RETRY_DELAYS = [1000, 2000, 4000]; // Exponential backoff

  /**
   * Deliver webhook payload to user's URL with retry logic
   */
  static async deliverWebhook(
    inboundEmailId: string,
    webhookUrl: string,
    payload: EmailWebhookPayload,
    webhookSecret?: string
  ): Promise<boolean> {
    let attempt = 0;

    while (attempt < this.MAX_RETRIES) {
      attempt++;

      try {
        const result = await this.sendWebhookRequest(
          webhookUrl,
          payload,
          webhookSecret,
          attempt
        );

        // Log the attempt
        await db.webhookLog.create({
          data: {
            inboundEmailId,
            attempt,
            httpStatus: result.status,
            responseBody: result.responseBody,
            errorMessage: result.error,
          },
        });

        if (result.success) {
          // Mark as delivered
          await db.inboundEmail.update({
            where: { id: inboundEmailId },
            data: {
              status: "DELIVERED",
              webhookDelivered: true,
              webhookAttempts: attempt,
            },
          });

          logger.info(
            {
              inboundEmailId,
              attempt,
              httpStatus: result.status,
            },
            "Webhook delivered successfully"
          );

          return true;
        }

        // If this was the last attempt, mark as failed
        if (attempt === this.MAX_RETRIES) {
          await db.inboundEmail.update({
            where: { id: inboundEmailId },
            data: {
              status: "FAILED",
              webhookAttempts: attempt,
              lastWebhookError: result.error || `HTTP ${result.status}`,
            },
          });

          logger.error(
            {
              inboundEmailId,
              totalAttempts: attempt,
              lastError: result.error,
            },
            "Webhook delivery failed after all retries"
          );

          return false;
        }

        // Wait before retry
        if (attempt < this.MAX_RETRIES) {
          const delay = this.RETRY_DELAYS[attempt - 1] || 4000;
          await new Promise(resolve => setTimeout(resolve, delay));
        }

      } catch (error) {
        logger.error(
          { error, inboundEmailId, attempt },
          "Webhook delivery attempt failed"
        );

        // Log the failed attempt
        await db.webhookLog.create({
          data: {
            inboundEmailId,
            attempt,
            httpStatus: null,
            responseBody: null,
            errorMessage: error instanceof Error ? error.message : String(error),
          },
        });

        if (attempt === this.MAX_RETRIES) {
          await db.inboundEmail.update({
            where: { id: inboundEmailId },
            data: {
              status: "FAILED",
              webhookAttempts: attempt,
              lastWebhookError: error instanceof Error ? error.message : String(error),
            },
          });
          return false;
        }
      }
    }

    return false;
  }

  /**
   * Send individual webhook request
   */
  private static async sendWebhookRequest(
    webhookUrl: string,
    payload: EmailWebhookPayload,
    webhookSecret?: string,
    attempt: number
  ): Promise<{
    success: boolean;
    status?: number;
    responseBody?: string;
    error?: string;
  }> {
    const body = JSON.stringify(payload);
    const headers: HeadersInit = {
      "Content-Type": "application/json",
      "User-Agent": "useSend-Webhooks/1.0",
      "X-Webhook-Attempt": attempt.toString(),
    };

    // Add HMAC signature if secret is provided
    if (webhookSecret) {
      const signature = this.generateSignature(body, webhookSecret);
      headers["X-Webhook-Signature"] = signature;
    }

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), this.WEBHOOK_TIMEOUT);

      const response = await fetch(webhookUrl, {
        method: "POST",
        headers,
        body,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      const responseText = await response.text();
      const isSuccess = response.status >= 200 && response.status < 300;

      return {
        success: isSuccess,
        status: response.status,
        responseBody: responseText.substring(0, 1000), // Limit response body size
        error: isSuccess ? undefined : `HTTP ${response.status}: ${response.statusText}`,
      };

    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        return {
          success: false,
          error: "Request timeout",
        };
      }

      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Generate HMAC signature for webhook verification
   */
  private static generateSignature(payload: string, secret: string): string {
    const hmac = createHmac("sha256", secret);
    hmac.update(payload);
    return `sha256=${hmac.digest("hex")}`;
  }

  /**
   * Verify webhook signature
   */
  static verifySignature(
    payload: string,
    signature: string,
    secret: string
  ): boolean {
    const expectedSignature = this.generateSignature(payload, secret);
    return signature === expectedSignature;
  }
}