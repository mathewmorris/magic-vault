import { randomBytes } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { createTRPCRouter, protectedProcedure } from "~/server/api/trpc";
import { githubConfigFor } from "~/server/judgeCall/config";
import { createIssue, issueStatus } from "~/server/judgeCall/github";
import { ISSUE_LABELS, issueBody, issueTitle } from "~/server/judgeCall/issue";
import { JUDGE_CALL_LIMITS, canFileToday, rateLimitMessage, siteLimitMessage } from "~/server/judgeCall/limits";
import { siteUrl } from "~/server/linkPreview/siteUrl";
import { answerQuestion } from "~/server/judgeCall/ask/answer";
import { ASK_LIMITS, takeAskSlot } from "~/server/judgeCall/ask/askLimits";
import { usesEdhrecStandIn } from "~/server/edhrec/standIn";
import { synergyFor } from "~/server/judgeCall/ask/edhrec";
import { findCards } from "~/server/judgeCall/ask/findCards";
import { combosWith } from "~/server/judgeCall/ask/spellbook";
import { askRulings } from "~/server/judgeCall/ask/rulings";
import { isFeatureEnabled } from "~/utils/featureFlags";

const HOUR = 60 * 60 * 1000;
// How stale a report's GitHub status can get before "mine" checks it again.
const STATUS_TTL = 15 * 60 * 1000;
const STATUS_CHECKS_PER_CALL = 5;

const sendInput = z.object({
  whatHappened: z.string().trim().min(1).max(JUDGE_CALL_LIMITS.textMax),
  expected: z.string().trim().max(JUDGE_CALL_LIMITS.textMax),
  pageUrl: z
    .string()
    .max(JUDGE_CALL_LIMITS.urlMax)
    .url()
    .refine((url) => /^https?:\/\//.test(url), "pageUrl must be http or https"),
  userAgent: z.string().max(1000).optional(),
  viewport: z.string().max(50).optional(),
  screenshot: z
    .string()
    .max(JUDGE_CALL_LIMITS.screenshotMax)
    .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/, "screenshot must be a JPEG data URL")
    .optional(),
});

