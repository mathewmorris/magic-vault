import { type Metadata } from "next";

import { requireSession } from "~/server/requireSession";

export const metadata: Metadata = {
  title: "New deck | Magic Vault",
};

export default async function CreateDeckLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireSession("/deck/create");

  return <>{children}</>;
}
