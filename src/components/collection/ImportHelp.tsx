import { mutedText } from "~/components/home/styles";

export const IMPORT_SITES_LABEL = "Import from Moxfield, Archidekt, ManaBox or Deckbox";

const SITES: { name: string; steps: string }[] = [
  { name: "Moxfield", steps: "Open your Collection, then More, then Export CSV." },
  { name: "Archidekt", steps: "Open your collection, pick Export under its name, and keep Scryfall ID ticked." },
  { name: "ManaBox", steps: "On the Collection tab, open the menu at the top right and export a CSV." },
  { name: "Deckbox", steps: "Open your Inventory, then Tools at the top right, then Export." },
  {
    name: "Anything else",
    steps: "Copy a text list like 4 Lightning Bolt (2ED) 162, one card per line, and paste it here.",
  },
];

/** Where to find the export file on each site we read. */
export default function ImportHelp() {
  return (
    <details className="rounded-xl border border-gray-200 p-3 text-sm dark:border-gray-800">
      <summary className="cursor-pointer font-semibold">Where do I get the file?</summary>
      <ul className="mt-2 flex flex-col gap-1.5">
        {SITES.map((site) => (
          <li key={site.name}>
            <span className="font-semibold">{site.name}:</span> <span className={mutedText}>{site.steps}</span>
          </li>
        ))}
      </ul>
      <p className={`mt-2 ${mutedText}`}>
        A file with set codes and collector numbers gets you the exact printing. A list with only names picks a printing for you,
        so check the prices before you add.
      </p>
    </details>
  );
}
