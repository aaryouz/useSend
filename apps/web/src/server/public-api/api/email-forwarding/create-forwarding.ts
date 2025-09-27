import { createRoute, z } from "@hono/zod-openapi";
import { PublicAPIApp } from "~/server/public-api/hono";
import { db } from "~/server/db";
import { UnsendApiError } from "~/server/public-api/api-error";
import { EmailForwardingService } from "~/server/service/email-forwarding-service";
import {
  createEmailForwardingSchema,
  emailForwardingResponseSchema,
} from "../../schemas/email-forwarding-schema";

const route = createRoute({
  method: "post",
  path: "/v1/email-forwarding",
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: createEmailForwardingSchema,
        },
      },
    },
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: emailForwardingResponseSchema,
        },
      },
      description: "Email forwarding rule created successfully",
    },
  },
});

function createForwarding(app: PublicAPIApp) {
  app.openapi(route, async (c) => {
    const team = c.var.team;
    const data = c.req.valid("json");

    // Check if source email already exists for this team
    const existing = await db.emailForwarding.findFirst({
      where: {
        teamId: team.id,
        sourceEmail: data.sourceEmail,
      },
    });

    if (existing) {
      throw new UnsendApiError({
        code: "BAD_REQUEST",
        message: "Email forwarding rule already exists for this source email",
      });
    }

    // Generate unique forwarding email address
    let forwardToEmail: string;
    let isUnique = false;
    let attempts = 0;

    while (!isUnique && attempts < 10) {
      forwardToEmail = EmailForwardingService.generateForwardingEmail();
      const existingForward = await db.emailForwarding.findUnique({
        where: { forwardToEmail },
      });
      if (!existingForward) {
        isUnique = true;
      }
      attempts++;
    }

    if (!isUnique) {
      throw new UnsendApiError({
        code: "INTERNAL_SERVER_ERROR",
        message: "Failed to generate unique forwarding email address",
      });
    }

    // Create the forwarding rule
    const forwarding = await db.emailForwarding.create({
      data: {
        teamId: team.id,
        name: data.name,
        sourceEmail: data.sourceEmail,
        forwardToEmail: forwardToEmail!,
        webhookUrl: data.webhookUrl,
        webhookSecret: data.webhookSecret,
        retryAttempts: data.retryAttempts,
      },
    });

    return c.json({
      id: forwarding.id,
      name: forwarding.name,
      sourceEmail: forwarding.sourceEmail,
      forwardToEmail: forwarding.forwardToEmail,
      webhookUrl: forwarding.webhookUrl,
      isActive: forwarding.isActive,
      retryAttempts: forwarding.retryAttempts,
      createdAt: forwarding.createdAt.toISOString(),
      updatedAt: forwarding.updatedAt.toISOString(),
    });
  });
}

export default createForwarding;