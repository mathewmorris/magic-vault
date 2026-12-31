import { selectInput } from "~/components/collection/ui";
import { CARD_TYPE_GROUP_LABELS, CARD_TYPE_GROUPS, isCardTypeGroup, type CardTypeGroup } from "~/utils/deck/cardType";

type CardTypeSelectProps = {
  /** The types there are cards of. */
  types: CardTypeGroup[];
  /** Null is "All types". */
  value: CardTypeGroup | null;
  onChange: (type: CardTypeGroup | null) => void;
};

/** Shows only one card type. The deck and collection pages share it. */
export default function CardTypeSelect({ types, value, onChange }: CardTypeSelectProps) {
  // The picked type stays in the list after its last card is taken out.
  const options = CARD_TYPE_GROUPS.filter((group) => types.includes(group) || group === value);
  return (
    <select
      aria-label="Card type"
      className={`${selectInput} w-auto`}
      value={value ?? ""}
      onChange={(e) => onChange(isCardTypeGroup(e.target.value) ? e.target.value : null)}
    >
      <option value="">All types</option>
      {options.map((group) => (
        <option key={group} value={group}>
          {CARD_TYPE_GROUP_LABELS[group]}
        </option>
      ))}
    </select>
  );
}
