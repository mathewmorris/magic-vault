"use client";

import { signOut } from "next-auth/react";

/**
 * On the test-user picker. Previews have no Sign out button (the header says
 * "Select user" instead), so this is the way back to the signed-out pages.
 */
export default function BrowseSignedOut() {
  return (
    <button
      type="button"
      onClick={() => void signOut({ callbackUrl: "/" })}
      className="font-semibold text-pink-600 underline dark:text-pink-400"
    >
      Browse signed out
    </button>
  );
}
