/**
 * Spread onto inputs where people type card names or search queries.
 * Keeps phone keyboards (iPhone especially) from spell-checking,
 * autocorrecting or capitalizing card names like "Llanowar Elves" or "goblin".
 */
export const searchInputProps = {
  spellCheck: false,
  autoCorrect: "off",
  autoCapitalize: "off",
  autoComplete: "off",
} as const;
