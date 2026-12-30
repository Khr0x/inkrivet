import "./styles.css";
import type { Draft, Manifest, SessionInfo } from "@inkrivet/client/studio";
import { Button } from "@inkrivet/ui/components/button";
import { Toaster } from "@inkrivet/ui/components/sonner";
import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Invitation, Loading, Login, Screen } from "./access.tsx";
import { api, codeOf, explain } from "./api.ts";
import { ImagesProvider } from "./images.tsx";
import { useRoute } from "./route.ts";
import { Studio } from "./studio.tsx";

type View =
  | { name: "loading" }
  | { name: "login" }
  | { name: "error"; message: string }
  | { name: "studio"; session: SessionInfo; manifest: Manifest; draft: Draft };

function App() {
  const invited = useRoute()[0] === "invitation";
  const [view, setView] = useState<View>({ name: "loading" });

  const load = useCallback(async (opened?: SessionInfo) => {
    setView({ name: "loading" });
    try {
      const session = opened ?? (await api.session());
      const [manifest, draft] = await Promise.all([api.manifest(), api.draft()]);
      setView({ name: "studio", session, manifest, draft });
    } catch (error) {
      setView(codeOf(error) === "unauthenticated" ? { name: "login" } : { name: "error", message: explain(error) });
    }
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: only when opening; accepting the invitation already brings the session
  useEffect(() => {
    if (!invited) void load();
  }, []);

  if (invited) return <Invitation onSession={load} />;
  switch (view.name) {
    case "loading":
      return <Loading />;
    case "login":
      return <Login onSession={load} />;
    case "error":
      return (
        <Screen title="The panel could not be opened">
          <p role="alert">{view.message}</p>
          <Button onClick={() => load()}>Try again</Button>
        </Screen>
      );
    case "studio":
      return (
        <ImagesProvider>
          <Studio {...view} onSignedOut={() => setView({ name: "login" })} />
        </ImagesProvider>
      );
  }
}

createRoot(document.getElementById("studio")!).render(
  <>
    <App />
    <Toaster containerAriaLabel="Notifications" />
  </>,
);
