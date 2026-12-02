"use client";

import { rich, t } from "@/i18n";
import {
  CaptionIcon,
  CardAnim,
  CardPlacement,
  CardPunch,
  CardStroke,
  CutawayKind,
  DESIGN_LIMITS,
  EmphasisKind,
  EmphasisTone,
  EndCardTheme,
  LineSize,
  MUSIC_BED_IDS,
  SceneCutIn,
  SceneTreatment,
  StrokeTone,
  lineWords,
  sceneMaxSec,
  type CaptionCard,
  type CaptionEmphasis,
  type CaptionLine,
  type CopywriterOutput,
  type CompositionSpec,
  type CutawayItem,
  type MusicBedId,
} from "@enmo/shared";
import { MUSIC_BEDS } from "@/i18n/shared";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { cutawayWithKind, issueAt, type CutAction } from "./cut-draft";

/*
 * Design: every field of the reel's composition spec (ADR-0005), as pickers. The picked scene's
 * treatment, cut-in and length, its words (the copy's voiceover and on-screen text), its caption
 * cards (timing, lines, type size, the emphasis on a word, how it animates and sits, the stroke,
 * the punch, the plate), its data cutaway; then the music bed and the end card. Each control shows
 * the rule it breaks, in the validator's own words, before anything is saved. Every value is one
 * of the enums the engine implements.
 */

const LABEL: Readonly<Record<string, string>> = {
  hold: t("Hold"),
  push: t("Push in"),
  pull: t("Pull out"),
  drift: t("Drift"),
  cut: t("Cut"),
  punch: t("Punch"),
  fade: t("Crossfade"),
  slideUp: t("Slide up"),
  whipLeft: t("Whip left"),
  whipRight: t("Whip right"),
  type: "Type letter by letter",
  rise: t("Rise in whole"),
  lower: t("Lower band"),
  middle: t("Middle band"),
  none: t("None"),
  underline: t("Underline"),
  swoosh: t("Swoosh"),
  circle: t("Circle"),
  text: t("Text colour"),
  accent: t("Brand accent"),
  alert: t("Alert red"),
  soft: t("Soft settle"),
  hard: t("Hard hit"),
  key: "Key word",
  stretch: t("Kashida stretch"),
  icon: "Stretch with icon",
  strike: t("Strike through"),
  pop: t("Pop"),
  clock: t("Clock"),
  phone: t("Phone"),
  heart: t("Heart"),
  eye: t("Eye"),
  coin: t("Coin"),
  small: t("Small"),
  medium: t("Medium"),
  large: t("Large"),
  stats: t("Counters"),
  chips: t("Chips"),
  dark: t("Dark"),
  light: t("Light"),
};

function options<V extends string>(values: readonly V[], disabled: readonly V[] = []) {
  return values.map((value) => ({
    value,
    label: LABEL[value] ?? value,
    disabled: disabled.includes(value),
  }));
}

function Choice<V extends string>({
  label,
  value,
  values,
  disabledValues,
  error,
  disabled,
  onChange,
}: {
  label: string;
  value: V;
  values: readonly V[];
  disabledValues?: readonly V[];
  error?: string | null;
  disabled?: boolean;
  onChange: (value: V) => void;
}) {
  return (
    <Select
      label={label}
      value={value}
      options={options(values, disabledValues)}
      error={error}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value as V)}
    />
  );
}

function Num({
  label,
  value,
  min,
  max,
  step = 0.1,
  error,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  error?: string | null;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <Input
      type="number"
      inputMode="decimal"
      label={label}
      value={value}
      min={min}
      max={max}
      step={step}
      error={error}
      disabled={disabled}
      onChange={(event) => {
        const next = Number(event.target.value);
        if (Number.isFinite(next)) onChange(next);
      }}
    />
  );
}

function Section({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <header className="flex items-baseline justify-between gap-3">
        <h3 className="font-display text-sm font-medium tracking-tight text-paper">{title}</h3>
        {aside ? <span className="text-xs text-steel">{aside}</span> : null}
      </header>
      {children}
    </section>
  );
}

