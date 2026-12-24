"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import ManaSymbols, { SymbolText } from "~/components/ManaSymbols";
import { comboQuestionFor } from "~/server/judgeCall/ask/question";
import { api, type RouterOutputs } from "~/utils/api";
import { splitOracleText, splitSymbols } from "~/utils/manaSymbols";

/**
 * Judge Call's Ask tab (issue 161, Reid's idea): ask about a card, a ruling,
 * combos or what goes with something. Answers come from our card data and
 * official rulings, Commander Spellbook and EDHREC, never a chatbot, and
 * asking never files a report. A question that sounds like a bug gets a
 * one-tap way over to the report chat.
 */

type Answer = RouterOutputs["judgeCall"]["ask"];
export type AskExchange = { id: number; question: string; answer: Answer | null; error: string | null };

const FORMAT_LABEL: Record<string, string> = {
  commander: "Commander",
  standard: "Standard",
  pioneer: "Pioneer",
  modern: "Modern",
  legacy: "Legacy",
  vintage: "Vintage",
  pauper: "Pauper",
  brawl: "Brawl",
  historic: "Historic",
  oathbreaker: "Oathbreaker",
};

const STATUS_STYLE: Record<string, string> = {
  legal: "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200",
  banned: "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200",
  restricted: "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200",
};

function statusLabel(status: string) {
  if (status === "not_legal") return "not legal";
  return status;
}

const linkClass = "font-semibold text-purple-700 underline dark:text-purple-300";

function JudgeBubble({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex justify-start">
      <div className="flex max-w-[92%] flex-col gap-2 rounded-2xl rounded-bl-sm bg-gray-100 px-3 py-2 text-sm text-gray-900 dark:bg-gray-800 dark:text-gray-100">
        {children}
      </div>
    </div>
  );
}

function YouBubble({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-purple-600 px-3 py-2 text-sm text-white">
        {children}
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-1 border-t border-gray-200 pt-2 dark:border-gray-700">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">{title}</h3>
      {children}
    </section>
  );
}

function CardTile({ card, focus }: { card: Answer["cards"][number]; focus: Answer["legalityFocus"] }) {
  const legal = focus ? card.legal.filter((l) => focus.includes(l.format)) : [];
  return (
    <div className="flex gap-2" data-testid="ask-card">
      {card.image && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={card.image} alt="" loading="lazy" className="h-24 w-auto flex-none self-start rounded-md" />
      )}
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-x-2">
          <Link href={`/card/${card.id}`} className={linkClass}>
            {card.name}
          </Link>
          {card.manaCost && <ManaSymbols cost={card.manaCost} size="sm" />}
        </div>
        {card.typeLine && <p className="text-xs text-gray-500 dark:text-gray-400">{card.typeLine}</p>}
        {card.text && (
          <div className="flex flex-col gap-1 text-xs">
            {splitOracleText(card.text).map((line, i) => (
              <p key={i}>
                <SymbolText segments={line} />
              </p>
            ))}
          </div>
        )}
        {legal.length > 0 && (
          <ul className="flex flex-wrap gap-1" aria-label={`Where ${card.name} is legal`}>
            {legal.map((l) => (
              <li
                key={l.format}
                className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_STYLE[l.status] ?? "bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-200"}`}
              >
                {FORMAT_LABEL[l.format] ?? l.format}: {statusLabel(l.status)}
              </li>
            ))}
          </ul>
        )}
        {focus && legal.length === 0 && (
          <p className="text-xs text-gray-500">No legality on file for that format yet.</p>
        )}
      </div>
    </div>
  );
}

function ComboPieces({ cards, onAsk }: { cards: string[]; onAsk: (question: string) => void }) {
  return (
    <p className="font-semibold">
      {cards.map((name, i) => (
        <span key={`${name}-${i}`}>
          {i > 0 && " + "}
          <button
            type="button"
            onClick={() => onAsk(comboQuestionFor(name))}
            className="text-left text-purple-700 underline decoration-dotted underline-offset-2 hover:decoration-solid dark:text-purple-300"
            aria-label={`Ask about ${name}'s combos`}
          >
            {name}
          </button>
        </span>
      ))}
    </p>
  );
}

