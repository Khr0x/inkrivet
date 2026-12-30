import type { Issue } from "@inkrivet/client/studio";
import {
  emptyItem,
  equal,
  formatDecimal,
  formatTime,
  newQuestion,
  parseDecimal,
  parseOptions,
  parseTime,
  problem,
  retype,
  toLink,
  withOptions,
} from "@inkrivet/editor";
import {
  type Column,
  LIMITS,
  MAX_ENTRIES,
  type Question,
  type RichText,
  startAt,
  startOf,
  toVideo,
} from "@inkrivet/sdk/schema";
import { Checkbox } from "@inkrivet/ui/components/checkbox";
import { Field, FieldLabel } from "@inkrivet/ui/components/field";
import { Input } from "@inkrivet/ui/components/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@inkrivet/ui/components/select";
import { Textarea } from "@inkrivet/ui/components/textarea";
import { ToggleGroup, ToggleGroupItem } from "@inkrivet/ui/components/toggle-group";
import { cn } from "cn";
import { useId, useState } from "react";
import { ALIGN, isAlignment, spotsIn } from "./align.ts";
import { type ColumnsContext, ColumnsField } from "./columns-field.tsx";
import {
  type FieldDefinition,
  type Rule,
  LINK_HINT,
  type SelectOption,
  explainIssue,
  questionFields,
  sizesIn,
  textOf,
} from "./describe.ts";
import { AddImages, ImageField } from "./image-field.tsx";
import { Items } from "./items.tsx";
import { LabeledField } from "./labeled-field.tsx";

type RuleOf<Kind extends Rule["kind"]> = Extract<Rule, { kind: Kind }>;

export interface FormContext {
  links: { value: string; label: string }[];
  /** The server's rejection for that field. */
  issue: (path: string) => Issue["code"] | undefined;
  /** Whether it rejected that field or something inside it. */
  wrong: (path: string) => boolean;
  edit: (path: string, value: unknown, options?: { typing?: boolean }) => void;
  /** The session expired: signing in again is needed. */
  expire: () => void;
  /** While it is empty, if it is being translated: the original. */
  placeholder?: string;
  /** In a section that has them. */
  columns?: ColumnsContext;
}

interface ControlProps<R extends Rule = Rule> {
  path: string;
  field: FieldDefinition;
  rule: R;
  value: unknown;
  context: FormContext;
}

const typing = { typing: true };

export function FieldControl(props: Omit<ControlProps, "rule">) {
  const { rule } = props.field;
  switch (rule.kind) {
    case "integer":
      return <NumberControl {...props} rule={rule} />;
    case "media":
      return <MediaControl {...props} rule={rule} />;
    case "link":
      return <LinkControl {...props} rule={rule} />;
    case "video":
      return <VideoControl {...props} rule={rule} />;
    case "date":
      return <DateControl {...props} rule={rule} />;
    case "entries":
      return (
        <NumberControl
          {...props}
          rule={{ kind: "integer", min: 1, max: MAX_ENTRIES }}
          placeholder="All"
          hint="Leave it empty to show all of them."
        />
      );
    case "list":
      return <ListControl {...props} rule={rule} />;
    case "questions":
      return <QuestionsControl {...props} rule={rule} />;
    case "columns":
      return <ColumnsControl {...props} rule={rule} />;
    default:
      return <TextControl {...props} rule={rule} />;
  }
}

/** Something missing is normal while writing; anything else prevents saving. */
function messages({ field, path, rule, value, context }: ControlProps): {
  notice?: string;
  error?: string;
} {
  const code = context.issue(path) ?? problem(field, value);
  if (!code) return {};
  const message = explainIssue(code, rule);
  return code === "required" ? { notice: message } : { error: message };
}