function Pair({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-3">{children}</div>;
}

export function DesignPanel({
  copy,
  spec,
  position,
  cardIndex,
  editable,
  issues,
  dispatch,
  onPickCard,
}: {
  copy: CopywriterOutput;
  spec: CompositionSpec;
  /** The picked scene's position. */
  position: number;
  /** The picked card within it, when one is. */
  cardIndex: number | null;
  editable: boolean;
  issues: ReadonlyMap<string, string>;
  dispatch: (action: CutAction) => void;
  onPickCard: (cardIndex: number | null) => void;
}) {
  const script = copy.script;
  const scene = script?.scenes[position];
  const entry = spec.scenes[position];
  if (!script || !scene || !entry) {
    return <p className="text-sm text-steel">{t("Pick a scene under the canvas.")}</p>;
  }
  const path = `scenes[${position}]`;
  const problem = (sub: string) => issueAt(issues, sub);
  const disabled = !editable;
  const last = script.scenes.length - 1;

  return (
    <div className="flex flex-col gap-7">
      <Section
        title={t("Scene {position}", { position: position + 1 })}
        aside={
          <span className="flex gap-2">
            <button
              type="button"
              disabled={disabled || position === 0}
              onClick={() => dispatch({ type: "moveScene", from: position, to: position - 1 })}
              className="hover:text-paper disabled:opacity-40 pointer-coarse:min-h-10 pointer-coarse:px-1.5"
            >
              {t("↑ Earlier")}
            </button>
            <button
              type="button"
              disabled={disabled || position === last}
              onClick={() => dispatch({ type: "moveScene", from: position, to: position + 1 })}
              className="hover:text-paper disabled:opacity-40 pointer-coarse:min-h-10 pointer-coarse:px-1.5"
            >
              {t("↓ Later")}
            </button>
          </span>
        }
      >
        <Pair>
          <Num
            label={t("Length (s)")}
            value={scene.durationSec}
            min={0.5}
            max={sceneMaxSec(script, position)}
            disabled={disabled}
            onChange={(durationSec) => dispatch({ type: "sceneLength", position, durationSec })}
          />
          <Choice
            label={t("Camera")}
            value={entry.treatment}
            values={SceneTreatment.options}
            error={problem(`${path}.treatment`)}
            disabled={disabled}
            onChange={(treatment) => dispatch({ type: "scene", position, patch: { treatment } })}
          />
        </Pair>
        <Choice
          label={t("Cuts in with")}
          value={entry.cutIn}
          values={SceneCutIn.options}
          disabledValues={position === 0 ? SceneCutIn.options.filter((v) => v !== "cut") : []}
          error={problem(`${path}.cutIn`)}
          disabled={disabled}
          onChange={(cutIn) => dispatch({ type: "scene", position, patch: { cutIn } })}
        />
        <Textarea
          label={t("On-screen text")}
          dir="auto"
          rows={2}
          value={scene.overlayText}
          disabled={disabled}
          hint={t("Caption words come from here, the voiceover, the hook or the call to action.")}
          onChange={(event) =>
            dispatch({ type: "sceneText", position, patch: { overlayText: event.target.value } })
          }
        />
        <Textarea
          label={t("Voiceover")}
          dir="auto"
          rows={2}
          value={scene.voiceover}
          disabled={disabled}
          onChange={(event) =>
            dispatch({ type: "sceneText", position, patch: { voiceover: event.target.value } })
          }
        />
      </Section>

      <Section
        title={t("Cards")}
        aside={t("{count} of {cardsPerSceneMax}", {
          count: entry.cards.length,
          cardsPerSceneMax: DESIGN_LIMITS.cardsPerSceneMax,
        })}
      >
        {problem(`${path}.cards`) && entry.cards.length === 0 ? (
          <p className="text-xs text-red-300">{problem(`${path}.cards`)}</p>
        ) : null}
        {entry.cards.map((card, index) => (
          <CardFields
            key={index}
            card={card}
            position={position}
            cardIndex={index}
            picked={cardIndex === index}
            sceneSec={scene.durationSec}
            disabled={disabled}
            issues={issues}
            dispatch={dispatch}
            onPick={() => onPickCard(index)}
          />
        ))}
        {editable && entry.cards.length < DESIGN_LIMITS.cardsPerSceneMax ? (
          <Button
            size="sm"
            onClick={() => {
              dispatch({ type: "addCard", position });
              onPickCard(entry.cards.length);
            }}
          >
            {t("Add a card")}
          </Button>
        ) : null}
      </Section>

      <Section title={t("Data cutaway")}>
        <Choice
          label={t("Kind")}
          value={entry.cutaway.kind}
          values={CutawayKind.options}
          error={problem(`${path}.cutaway`)}
          disabled={disabled}
          onChange={(kind) =>
            dispatch({ type: "cutaway", position, cutaway: cutawayWithKind(entry.cutaway, kind) })
          }
        />
        {entry.cutaway.kind !== "none" ? (
          <>
            <Input
              label={t("Title")}
              dir="auto"
              value={entry.cutaway.title}
              error={problem(`${path}.cutaway.title`)}
              disabled={disabled}
              onChange={(event) =>
                dispatch({
                  type: "cutaway",
                  position,
                  cutaway: { ...entry.cutaway, title: event.target.value },
                })
              }
            />
            {entry.cutaway.items.map((item, index) => (
              <CutawayItemFields
                key={index}
                item={item}
                index={index}
                stats={entry.cutaway.kind === "stats"}
                disabled={disabled}
                error={problem(`${path}.cutaway.items[${index}]`)}
                onChange={(next) =>
                  dispatch({
                    type: "cutaway",
                    position,
                    cutaway: {
                      ...entry.cutaway,
                      items: entry.cutaway.items.map((candidate, i) =>
                        i === index ? next : candidate,
                      ),
                    },
                  })
                }
                onRemove={() =>
                  dispatch({
                    type: "cutaway",
                    position,
                    cutaway: {
                      ...entry.cutaway,
                      items: entry.cutaway.items.filter((_, i) => i !== index),
                    },
                  })
                }
              />
            ))}
            {editable && entry.cutaway.items.length < DESIGN_LIMITS.cutawayItemsMax ? (
              <Button
                size="sm"
                onClick={() =>
                  dispatch({
                    type: "cutaway",
                    position,
                    cutaway: {
                      ...entry.cutaway,
                      items: [...entry.cutaway.items, { label: "", value: "" }],
                    },
                  })
                }
              >
                {t("Add an item")}
              </Button>
            ) : null}
          </>
        ) : null}
      </Section>

      <Section title={t("Music")} aside={MUSIC_BEDS[spec.music.bed].mood}>
        <Select
          label={t("Bed")}
          value={spec.music.bed}
          disabled={disabled}
          options={MUSIC_BED_IDS.map((bed) => ({ value: bed, label: MUSIC_BEDS[bed].title }))}
          onChange={(event) => dispatch({ type: "music", bed: event.target.value as MusicBedId })}
        />
      </Section>

      <Section title={t("End card")}>
        <Input
          label={t("Headline")}
          dir="auto"
          value={spec.endCard.headline}
          maxLength={DESIGN_LIMITS.endCardTextMaxChars}
          error={problem("endCard.headline")}
          disabled={disabled}
          onChange={(event) =>
            dispatch({ type: "endCard", patch: { headline: event.target.value } })
          }
        />
        <Input
          label={t("Line")}
          dir="auto"
          value={spec.endCard.line}
          maxLength={DESIGN_LIMITS.endCardTextMaxChars}
          error={problem("endCard.line")}
          disabled={disabled}
          onChange={(event) => dispatch({ type: "endCard", patch: { line: event.target.value } })}
        />
        <Pair>
          <Input
            label={t("Contact")}
            dir="auto"
            value={spec.endCard.contact}
            maxLength={DESIGN_LIMITS.endCardTextMaxChars}
            error={problem("endCard.contact")}
            disabled={disabled}
            onChange={(event) =>
              dispatch({ type: "endCard", patch: { contact: event.target.value } })
            }
          />
          <Choice
            label={t("Theme")}
            value={spec.endCard.theme}
            values={EndCardTheme.options}
            disabled={disabled}
            onChange={(theme) => dispatch({ type: "endCard", patch: { theme } })}
          />
        </Pair>
      </Section>

      <Section title={t("Notes")}>
        <Textarea
          label={t("For the team")}
          rows={2}
          value={spec.notes}
          maxLength={DESIGN_LIMITS.notesMaxChars}
          error={problem("notes")}
          disabled={disabled}
          onChange={(event) => dispatch({ type: "notes", notes: event.target.value })}
        />
      </Section>
    </div>
  );
}

function CardFields({
  card,
  position,
  cardIndex,
  picked,
  sceneSec,
  disabled,
  issues,
  dispatch,
  onPick,
}: {
  card: CaptionCard;
  position: number;
  cardIndex: number;
  picked: boolean;
  sceneSec: number;
  disabled: boolean;
  issues: ReadonlyMap<string, string>;
  dispatch: (action: CutAction) => void;
  onPick: () => void;
}) {
  const path = `scenes[${position}].cards[${cardIndex}]`;
  const problem = (sub: string) => issueAt(issues, `${path}${sub}`);
  const patch = (changes: Partial<Omit<CaptionCard, "lines">>) =>
    dispatch({ type: "card", position, cardIndex, patch: changes });
  return (
    <div
      className={`flex flex-col gap-3 rounded-xl border p-3 ${picked ? "border-enmo/60" : "border-line"}`}
      onFocusCapture={onPick}
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          aria-pressed={picked}
          onClick={onPick}
          className="text-sm font-medium text-paper hover:text-enmo"
        >
          {rich("Card {cardIndex}", { cardIndex: cardIndex + 1 })}
        </button>
        {!disabled ? (
          <button
            type="button"
            aria-label={t("Remove card {cardIndex} of scene {position}", {
              cardIndex: cardIndex + 1,
              position: position + 1,
            })}
            onClick={() => dispatch({ type: "removeCard", position, cardIndex })}
            className="text-xs text-steel hover:text-paper pointer-coarse:min-h-10 pointer-coarse:px-1 pointer-coarse:text-[13px]"
          >
            {t("Remove")}
          </button>
        ) : null}
      </div>
      <Pair>
        <Num
          label={t("Starts at (s)")}
          value={card.startSec}
          min={0}
          max={sceneSec}
          error={problem(".startSec")}
          disabled={disabled}
          onChange={(startSec) => patch({ startSec })}
        />
        <Num
          label={t("Ends at (s)")}
          value={card.endSec}
          min={0}
          max={sceneSec}
          error={problem(".endSec")}
          disabled={disabled}
          onChange={(endSec) => patch({ endSec })}
        />
      </Pair>
      {card.lines.map((line, lineIndex) => (
        <LineFields
          key={lineIndex}
          line={line}
          position={position}
          cardIndex={cardIndex}
          lineIndex={lineIndex}
          removable={card.lines.length > 1}
          disabled={disabled}
          issues={issues}
          dispatch={dispatch}
        />
      ))}
      {!disabled && card.lines.length < DESIGN_LIMITS.linesPerCardMax ? (
        <Button size="sm" onClick={() => dispatch({ type: "addLine", position, cardIndex })}>
          {t("Add a line")}
        </Button>
      ) : null}
      <Pair>
        <Choice
          label={t("Comes in")}
          value={card.anim}
          values={CardAnim.options}
          disabled={disabled}
          onChange={(anim) => patch({ anim })}
        />
        <Choice
          label={t("Sits")}
          value={card.placement}
          values={CardPlacement.options}
          disabled={disabled}
          onChange={(placement) => patch({ placement })}
        />
      </Pair>
      <Pair>
        <Choice
          label={t("Stroke")}
          value={card.stroke}
          values={CardStroke.options}
          disabled={disabled}
          onChange={(stroke) => patch({ stroke })}
        />
        <Choice
          label={t("Stroke colour")}
          value={card.strokeTone}
          values={StrokeTone.options}
          disabled={disabled || card.stroke === "none"}
          onChange={(strokeTone) => patch({ strokeTone })}
        />
      </Pair>
      <Pair>
        <Choice
          label={t("Camera punch")}
          value={card.punch}
          values={CardPunch.options}
          disabled={disabled}
          onChange={(punch) => patch({ punch })}
        />
        <div className="flex items-end pb-2">
          <Checkbox
            label={t("Plate under the words")}
            checked={card.plate}
            disabled={disabled}
            onChange={(event) => patch({ plate: event.target.checked })}
          />
        </div>
      </Pair>
    </div>
  );
}

function LineFields({
  line,
  position,
  cardIndex,
  lineIndex,
  removable,
  disabled,
  issues,
  dispatch,
}: {
  line: CaptionLine;
  position: number;
  cardIndex: number;
  lineIndex: number;
  removable: boolean;
  disabled: boolean;
  issues: ReadonlyMap<string, string>;
  dispatch: (action: CutAction) => void;
}) {
  const path = `scenes[${position}].cards[${cardIndex}].lines[${lineIndex}]`;
  const problem = (sub: string) => issueAt(issues, `${path}${sub}`);
  const patch = (changes: Partial<CaptionLine>) =>
    dispatch({ type: "cardLine", position, cardIndex, lineIndex, patch: changes });
  const words = lineWords(line);
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line/70 p-2.5">
      <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-2">
        <Input
          label={t("Line {lineIndex}", { lineIndex: lineIndex + 1 })}
          dir="auto"
          value={line.text}
          error={problem(".text")}
          disabled={disabled}
          aside={
            removable && !disabled ? (
              <button
                type="button"
                onClick={() => dispatch({ type: "removeLine", position, cardIndex, lineIndex })}
                className="text-xs text-steel hover:text-paper pointer-coarse:min-h-10 pointer-coarse:px-1 pointer-coarse:text-[13px]"
              >
                {t("Remove")}
              </button>
            ) : null
          }
          onChange={(event) => patch({ text: event.target.value })}
        />
        <Choice
          label={t("Size")}
          value={line.size}
          values={LineSize.options}
          disabled={disabled}
          onChange={(size) => patch({ size })}
        />
      </div>
      {line.emphasis.map((mark, markIndex) => (
        <EmphasisFields
          key={markIndex}
          mark={mark}
          words={words}
          disabled={disabled}
          error={problem(`.emphasis[${markIndex}]`)}
          onChange={(next) =>
            patch({ emphasis: line.emphasis.map((m, i) => (i === markIndex ? next : m)) })
          }
          onRemove={() => patch({ emphasis: line.emphasis.filter((_, i) => i !== markIndex) })}
        />
      ))}
      {!disabled && line.emphasis.length < DESIGN_LIMITS.emphasisPerLineMax && words.length > 0 ? (
        <button
          type="button"
          onClick={() =>
            patch({
              emphasis: [
                ...line.emphasis,
                { wordIndex: 0, kind: "key", tone: "accent", icon: "none", kashidaSplit: 0 },
              ],
            })
          }
          className="self-start text-xs text-steel hover:text-paper pointer-coarse:min-h-10 pointer-coarse:px-1 pointer-coarse:text-[13px]"
        >
          {t("+ Emphasise a word")}
        </button>
      ) : null}
    </div>
  );
}