export const judgeCallRouter = createTRPCRouter({
  // Ask the judge about cards, synergies and combos. Answers come from our
  // card data, Commander Spellbook and EDHREC. Never files anything.
  ask: protectedProcedure
    .input(z.object({ question: z.string().trim().min(1).max(ASK_LIMITS.questionMax) }))
    .mutation(async ({ ctx, input }) => {
      if (!isFeatureEnabled("judgeAsk")) throw new TRPCError({ code: "NOT_FOUND" });
      const limited = takeAskSlot(ctx.session.user.id);
      if (limited) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: limited });
      return answerQuestion(input.question, {
        findCards: (question) => findCards(ctx.prisma, question),
        rulingsFor: (card) => askRulings(ctx.prisma, card),
        combosWith: (names) => combosWith(names),
        synergyFor: (name, opts) => synergyFor(name, { ...opts, standIn: usesEdhrecStandIn(ctx.host) }),
      });
    }),

  // File a report: saved here, and as a GitHub issue when a token is set.
  send: protectedProcedure.input(sendInput).mutation(async ({ ctx, input }) => {
    const userId = ctx.session.user.id;
    const now = Date.now();
    const [lastHour, lastDay] = await Promise.all([
      ctx.prisma.judgeCall.count({ where: { userId, createdAt: { gte: new Date(now - HOUR) } } }),
      ctx.prisma.judgeCall.count({ where: { userId, createdAt: { gte: new Date(now - 24 * HOUR) } } }),
    ]);
    const limited = rateLimitMessage({ lastHour, lastDay });
    if (limited) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: limited });
    const dayStart = new Date(now - 24 * HOUR);
    const siteLimited = siteLimitMessage(
      await ctx.prisma.judgeCall.count({ where: { createdAt: { gte: dayStart } } }),
    );
    if (siteLimited) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: siteLimited });

    const report = await ctx.prisma.judgeCall.create({
      data: {
        userId,
        whatHappened: input.whatHappened,
        expected: input.expected,
        pageUrl: input.pageUrl,
        userAgent: input.userAgent,
        viewport: input.viewport,
        screenshot: input.screenshot,
        screenshotKey: input.screenshot ? randomBytes(18).toString("base64url") : null,
      },
    });

    const config = githubConfigFor(userId);
    if (!config) return { id: report.id, filed: false as const, issueNumber: null, issueUrl: null };
    const filedToday = await ctx.prisma.judgeCall.count({
      where: { createdAt: { gte: dayStart }, issueNumber: { not: null } },
    });
    if (!canFileToday(filedToday)) {
      // Saved, not filed: triage can still find it in the database.
      console.warn("Judge Call: daily issue cap reached, saved without filing", report.id);
      return { id: report.id, filed: false as const, issueNumber: null, issueUrl: null };
    }

    const screenshotUrl = report.screenshotKey
      ? new URL(
          `/api/judge-call/screenshot/${report.id}?key=${report.screenshotKey}`,
          siteUrl(),
        ).toString()
      : null;
    try {
      const issue = await createIssue(config, {
        title: issueTitle(report.whatHappened),
        body: issueBody(report, { id: userId, name: ctx.session.user.name }, screenshotUrl),
        labels: ISSUE_LABELS,
      });
      await ctx.prisma.judgeCall.update({
        where: { id: report.id },
        data: { issueNumber: issue.number, issueUrl: issue.url, statusCheckedAt: new Date() },
      });
      return { id: report.id, filed: true as const, issueNumber: issue.number, issueUrl: issue.url };
    } catch (error) {
      // The report is saved either way; triage can still find it in the database.
      console.error("Judge Call: couldn't file the GitHub issue", report.id, error);
      return { id: report.id, filed: false as const, issueNumber: null, issueUrl: null };
    }
  }),

  // The signed-in user's recent reports, with fixed ones flagged.
  mine: protectedProcedure.query(async ({ ctx }) => {
    const userId = ctx.session.user.id;
    const select = {
      id: true,
      createdAt: true,
      whatHappened: true,
      status: true,
      issueNumber: true,
      issueUrl: true,
      statusCheckedAt: true,
      fixedAt: true,
      fixedSeenAt: true,
    } as const;
    let reports = await ctx.prisma.judgeCall.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 10,
      select,
    });

    const config = githubConfigFor(userId);
    const stale = config
      ? reports
          .filter(
            (r) =>
              r.status === "open" &&
              r.issueNumber !== null &&
              (!r.statusCheckedAt || Date.now() - r.statusCheckedAt.getTime() > STATUS_TTL),
          )
          .slice(0, STATUS_CHECKS_PER_CALL)
      : [];
    if (config && stale.length > 0) {
      const updated = await Promise.all(
        stale.map(async (r) => {
          try {
            const { status, closedAt } = await issueStatus(config, r.issueNumber!);
            return ctx.prisma.judgeCall.update({
              where: { id: r.id },
              data: {
                status,
                statusCheckedAt: new Date(),
                fixedAt: status === "fixed" ? closedAt : null,
              },
              select,
            });
          } catch {
            return r;
          }
        }),
      );
      const byId = new Map(updated.map((r) => [r.id, r]));
      reports = reports.map((r) => byId.get(r.id) ?? r);
    }

    return reports.map(({ statusCheckedAt: _checked, ...r }) => ({
      ...r,
      whatHappened: r.whatHappened.length > 140 ? `${r.whatHappened.slice(0, 139)}…` : r.whatHappened,
      fixedUnseen: r.status === "fixed" && !r.fixedSeenAt,
    }));
  }),

  // The reporter has seen their "fixed" notes.
  markFixedSeen: protectedProcedure.mutation(async ({ ctx }) => {
    const result = await ctx.prisma.judgeCall.updateMany({
      where: { userId: ctx.session.user.id, status: "fixed", fixedSeenAt: null },
      data: { fixedSeenAt: new Date() },
    });
    return { count: result.count };
  }),
});
