import { createRoute, z } from "@hono/zod-openapi";
import { PublicAPIApp } from "~/server/public-api/hono";
import { db } from "~/server/db";
import { emailForwardingResponseSchema } from "../../schemas/email-forwarding-schema";

const route = createRoute({
  method: "get",
  path: "/v1/email-forwarding",
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            data: z.array(emailForwardingResponseSchema),
            total: z.number(),
          }),
        },
      },
      description: "List email forwarding rules",
    },
  },
});

function listForwarding(app: PublicAPIApp) {
  app.openapi(route, async (c) => {
    const team = c.var.team;

    const forwardings = await db.emailForwarding.findMany({
      where: { teamId: team.id },
      orderBy: { createdAt: "desc" },
    });

    const data = forwardings.map((forwarding) => ({
      id: forwarding.id,
      name: forwarding.name,
      sourceEmail: forwarding.sourceEmail,
      forwardToEmail: forwarding.forwardToEmail,
      webhookUrl: forwarding.webhookUrl,
      isActive: forwarding.isActive,
      retryAttempts: forwarding.retryAttempts,
      createdAt: forwarding.createdAt.toISOString(),
      updatedAt: forwarding.updatedAt.toISOString(),
    }));

    return c.json({
      data,
      total: data.length,
    });
  });
}

export default listForwarding;