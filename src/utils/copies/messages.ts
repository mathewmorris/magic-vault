/** What a tap on a deck card says about your copies (issue 206, step 3). Pure, so tests cover the words. */

type Moved = { used: string[]; freed: string[]; elsewhere: string[] };

/** "Elves", "Elves and Burn", "Elves, Burn and 2 more". */
function nameDecks(names: string[]): string {
  if (names.length <= 2) return names.join(" and ");
  return `${names[0]}, ${names[1]} and ${names.length - 2} more`;
}

/** Which copy went in, or why none did. */
export function usedLine(copies: Moved): string {
  if (copies.used.length > 0) return `Used your ${copies.used.join(", ")}.`;
  if (copies.elsewhere.length > 0) return `Your copy is in ${nameDecks(copies.elsewhere)}.`;
  return "You have no free copy, so it's missing.";
}

export function addedMessage(name: string, copies: Moved): string {
  return `Added ${name}. ${usedLine(copies)}`;
}

export function removedMessage(name: string, copies: Moved): string {
  const freed = copies.freed.length > 0 ? ` Your ${copies.freed.join(", ")} is back in your collection.` : "";
  return `Took out ${name}.${freed}`;
}
