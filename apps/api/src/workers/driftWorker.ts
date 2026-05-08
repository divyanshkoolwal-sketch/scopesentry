import { Worker, Job } from "bullmq";
import { getBullMQRedis } from "../utils/redis";
import { getPrisma } from "../utils/prisma";
import { DriftJobData } from "../utils/queues";
import { analyzeDrift, ScopeItemText } from "@scopesentry/nlp";
import { classifyIntent, estimateEffort } from "@scopesentry/nlp";
import { buildQuoteFromEffortEstimate } from "@scopesentry/nlp";
import { IntentCategory, PricingTier } from "@scopesentry/shared";
import { Decimal } from "@prisma/client/runtime/library";

async function getScopeItems(
  prisma: ReturnType<typeof getPrisma>,
  projectId: string
): Promise<ScopeItemText[]> {
  const rows = (await prisma.$queryRaw`
    SELECT si.id, si.kind, si.description
    FROM scope_items si
    JOIN scopes s ON si.scope_id = s.id
    WHERE s.project_id = ${projectId}
    ORDER BY s.version DESC
  `) as Array<{ id: string; kind: string; description: string }>;

  return rows.map((row) => ({
    id: row.id,
    kind: row.kind as ScopeItemText["kind"],
    description: row.description,
  }));
}

export function startDriftWorker(): Worker<DriftJobData> {
  const prisma = getPrisma();

  const worker = new Worker<DriftJobData>(
    "drift",
    async (job: Job<DriftJobData>) => {
      const { projectId, slackMessageTs, channelId, senderUserId, text } = job.data;

      // Load project
      const project = await prisma.project.findUnique({
        where: { id: projectId },
        include: {
          user: true,
          scopes: { orderBy: { version: "desc" }, take: 1 },
        },
      });

      if (!project || project.status !== "ACTIVE") return;

      // Deduplicate: skip if already analyzed
      const existing = await prisma.messageAnalysis.findFirst({
        where: { projectId, slackMessageTs, slackChannelId: channelId },
      });
      if (existing) return;

      // Load scope items (text only — no embeddings needed)
      const scopeItems = await getScopeItems(prisma, projectId);

      // Score drift using Claude — fall back gracefully if API unavailable
      let driftResult: Awaited<ReturnType<typeof analyzeDrift>>;
      try {
        driftResult = await analyzeDrift(text, scopeItems);
      } catch (err) {
        console.warn(`[driftWorker] analyzeDrift failed (API unavailable?), using fallback:`, (err as any)?.message);
        driftResult = { driftScore: 0.3, nearestScopeItemId: scopeItems[0]?.id ?? null, forceExpansion: false };
      }

      // Build project context summary for intent classification
      const scope = project.scopes[0];
      const projectContextSummary = `Project: "${project.title}" for client ${project.clientName}.
Total price: $${(Number(project.totalPriceCents) / 100).toFixed(2)} (${project.pricingTier} tier).
Scope summary: ${scope?.summary || "No scope defined yet."}.`;

      // Classify intent — fall back gracefully if API unavailable
      let classification: Awaited<ReturnType<typeof classifyIntent>>;
      try {
        classification = await classifyIntent(text, projectContextSummary);
      } catch (err) {
        console.warn(`[driftWorker] classifyIntent failed (API unavailable?), using fallback:`, (err as any)?.message);
        classification = { category: IntentCategory.CLARIFICATION, confidence: 0.5, reasoning: "API unavailable" };
      }

      // Determine if drift is triggered
      const isDrift =
        (classification.category === IntentCategory.EXPANSION ||
          classification.category === IntentCategory.MODIFICATION) &&
        classification.confidence > 0.7;

      // Persist analysis
      const analysis = await prisma.messageAnalysis.create({
        data: {
          projectId,
          slackMessageTs,
          slackChannelId: channelId,
          senderSlackUserId: senderUserId,
          rawText: text,
          intentCategory: classification.category as any,
          driftScore: new Decimal(driftResult.driftScore),
          nearestScopeItemId: driftResult.nearestScopeItemId || null,
        },
      });

      if (!isDrift) return;

      // Generate effort estimate + quote via Claude.
      try {
        const scopeSummary = scope?.summary || "No scope defined.";
        const effort = await estimateEffort(text, projectContextSummary, scopeSummary);

        const estimatedHours = scope
          ? parseFloat(scope.estimatedHours.toString())
          : 0;

        const quoteVersion = buildQuoteFromEffortEstimate(
          effort.lineItems,
          {
            id: project.id,
            totalPriceCents: Number(project.totalPriceCents),
            pricingTier: project.pricingTier as PricingTier,
            title: project.title,
            clientName: project.clientName,
            currency: project.currency,
          },
          { estimatedHours },
          effort.overallRationale,
          1
        );

        const quote = await prisma.quote.create({
          data: {
            projectId,
            sourceMessageAnalysisId: analysis.id,
            status: "DRAFT",
          },
        });

        const version = await prisma.quoteVersion.create({
          data: {
            quoteId: quote.id,
            versionNumber: 1,
            lineItemsJson: quoteVersion.lineItemsJson as any,
            subtotalCents: BigInt(quoteVersion.subtotalCents),
            totalCents: BigInt(quoteVersion.totalCents),
            timelineImpactDays: quoteVersion.timelineImpactDays,
            rationale: quoteVersion.rationale,
          },
        });

        await prisma.quote.update({
          where: { id: quote.id },
          data: { currentVersionId: version.id },
        });

        await prisma.messageAnalysis.update({
          where: { id: analysis.id },
          data: { triggeredQuoteId: quote.id },
        });
      } catch (err) {
        console.error(`[driftWorker] Failed to generate quote for analysis ${analysis.id}:`, err);
      }
    },
    {
      connection: getBullMQRedis(),
      concurrency: 5,
    }
  );

  worker.on("failed", (job, err) => {
    console.error(`Drift worker job ${job?.id} failed:`, err);
  });

  return worker;
}
