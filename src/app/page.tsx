import Dashboard from "~/components/home/Dashboard";
import Landing from "~/components/home/Landing";
import { getServerAuthSession } from "~/server/auth";
import { prisma } from "~/server/db";
import { getCardCount, getFeaturedCards } from "~/server/featuredCards";
import { unstable_cache } from "next/cache";

// The landing page is the most hit page (bots too), and its picks and count
// barely change, so read them from the database at most once an hour.
// A failed read throws inside the cache, so it isn't kept for the hour.
const cachedLandingData = unstable_cache(
  async () => {
    const [featuredCards, cardCount] = await Promise.all([getFeaturedCards(prisma), getCardCount(prisma)]);
    if (cardCount === null || featuredCards.length === 0) throw new Error("Landing data not read");
    return [featuredCards, cardCount] as const;
  },
  ["landing-featured-cards"],
  { revalidate: 3600 },
);

async function landingData() {
  try {
    return await cachedLandingData();
  } catch {
    return await Promise.all([getFeaturedCards(prisma), getCardCount(prisma)]);
  }
}

export default async function Home() {
  const session = await getServerAuthSession();

  if (session) {
    return <Dashboard name={session.user.name} />;
  }

  const [featuredCards, cardCount] = await landingData();

  return <Landing featuredCards={featuredCards} cardCount={cardCount} />;
}
