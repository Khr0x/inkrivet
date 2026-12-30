import type { SessionInfo } from "@inkrivet/client/studio";
import { Button } from "@inkrivet/ui/components/button";
import { FieldError, FieldGroup } from "@inkrivet/ui/components/field";
import { Input } from "@inkrivet/ui/components/input";
import { Spinner } from "@inkrivet/ui/components/spinner";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { api, codeOf, explain } from "./api.ts";
import { LabeledField } from "./labeled-field.tsx";
import logo from "./logo.svg?url";
import { navigate, pathTo } from "./route.ts";

const MIN_PASSWORD = 8;

export function Screen({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-sm content-center gap-6 px-5 py-10">
      <title>{`${title} · InkRivet`}</title>
      <img src={logo} alt="InkRivet" className="h-11" />
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {children}
    </main>
  );
}

/** Sending a form, with its error and without double submissions. */
function useSubmit(action: (form: FormData) => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action(new FormData(event.currentTarget));
    } catch (cause) {
      setError(explain(cause));
    } finally {
      setBusy(false);
    }
  }
  const alert = <FieldError>{error}</FieldError>;
  return { busy, setError, alert, onSubmit };
}

interface LoginFormProps {
  email?: string;
  onSession: (session: SessionInfo) => void;
}

export function LoginForm({ email, onSession }: LoginFormProps) {
  const { busy, alert, onSubmit } = useSubmit(async (form) => {
    const body = { email: String(form.get("email")), password: String(form.get("password")) };
    onSession(await api.login(body));
  });
  return (
    <form onSubmit={onSubmit}>
      <FieldGroup className="gap-5">
        <LabeledField label="Email">
          {(props) => (
            <Input
              {...props}
              name="email"
              type="email"
              autoComplete="username"
              defaultValue={email}
              autoFocus={!email}
              required
            />
          )}
        </LabeledField>
        <LabeledField label="Password">
          {(props) => (
            <Input
              {...props}
              name="password"
              type="password"
              autoComplete="current-password"
              autoFocus={!!email}
              required
            />
          )}
        </LabeledField>
        {alert}
        <Button type="submit" disabled={busy}>
          {busy && <Spinner />}
          Sign in
        </Button>
      </FieldGroup>
    </form>
  );
}

export const Login = ({ onSession }: Pick<LoginFormProps, "onSession">) => (
  <Screen title="Sign in to your site">
    <LoginForm onSession={onSession} />
    <p className="text-sm text-muted-foreground">Forgot your password? Ask whoever manages the site for a new link.</p>
  </Screen>
);

/** The invitation link carries the token after `#`. */
export function Invitation({ onSession }: Pick<LoginFormProps, "onSession">) {
  const [token] = useState(() => location.hash.slice(1));
  const [email, setEmail] = useState<string>();
  const [failure, setFailure] = useState("");

  useEffect(() => {
    api.invitation(token).then(
      (invitation) => setEmail(invitation.email),
      (error: unknown) => setFailure(explain(error)),
    );
  }, [token]);

  const { busy, setError, alert, onSubmit } = useSubmit(async (form) => {
    const password = String(form.get("password"));
    if ([...password].length < MIN_PASSWORD) return setError(`Use at least ${MIN_PASSWORD} characters.`);
    if (password !== form.get("repeat")) return setError("The passwords do not match.");
    try {
      const session = await api.setPassword({ token, password });
      navigate(pathTo(), { replace: true });
      onSession(session);
    } catch (error) {
      if (codeOf(error) === "gone") setFailure(explain(error));
      throw error;
    }
  });

  if (failure) {
    return (
      <Screen title="This link does not work">
        <p>{failure}</p>
        <Button variant="outline" asChild>
          <a href={pathTo()}>I already have a password</a>
        </Button>
      </Screen>
    );
  }
  if (!email) return <Loading />;
  return (
    <Screen title="Create your password">
      <form onSubmit={onSubmit}>
        <FieldGroup className="gap-5">
          <LabeledField label="Email">
            {(props) => <Input {...props} name="email" type="email" autoComplete="username" value={email} readOnly />}
          </LabeledField>
          <LabeledField label="Password" hint={`At least ${MIN_PASSWORD} characters. A short sentence works well.`}>
            {(props) => (
              <Input {...props} name="password" type="password" autoComplete="new-password" autoFocus required />
            )}
          </LabeledField>
          <LabeledField label="Repeat the password">
            {(props) => <Input {...props} name="repeat" type="password" autoComplete="new-password" required />}
          </LabeledField>
          {alert}
          <Button type="submit" disabled={busy}>
            {busy && <Spinner />}
            Save and sign in
          </Button>
        </FieldGroup>
      </form>
    </Screen>
  );
}

export const Loading = () => (
  <div className="grid min-h-dvh place-content-center text-muted-foreground">
    <Spinner className="size-6" aria-label="Loading" />
  </div>
);
