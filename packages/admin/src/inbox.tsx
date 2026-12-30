import type { Submission } from "@inkrivet/client/studio";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@inkrivet/ui/components/alert-dialog";
import { Badge } from "@inkrivet/ui/components/badge";
import { Button } from "@inkrivet/ui/components/button";
import { Spinner } from "@inkrivet/ui/components/spinner";
import { cn } from "cn";
import { ChevronDown, Mail, MailOpen, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { api } from "./api.ts";
import { ErrorText, Failure } from "./failure.tsx";
import { FullDialog } from "./full-dialog.tsx";
import { Retention } from "./retention.tsx";
import { useRequest } from "./use-request.ts";

const dates = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });

interface MessagesProps {
  /** Can change how long they are kept. */
  isOwner: boolean;
  /** How many are unread. */
  onUnread: (count: number) => void;
  /** The session expired. */
  onExpired: () => void;
}

interface InboxProps extends MessagesProps {
  open: boolean;
  onClose: () => void;
  /** Already closed: time to set the focus. */
  onClosed: () => void;
}

/** What visitors sent with the forms of the site. */
export function Inbox({ open, onClose, onClosed, ...props }: InboxProps) {
  return (
    <FullDialog
      title="Messages"
      description="What people write to you in the forms of the site."
      open={open}
      onClose={onClose}
      onClosed={onClosed}
      className="h-[calc(100dvh-4rem)] sm:max-w-2xl"
    >
      <Messages {...props} />
    </FullDialog>
  );
}

function Messages({ isOwner, onUnread, onExpired }: MessagesProps) {
  const [messages, setMessages] = useState<Submission[]>();
  const [more, setMore] = useState<number | null>(null);
  const [days, setDays] = useState<number | null>(null);
  const [opened, setOpened] = useState<number>();
  const { busy: loading, problem, setProblem, fail, run } = useRequest(onExpired);
  const [announcement, announce] = useState("");
  const list = useRef<HTMLUListElement>(null);
  const unread = useRef(0);

  function count(next: number) {
    unread.current = Math.max(0, next);
    onUnread(unread.current);
  }

  const load = (before?: number) =>
    run(async () => {
      const reply = await api.submissions(before);
      setMessages((known = []) => [...(before ? known : []), ...reply.submissions]);
      setMore(reply.next);
      setDays(reply.retentionDays);
      count(reply.unread);
    });
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when opened
  useEffect(() => void load(), []);

  async function mark(message: Submission, read: boolean) {
    const show = (value: boolean) =>
      setMessages((all) => all?.map((item) => (item.id === message.id ? { ...item, read: value } : item)));
    show(read);
    setProblem("");
    try {
      await api.markSubmission(message.id, read);
      count(unread.current + (read ? -1 : 1));
    } catch (error) {
      show(!read);
      fail(error);
    }
  }

  function toggle(message: Submission) {
    const opening = opened !== message.id;
    setOpened(opening ? message.id : undefined);
    if (opening && !message.read) void mark(message, true);
  }

  function removed(message: Submission) {
    const index = messages!.indexOf(message);
    flushSync(() => {
      setMessages(messages!.filter(({ id }) => id !== message.id));
      setOpened(undefined);
      announce("Message deleted");
    });
    if (!message.read) count(unread.current - 1);
    // Its button disappeared: the focus moves to whichever takes its place.
    const rows = list.current?.querySelectorAll<HTMLElement>("[data-message]");
    (rows?.[Math.min(index, rows.length - 1)] ?? list.current)?.focus();
  }

  function retained(days: number | null, deleted: number) {
    setDays(days);
    announce(deleted ? `Retention saved. Messages deleted: ${deleted}` : "Retention saved");
    if (!deleted) return;
    setOpened(undefined);
    void load();
  }

  if (!messages) {
    return (
      <div className="grid flex-1 place-content-center p-6">
        {problem ? (
          <Failure problem={problem} onRetry={() => load()} />
        ) : (
          <Spinner className="size-6" aria-label="Loading the messages" />
        )}
      </div>
    );
  }
  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ErrorText className="border-b p-4">{problem}</ErrorText>
        <ul ref={list} aria-label="Messages" tabIndex={-1} className="divide-y outline-none">
          {messages.map((message) => (
            <Message
              key={message.id}
              message={message}
              open={opened === message.id}
              onToggle={() => toggle(message)}
              onMark={(read) => mark(message, read)}
              onRemoved={() => removed(message)}
              onExpired={onExpired}
            />
          ))}
        </ul>
        {messages.length === 0 && !more && (
          <p className="p-10 text-center text-muted-foreground">
            There are no messages yet. They will show up here when someone fills in a form on your published site.
          </p>
        )}
        {more && (
          <div className="p-4">
            <Button variant="outline" className="w-full" disabled={loading} onClick={() => load(more)}>
              {loading && <Spinner />} Show older
            </Button>
          </div>
        )}
        <span role="status" className="sr-only">
          {announcement}
        </span>
      </div>
      <Retention days={days} allowed={isOwner} onChanged={retained} onExpired={onExpired} />
    </>
  );
}