function TextControl(props: ControlProps<RuleOf<"text" | "select" | "anchor">>) {
  const { path, field, rule, context } = props;
  const value = textOf(props.value);
  const length = rule.kind === "text" ? [...value.trim()].length : 0;
  const near = rule.kind === "text" && length > rule.maxLength * 0.8 && length <= rule.maxLength;
  const hint =
    rule.kind === "anchor"
      ? "Short name to link to this section from a button. If you change it, check those links."
      : near && `${length} of ${rule.maxLength} characters`;
  const change = ({ currentTarget }: { currentTarget: { value: string; selectionEnd: number | null } }) => {
    const text = currentTarget.value;
    // The format is given over the page; here what stays keeps it.
    const formatted = rule.kind === "text" && rule.format && props.value;
    const cursor = currentTarget.selectionEnd ?? undefined;
    context.edit(path, formatted ? retype(props.value as RichText, text, cursor) : text, typing);
  };
  return (
    <LabeledField label={field.label} path={path} {...messages(props)} {...(hint && { hint })}>
      {(control) => {
        if (rule.kind === "select") {
          if (rule.options.some(({ colors }) => colors?.length)) {
            return (
              <Palettes
                id={control.id}
                label={field.label}
                options={rule.options}
                value={value || rule.options[0]?.value}
                onChoose={(next) => context.edit(path, next)}
              />
            );
          }
          const spots = spotsIn(rule.options);
          if (rule.style && spots) {
            return (
              <Spots
                id={control.id}
                label={field.label}
                options={spots}
                value={value || rule.options[0]?.value}
                onChoose={(next) => context.edit(path, next)}
              />
            );
          }
          const sizes = sizesIn(rule.options);
          if (rule.style && (sizes || rule.options.length <= 3)) {
            return (
              <Choices
                id={control.id}
                label={field.label}
                options={sizes ?? rule.options}
                value={value || rule.options[0]?.value}
                onChoose={(next) => context.edit(path, next)}
              />
            );
          }
          return (
            <Select
              value={value || (rule.style ? rule.options[0]?.value : "")}
              onValueChange={(next) => context.edit(path, next)}
            >
              <SelectTrigger {...control} className="w-full">
                <SelectValue placeholder="Choose…" />
              </SelectTrigger>
              <SelectContent>
                {rule.options.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          );
        }
        // One with format may have several lines, even a title.
        if (rule.kind === "text" && (rule.format || rule.maxLength > 120)) {
          const short = rule.maxLength <= 120;
          return (
            <Textarea
              {...control}
              value={value}
              placeholder={context.placeholder}
              onChange={change}
              className={cn(short && "min-h-9")}
            />
          );
        }
        return <Input {...control} value={value} placeholder={context.placeholder} onChange={change} />;
      }}
    </LabeledField>
  );
}

interface ChoicesProps {
  id: string;
  label: string;
  options: SelectOption[];
  value?: string;
  onChoose: (value: string) => void;
}

/** A few options, all in sight. Those of an alignment are drawn. */
function Choices({ id, label, options, value, onChoose }: ChoicesProps) {
  const drawn = isAlignment(options);
  return (
    <ToggleGroup
      id={id}
      type="single"
      size="sm"
      spacing={1}
      aria-label={label}
      value={value}
      // Pressing the chosen one does not leave it without any.
      onValueChange={(next) => next && onChoose(next)}
      className="w-full rounded-md border border-input p-1"
    >
      {options.map((option) => {
        const Icon = ALIGN[option.value];
        return (
          <ToggleGroupItem
            key={option.value}
            value={option.value}
            {...(drawn && { "aria-label": option.label, title: option.label })}
            className="min-w-0 flex-1 rounded-sm px-1 text-muted-foreground hover:bg-accent hover:text-foreground data-[state=on]:bg-selected data-[state=on]:text-foreground data-[state=on]:shadow-selected"
          >
            {drawn && Icon ? <Icon /> : <span className="truncate">{option.label}</span>}
          </ToggleGroupItem>
        );
      })}
    </ToggleGroup>
  );
}

/** The places of a photo, each one where it is. */
function Spots({ id, label, options, value, onChoose }: ChoicesProps) {
  return (
    <ToggleGroup
      id={id}
      type="single"
      size="sm"
      spacing={1}
      aria-label={label}
      value={value}
      onValueChange={(next) => next && onChoose(next)}
      className="grid w-36 grid-cols-3 rounded-md border border-input p-1"
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={option.value}
          value={option.value}
          aria-label={option.label}
          title={option.label}
          className="group h-7 w-full min-w-0 rounded-sm px-0 hover:bg-accent data-[state=on]:bg-selected data-[state=on]:shadow-selected"
        >
          <span className="size-1.5 rounded-full bg-muted-foreground/50 group-data-[state=on]:size-2.5 group-data-[state=on]:bg-primary" />
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/** Options about color, each with its sample. */
function Palettes({ id, label, options, value, onChoose }: ChoicesProps) {
  return (
    <ToggleGroup
      id={id}
      type="single"
      spacing={2}
      aria-label={label}
      value={value}
      onValueChange={(next) => next && onChoose(next)}
      className="grid w-full grid-cols-2"
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={option.value}
          value={option.value}
          className="grid h-auto w-full min-w-0 grid-cols-1 justify-normal gap-2 rounded-lg border border-input p-2 text-left hover:bg-accent data-[state=on]:border-primary data-[state=on]:bg-selected data-[state=on]:ring-1 data-[state=on]:ring-primary"
        >
          <span aria-hidden className="flex h-9 overflow-hidden rounded-sm ring-1 ring-foreground/10">
            {option.colors?.map((color) => (
              // The first one is what is seen the most.
              <span key={color} className="flex-1 first:flex-2" style={{ background: color }} />
            ))}
          </span>
          <span className="truncate">{option.label}</span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

function DateControl(props: ControlProps<RuleOf<"date">>) {
  const { path, field, value, context } = props;
  return (
    <LabeledField label={field.label} path={path} {...messages(props)}>
      {(control) => (
        <Input
          {...control}
          type="date"
          className="block tabular-nums"
          value={textOf(value)}
          onChange={(event) => context.edit(path, event.currentTarget.value, typing)}
        />
      )}
    </LabeledField>
  );
}

function NumberControl(props: ControlProps<RuleOf<"integer">> & { placeholder?: string; hint?: string }) {
  const { path, field, rule, value, context, placeholder, hint } = props;
  /** What is being typed, which halfway may not be a number. */
  const [text, setText] = useState<string>();
  const stored = typeof value === "number" ? formatDecimal(value, rule.decimals) : "";
  const typed = text === undefined ? undefined : parseDecimal(text, rule.decimals);
  // Undo changes the value from outside this control.
  const shown = text !== undefined && (typed === undefined || typed === value) ? text : stored;
  const unreadable = shown !== "" && parseDecimal(shown, rule.decimals) === undefined;
  return (
    <LabeledField
      label={field.label}
      path={path}
      hint={hint}
      {...(unreadable ? { error: `Write a number, such as ${formatDecimal(19500, rule.decimals)}.` } : messages(props))}
    >
      {(control) => (
        <Input
          {...control}
          inputMode={rule.decimals ? "decimal" : "numeric"}
          placeholder={placeholder}
          className="tabular-nums"
          value={shown}
          onChange={(event) => {
            const next = event.currentTarget.value;
            setText(next);
            const number = parseDecimal(next, rule.decimals);
            if (number !== undefined) context.edit(path, number, typing);
            else if (!next.trim()) context.edit(path, undefined, typing);
          }}
          // Anything unreadable goes back to the last value, which is the saved one.
          onBlur={() => setText(undefined)}
        />
      )}
    </LabeledField>
  );
}

/** The targets that exist, to choose one while writing. */
export const LinkList = ({ id, links }: { id: string; links: FormContext["links"] }) => (
  <datalist id={id}>
    {links.map((link) => (
      <option key={link.value} value={link.value}>
        {link.label}
      </option>
    ))}
  </datalist>
);

/** Completes what is written: an email or a phone, or a web address without its `https://`. */
function LinkControl(props: ControlProps<RuleOf<"link">>) {
  const { path, field, context } = props;
  const list = useId();
  const value = textOf(props.value);
  /** What is being typed, which is stored completed. */
  const [text, setText] = useState<string>();
  const complete = (text: string) => toLink(text) ?? text;
  // Undo changes the value from outside this control.
  const shown = text !== undefined && complete(text) === value ? text : value;
  return (
    <LabeledField label={field.label} path={path} {...messages(props)}>
      {(control) => (
        <>
          <Input
            {...control}
            value={shown}
            placeholder={context.placeholder ?? LINK_HINT}
            list={list}
            autoCapitalize="none"
            spellCheck={false}
            onChange={(event) => {
              const next = event.currentTarget.value;
              setText(next);
              context.edit(path, complete(next), typing);
            }}
            onBlur={() => setText(undefined)}
          />
          <LinkList id={list} links={context.links} />
        </>
      )}
    </LabeledField>
  );
}

/** Takes any address of the video, and keeps its own. */
function VideoControl(props: ControlProps<RuleOf<"video">>) {
  const { path, field, rule, context } = props;
  const value = textOf(props.value);
  /** What is being typed, which may not lead to a video yet. */
  const [text, setText] = useState<string>();
  const typed = text && toVideo(text);
  // Undo changes the value from outside this control.
  const shown = text !== undefined && (!typed || typed === value) ? text : value;
  const unknown = shown.trim() !== "" && !toVideo(shown);
  return (
    <>
      <LabeledField
        label={field.label}
        path={path}
        hint="From YouTube or Vimeo. It plays on your page."
        {...(unknown ? { error: explainIssue("invalid_link", rule) } : messages(props))}
      >
        {(control) => (
          <Input
            {...control}
            type="url"
            inputMode="url"
            placeholder={context.placeholder ?? "https://"}
            value={shown}
            onChange={(event) => {
              const next = event.currentTarget.value;
              setText(next);
              const video = toVideo(next);
              if (video) context.edit(path, video);
              else if (!next.trim()) context.edit(path, "", typing);
            }}
            onBlur={() => {
              if (typed) setText(undefined);
            }}
          />
        )}
      </LabeledField>
      {value && toVideo(value) === value && <StartControl path={path} video={value} context={context} />}
    </>
  );
}

/** From where the video plays. It is part of its address. */
function StartControl({ path, video, context }: { path: string; video: string; context: FormContext }) {
  /** What is being typed, which halfway may not be a time. */
  const [text, setText] = useState<string>();
  /** The address with what is written, if it is a time that fits in it. */
  function from(text: string) {
    const second = text.trim() ? parseTime(text) : 0;
    const address = second === undefined ? undefined : startAt(video, second);
    return address !== undefined && startOf(address) === second ? address : undefined;
  }
  const typed = text === undefined ? undefined : from(text);
  // Undo changes the value from outside this control.
  const shown = text !== undefined && (!typed || typed === video) ? text : formatTime(startOf(video));
  return (
    <LabeledField
      label="Start at"
      path={`${path}-start`}
      hint="In minutes and seconds."
      error={from(shown) ? undefined : "Write minutes and seconds, such as 1:30."}
    >
      {(control) => (
        <Input
          {...control}
          className="w-24 tabular-nums"
          value={shown}
          onChange={(event) => {
            const next = event.currentTarget.value;
            setText(next);
            const address = from(next);
            if (address) context.edit(path, address, typing);
          }}
          // Anything unreadable goes back to the last value, which is the saved one.
          onBlur={() => setText(undefined)}
        />
      )}
    </LabeledField>
  );
}

function MediaControl(props: ControlProps<RuleOf<"media">>) {
  const { path, field, value, context } = props;
  return (
    <LabeledField label={field.label} path={path} {...messages(props)}>
      {(control) => (
        <ImageField
          control={control}
          label={field.label}
          id={typeof value === "string" ? value : ""}
          onChange={(id) => context.edit(path, id)}
          onExpired={context.expire}
        />
      )}
    </LabeledField>
  );
}

function ListControl(props: ControlProps<RuleOf<"list">>) {
  const { path, field, rule, context } = props;
  const items = Array.isArray(props.value) ? (props.value as Record<string, unknown>[]) : [];
  const image = Object.entries(rule.fields).find(([, { rule }]) => rule.kind === "media")?.[0];
  return (
    <Items
      path={path}
      label={field.label}
      {...messages(props)}
      items={items}
      max={rule.maxItems}
      addLabel="Add"
      create={() => emptyItem(rule.fields)}
      onChange={(items) => context.edit(path, items)}
      adding={
        image === undefined
          ? undefined
          : (add) => (
              <AddImages
                room={rule.maxItems - items.length}
                onAdd={(ids) => add(ids.map((id) => ({ ...emptyItem(rule.fields), [image]: id })))}
                onExpired={context.expire}
              />
            )
      }
    >
      {(item, path) =>
        Object.entries(rule.fields).map(([name, child]) => (
          <FieldControl key={name} path={`${path}.${name}`} field={child} value={item[name]} context={context} />
        ))
      }
    </Items>
  );
}

function QuestionsControl(props: ControlProps<RuleOf<"questions">>) {
  const { path, field, rule, context } = props;
  const questions = Array.isArray(props.value) ? (props.value as Question[]) : [];
  const answerable = !questions.length || questions.some(({ kind }) => kind === "email" || kind === "phone");
  return (
    <Items
      path={path}
      label={field.label}
      notice={answerable ? undefined : "Without an email or a phone number you will not be able to reply."}
      {...messages(props)}
      items={questions}
      max={rule.maxItems}
      addLabel="Add question"
      create={newQuestion}
      onChange={(next) => context.edit(path, next)}
      keyOf={({ id }) => id}
    >
      {(question, path) => {
        const { kind, label, required, options } = question;
        return (
          <>
            <FieldControl path={`${path}.label`} field={questionFields.label} value={label} context={context} />
            <FieldControl path={`${path}.kind`} field={questionFields.kind} value={kind} context={context} />
            {kind === "choice" && (
              <OptionsControl
                path={`${path}.options`}
                options={options}
                context={{
                  ...context,
                  edit(place, next, options) {
                    // What each one is called in other languages goes along.
                    const translated = Object.keys(question).some((key) => key.startsWith("@"));
                    if (translated) context.edit(path, withOptions(question, next as string[]), options);
                    else context.edit(place, next, options);
                  },
                }}
              />
            )}
            <RequiredControl path={`${path}.required`} checked={required} context={context} />
          </>
        );
      }}
    </Items>
  );
}

function ColumnsControl(props: ControlProps<RuleOf<"columns">>) {
  const { path, field, value, context } = props;
  if (!context.columns) return null;
  const columns = Array.isArray(value) ? (value as Column[]) : [];
  return (
    <ColumnsField
      path={path}
      label={field.label}
      columns={columns}
      wrong={context.wrong}
      {...messages(props)}
      notice={messages(props).notice && "Add something to a column to be able to publish."}
      {...context.columns}
    />
  );
}

function OptionsControl({
  path,
  options,
  context,
}: {
  path: string;
  options: readonly string[];
  context: FormContext;
}) {
  /** What is being typed, with its empty lines. */
  const [text, setText] = useState<string>();
  // Undo changes the value from outside this control.
  const shown = text !== undefined && equal(parseOptions(text), options) ? text : options.join("\n");
  const local =
    options.length > LIMITS.options
      ? "too_many_items"
      : options.some((o) => [...o].length > LIMITS.option) && "too_long";
  const code = context.issue(path) ?? local;
  const error =
    code === "too_many_items"
      ? `It accepts ${LIMITS.options} at most.`
      : code === "too_long"
        ? `Each option accepts ${LIMITS.option} characters at most.`
        : undefined;
  return (
    <LabeledField
      label={questionFields.options.label}
      path={path}
      hint="One per line."
      error={error}
      notice={options.length ? undefined : "Write at least one to be able to publish."}
    >
      {(control) => (
        <Textarea
          {...control}
          value={shown}
          onChange={(event) => {
            const next = event.currentTarget.value;
            setText(next);
            context.edit(path, parseOptions(next), typing);
          }}
          // Empty lines are not removed on leaving: that would move what is below in the middle of a click.
        />
      )}
    </LabeledField>
  );
}

function RequiredControl({ path, checked, context }: { path: string; checked: boolean; context: FormContext }) {
  const id = useId();
  return (
    <Field orientation="horizontal" data-field={path}>
      <Checkbox id={id} checked={checked} onCheckedChange={(next) => context.edit(path, next === true)} />
      <FieldLabel htmlFor={id} className="font-normal">
        Required
      </FieldLabel>
    </Field>
  );
}
