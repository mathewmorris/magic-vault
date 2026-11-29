import { type Metadata } from "next";

export const metadata: Metadata = {
  title: "Deleted decks | Magic Vault",
};

// /decks/layout.tsx already makes sure someone is signed in.
export default function DeletedDecksLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