interface MessageProps {
  message: Submission;
  open: boolean;
  onToggle: () => void;
  onMark: (read: boolean) => void;
  onRemoved: () => void;
  onExpired: () => void;
}

function Message({ message, open, onToggle, onMark, onRemoved, onExpired }: MessageProps) {
  const { id, answers, read } = message;
  const email = answers.find(({ kind }) => kind === "email")?.value;
  const [first, ...rest] = answers;
  // The longest one is usually what they want to say.
  const excerpt = rest.toSorted((a, b) => b.value.length - a.value.length)[0]?.value;
  return (
    <li>
      <button
        type="button"
        data-message
        aria-expanded={open}
        aria-controls={`message-${id}`}
        onClick={onToggle}
        className="flex w-full items-start gap-3 p-4 text-left outline-none hover:bg-accent/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
      >
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="flex items-center gap-2">
            <span className={cn("truncate", !read && "font-semibold")}>{first?.value ?? "No answers"}</span>
            {!read && <Badge>New</Badge>}
          </span>
          {!open && excerpt && <span className="truncate text-sm text-muted-foreground">{excerpt}</span>}
          <span className="text-xs text-muted-foreground">
            {dates.format(new Date(message.sentAt))} · {message.form} on {message.page}
          </span>
        </span>
        <ChevronDown aria-hidden className={cn("mt-1 size-4 shrink-0 text-muted-foreground", open && "rotate-180")} />
      </button>
      <div id={`message-${id}`} hidden={!open} className="px-4 pt-2 pb-4">
        <dl className="grid gap-3 text-sm">
          {answers.map(({ label, kind, value }, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the answers of a message do not change
            <div key={index} className="grid gap-0.5">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="wrap-anywhere whitespace-pre-line">
                {kind === "phone" ? (
                  <a href={`tel:${value.replace(/[^+\d]/g, "")}`} className="underline underline-offset-4">
                    {value}
                  </a>
                ) : (
                  value
                )}
              </dd>
            </div>
          ))}
        </dl>
        <div className="mt-4 flex flex-wrap gap-2">
          {email && (
            <Button asChild>
              {/* A visitor wrote it: unencoded, it could add recipients. */}
              <a href={`mailto:${encodeURIComponent(email)}`}>
                <Mail /> Reply
              </a>
            </Button>
          )}
          <Button variant="outline" onClick={() => onMark(!read)}>
            <MailOpen /> {read ? "Mark as unread" : "Mark as read"}
          </Button>
          <Remove id={id} onRemoved={onRemoved} onExpired={onExpired} />
        </div>
      </div>
    </li>
  );
}

function Remove({ id, onRemoved, onExpired }: { id: number; onRemoved: () => void; onExpired: () => void }) {
  const [open, setOpen] = useState(false);
  const { busy, problem, setProblem, run } = useRequest(onExpired);
  const gone = useRef(false);

  async function remove() {
    await run(
      async () => {
        await api.deleteSubmission(id);
        gone.current = true;
      },
      // Someone else already deleted it, or the answer got lost.
      (code) => (gone.current = code === "not_found"),
    );
    if (gone.current) setOpen(false);
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        setProblem("");
        setOpen(next);
      }}
    >
      <AlertDialogTrigger asChild>
        <Button variant="ghost" className="ml-auto text-destructive">
          <Trash2 /> Delete
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent
        onCloseAutoFocus={(event) => {
          if (!gone.current) return;
          event.preventDefault();
          onRemoved();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this message?</AlertDialogTitle>
          <AlertDialogDescription>
            It is deleted forever, for every account. This cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <ErrorText>{problem}</ErrorText>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <Button variant="destructive" onClick={remove} disabled={busy}>
            {busy && <Spinner />}
            Delete
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