function Combos({ combos, onAsk }: { combos: NonNullable<Answer["combos"]>; onAsk: (question: string) => void }) {
  const names = combos.cards.join(" + ");
  if (combos.status === "unavailable") {
    return (
      <p>
        Commander Spellbook didn&apos;t pick up just now. Try again in a bit, or{" "}
        <a href={combos.searchUrl} target="_blank" rel="noreferrer" className={linkClass}>
          search it there
        </a>
        .
      </p>
    );
  }
  if (combos.combos.length === 0) {
    return (
      <p>
        No combos on file with {names}.{" "}
        <a href={combos.searchUrl} target="_blank" rel="noreferrer" className={linkClass}>
          Double-check on Commander Spellbook
        </a>
      </p>
    );
  }
  return (
    <>
      <ul className="flex flex-col gap-2" aria-label="Combos">
        {combos.combos.map((combo) => (
          <li key={combo.id} className="rounded-lg border border-gray-200 p-2 dark:border-gray-700">
            <ComboPieces cards={combo.cards} onAsk={onAsk} />
            {combo.produces.length > 0 && (
              <p className="text-xs">Result: {combo.produces.slice(0, 4).join(", ")}</p>
            )}
            {combo.manaNeeded && (
              <p className="text-xs text-gray-500">
                Mana needed: <SymbolText segments={splitSymbols(combo.manaNeeded)} />
              </p>
            )}
            {(combo.steps ?? combo.prerequisites) && (
              <details className="text-xs">
                <summary className="inline-block cursor-pointer rounded-full bg-white px-3 py-1 font-semibold text-purple-700 shadow-sm dark:bg-gray-900 dark:text-purple-300">
                  How it goes
                </summary>
                {combo.prerequisites && <p className="mt-1 whitespace-pre-wrap">{combo.prerequisites}</p>}
                {combo.steps && (
                  <p className="mt-1 whitespace-pre-wrap">
                    <SymbolText segments={splitSymbols(combo.steps)} />
                  </p>
                )}
              </details>
            )}
            <a href={combo.url} target="_blank" rel="noreferrer" className={`mt-1 block text-xs ${linkClass}`}>
              See it on Commander Spellbook
            </a>
          </li>
        ))}
      </ul>
      {combos.total > combos.combos.length && (
        <a href={combos.searchUrl} target="_blank" rel="noreferrer" className={`text-xs ${linkClass}`}>
          All {combos.total} combos
        </a>
      )}
    </>
  );
}