function EmphasisFields({
  mark,
  words,
  disabled,
  error,
  onChange,
  onRemove,
}: {
  mark: CaptionEmphasis;
  words: readonly string[];
  disabled: boolean;
  error: string | null;
  onChange: (mark: CaptionEmphasis) => void;
  onRemove: () => void;
}) {
  const stretching = mark.kind === "stretch" || mark.kind === "icon";
  return (
    <div className="flex flex-col gap-2 rounded-md bg-raised/60 p-2">
      <div className="grid grid-cols-2 gap-2">
        <Select
          label={t("Word")}
          value={String(mark.wordIndex)}
          disabled={disabled}
          options={words.map((word, index) => ({ value: String(index), label: word }))}
          onChange={(event) => onChange({ ...mark, wordIndex: Number(event.target.value) })}
        />
        <Choice
          label={t("Emphasis")}
          value={mark.kind}
          values={EmphasisKind.options}
          disabled={disabled}
          onChange={(kind) =>
            onChange({ ...mark, kind, icon: kind === "icon" ? mark.icon : "none" })
          }
        />
        <Choice
          label={t("Colour")}
          value={mark.tone}
          values={EmphasisTone.options}
          disabled={disabled}
          onChange={(tone) => onChange({ ...mark, tone })}
        />
        {mark.kind === "icon" ? (
          <Choice
            label={t("Icon")}
            value={mark.icon}
            values={CaptionIcon.options}
            disabled={disabled}
            onChange={(icon) => onChange({ ...mark, icon })}
          />
        ) : stretching ? (
          <Num
            label={t("Letters before the stretch")}
            value={mark.kashidaSplit}
            min={0}
            step={1}
            disabled={disabled}
            onChange={(kashidaSplit) =>
              onChange({ ...mark, kashidaSplit: Math.max(0, Math.round(kashidaSplit)) })
            }
          />
        ) : null}
      </div>
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-red-300">{error}</span>
        {!disabled ? (
          <button type="button" onClick={onRemove} className="text-steel hover:text-paper">
            {t("Remove")}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function CutawayItemFields({
  item,
  index,
  stats,
  disabled,
  error,
  onChange,
  onRemove,
}: {
  item: CutawayItem;
  index: number;
  stats: boolean;
  disabled: boolean;
  error: string | null;
  onChange: (item: CutawayItem) => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className={`grid gap-2 ${stats ? "grid-cols-[minmax(0,1fr)_6rem]" : "grid-cols-1"}`}>
        <Input
          label={t("Item {index}", { index: index + 1 })}
          dir="auto"
          value={item.label}
          disabled={disabled}
          aside={
            !disabled ? (
              <button
                type="button"
                onClick={onRemove}
                className="text-xs text-steel hover:text-paper pointer-coarse:min-h-10 pointer-coarse:px-1 pointer-coarse:text-[13px]"
              >
                {t("Remove")}
              </button>
            ) : null
          }
          onChange={(event) => onChange({ ...item, label: event.target.value })}
        />
        {stats ? (
          <Input
            label={t("Number")}
            dir="auto"
            value={item.value}
            disabled={disabled}
            onChange={(event) => onChange({ ...item, value: event.target.value })}
          />
        ) : null}
      </div>
      {error ? <p className="text-xs text-red-300">{error}</p> : null}
    </div>
  );
}
