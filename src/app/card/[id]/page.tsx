import { TRPCError } from "@trpc/server";
import { type Metadata } from "next";
import { notFound } from "next/navigation";

import CardDetail from "~/components/CardDetail";
import YourCopies from "~/components/YourCopies";
import { appRouter } from "~/server/api/root";
import { createInnerTRPCContext } from "~/server/api/trpc";
import { prisma } from "~/server/db";
import { cardDescription } from "~/server/linkPreview/cardDescription";
import { siteUrl } from "~/server/linkPreview/siteUrl";
import { rulingOracleIds, rulingsFromDb } from "~/server/rulings/cardRulings";

type CardPageProps = { params: Promise<{ id: string }> };

/** Card pages are public, so the server calls the router with no session. */
async function getCard(id: string) {
  const caller = appRouter.createCaller(createInnerTRPCContext({ session: null }));
  try {
    return await caller.card.byId({ id });
  } catch (err) {
    if (err instanceof TRPCError && (err.code === "NOT_FOUND" || err.code === "BAD_REQUEST")) {
      return null;
    }
    throw err;
  }
}

export async function generateMetadata({ params }: CardPageProps): Promise<Metadata> {
  const { id } = await params;
  // Just what the title and link preview need, so it doesn't pay for the
  // printings query. The preview image comes from opengraph-image.tsx.
  const card = await prisma.card.findUnique({
    where: { id },
    select: { name: true, type_line: true, set_name: true },
  });
  if (!card) return { title: "Card not found | Magic Vault" };

  const title = `${card.name} | Magic Vault`;
  const description = cardDescription(card);
  return {
    title,
    description,
    openGraph: {
      type: "website",
      siteName: "Magic Vault",
      url: `/card/${id}`,
      title: card.name,
      description,
    },
    twitter: { card: "summary_large_image", title: card.name, description },
  };
}

export default async function CardPage({ params }: CardPageProps) {
  const { id } = await params;
  const card = await getCard(id);
  if (!card) notFound();

  // Rulings render with the page when the synced table has them. Before the
  // first sync (or if this read fails) the page fetches them from Scryfall.
  const rulings = await rulingsFromDb(prisma, rulingOracleIds(card)).catch((err: unknown) => {
    console.error("Reading rulings failed", err);
    return null;
  });

  // Keyed so moving to another printing starts fresh (front face, rulings list).
  // The share buttons use the same address the link preview names (og:url).
  const shareUrl = new URL(`/card/${card.id}`, siteUrl()).toString();
  return (
    <CardDetail
      key={card.id}
      card={card}
      rulings={rulings}
      shareUrl={shareUrl}
      yourCopies={<YourCopies cardId={card.id} cardName={card.name} />}
    />
  );
}
