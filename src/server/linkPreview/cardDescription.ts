type DescribedCard = { name: string; type_line: string | null; set_name: string | null };

/**
 * A card page's meta description, also shown under the link preview:
 * "Goblin Grenade, Sorcery from Jumpstart 2022. Rules text, legality and printings."
 */
export function cardDescription(card: DescribedCard): string {
  const kind = [card.type_line, card.set_name && `from ${card.set_name}`].filter(Boolean).join(" ");
  return `${card.name}${kind ? `, ${kind}` : ""}. Rules text, legality and printings.`;
}