function Synergy({ synergy }: { synergy: NonNullable<Answer["synergy"]> }) {
  if (synergy.status !== "ok") {
    return (
      <p>
        {synergy.status === "none"
          ? `EDHREC doesn't have picks for ${synergy.card} yet.`
          : "EDHREC didn't pick up just now. Try again in a bit."}{" "}
        <a href={synergy.pageUrl} target="_blank" rel="noreferrer" className={linkClass}>
          Look on EDHREC
        </a>
      </p>
    );
  }
  return (
    <>
      {synergy.lists.map((list) => (
        <div key={list.label} className="flex flex-col gap-1">
          <p className="text-xs font-semibold">{list.label}</p>
          <ul className="flex flex-wrap gap-1">
            {list.cards.map((card) => (
              <li key={card.name}>
                <a
                  href={card.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-block rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-purple-700 shadow-sm hover:underline dark:bg-gray-900 dark:text-purple-300"
                >
                  {card.name}
                  {card.inclusion !== null && (
                    <span className="ml-1 font-normal text-gray-500">{card.inclusion}%</span>
                  )}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <a href={synergy.pageUrl} target="_blank" rel="noreferrer" className={`text-xs ${linkClass}`}>
        {synergy.testData ? "Test picks, made up for previews. The real ones are on EDHREC" : "Picks from EDHREC"}
        {synergy.asCommander ? ` (${synergy.card} as commander)` : ""}
      </a>
    </>
  );
}

function AnswerView({
  answer,
  question,
  onReport,
  onAsk,
}: {
  answer: Answer;
  question: string;
  onReport: (text: string) => void;
  onAsk: (question: string) => void;
}) {
  const multi = answer.cards.length > 1;
  return (
    <JudgeBubble>
      <p>{answer.intro}</p>
      {answer.cards.map((card) => (
        <CardTile key={card.id} card={card} focus={answer.legalityFocus} />
      ))}
      {answer.rulings && (
        <Section title="Rulings">
          <ul className="flex flex-col gap-2 text-xs">
            {answer.rulings.items.map((r, i) => (
              <li key={i}>
                <span className="text-gray-500">
                  {multi ? `${r.card}, ` : ""}
                  {r.date}:
                </span>{" "}
                <SymbolText segments={splitSymbols(r.text)} />
              </li>
            ))}
          </ul>
          {answer.rulings.total > answer.rulings.items.length && answer.cards[0] && (
            <Link href={`/card/${answer.cards[0].id}`} className={`text-xs ${linkClass}`}>
              {answer.rulings.total - answer.rulings.items.length} more on the card page
            </Link>
          )}
        </Section>
      )}
      {answer.combos && (
        <Section title="Combos">
          <Combos combos={answer.combos} onAsk={onAsk} />
        </Section>
      )}
      {answer.synergy && (
        <Section title="Goes well with">
          <Synergy synergy={answer.synergy} />
        </Section>
      )}
      {answer.suggestReport && (
        <button
          type="button"
          onClick={() => onReport(question)}
          className="self-start rounded-full bg-purple-700 px-3 py-1 text-xs font-semibold text-white hover:bg-purple-600"
        >
          Make it a report
        </button>
      )}
    </JudgeBubble>
  );
}

export default function AskJudge({
  log,
  setLog,
  onReport,
}: {
  log: AskExchange[];
  setLog: React.Dispatch<React.SetStateAction<AskExchange[]>>;
  onReport: (text: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const chatRef = useRef<HTMLDivElement>(null);
  const latestRef = useRef<HTMLDivElement>(null);
  const ask = api.judgeCall.ask.useMutation();

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Keep the newest question at the top of the chat, so a long answer reads
  // from its start instead of leaving you at the bottom of it.
  useEffect(() => {
    const chat = chatRef.current;
    const latest = latestRef.current;
    if (!chat || !latest) return;
    const gap = latest.getBoundingClientRect().top - chat.getBoundingClientRect().top;
    chat.scrollTo({ top: chat.scrollTop + gap - 16, behavior: "smooth" });
  }, [log]);

  function submit() {
    if (askQuestion(draft)) setDraft("");
  }

  function askQuestion(text: string): boolean {
    const question = text.trim();
    if (!question || ask.isLoading) return false;
    const id = Date.now();
    setLog((prev) => [...prev, { id, question, answer: null, error: null }]);
    ask.mutate(
      { question },
      {
        onSuccess: (answer) => setLog((prev) => prev.map((e) => (e.id === id ? { ...e, answer } : e))),
        onError: (error) =>
          setLog((prev) =>
            prev.map((e) =>
              e.id === id
                ? {
                    ...e,
                    error:
                      error.data?.code === "TOO_MANY_REQUESTS"
                        ? error.message
                        : "The judge got pulled away for a sec. Try that again?",
                  }
                : e,
            ),
          ),
      },
    );
    return true;
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={chatRef} className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-4" aria-live="polite">
        <JudgeBubble>
          <p>
            Judge here. Ask me about a card, a ruling, combos, or what goes with something. Put names in
            [[double brackets]] if I miss them.
          </p>
        </JudgeBubble>
        {log.map((exchange, i) => (
          <div
            key={exchange.id}
            ref={i === log.length - 1 ? latestRef : undefined}
            className="flex flex-col gap-2"
          >
            <YouBubble>{exchange.question}</YouBubble>
            {exchange.answer ? (
              <AnswerView
                answer={exchange.answer}
                question={exchange.question}
                onReport={onReport}
                onAsk={askQuestion}
              />
            ) : exchange.error ? (
              <JudgeBubble>
                <p role="alert">{exchange.error}</p>
              </JudgeBubble>
            ) : (
              <JudgeBubble>
                <p className="text-gray-500">Checking the books...</p>
              </JudgeBubble>
            )}
          </div>
        ))}
      </div>
      <form
        className="flex flex-col gap-2 border-t border-gray-200 p-3 dark:border-gray-800"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label htmlFor="judge-ask-input" className="sr-only">
          Ask the judge
        </label>
        <textarea
          id="judge-ask-input"
          ref={inputRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          maxLength={500}
          rows={2}
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          placeholder="Does Thassa's Oracle combo with Demonic Consultation?"
          className="w-full resize-none rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-purple-400 dark:border-gray-700 dark:bg-gray-900 dark:text-white"
        />
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] leading-tight text-gray-500">
            From card text, official rulings, Commander Spellbook and EDHREC. A helper, not a certified judge.
          </p>
          <button
            type="submit"
            disabled={!draft.trim() || ask.isLoading}
            className="flex-none rounded-full bg-purple-700 px-4 py-1.5 text-sm font-semibold text-white hover:bg-purple-600 disabled:opacity-50"
          >
            {ask.isLoading ? "Asking..." : "Ask"}
          </button>
        </div>
      </form>
    </div>
  );
}
