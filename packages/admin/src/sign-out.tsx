import type { Editor } from "@inkrivet/editor";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@inkrivet/ui/components/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@inkrivet/ui/components/dialog";
import { useState } from "react";
import { toast } from "sonner";
import { useStore } from "zustand";
import { LoginForm } from "./access.tsx";
import { api, explain } from "./api.ts";

/** Signing out without losing anything by accident. `dialog` asks if something could not be saved. */
export function useSignOut(editor: Editor, onSignedOut: () => void) {
  const [asking, setAsking] = useState(false);

  async function signOut({ force = false } = {}) {
    await editor.flush();
    if (!force && editor.store.getState().status !== "saved") return setAsking(true);
    try {
      await api.logout();
      onSignedOut();
    } catch (error) {
      toast.error(`Could not sign out. ${explain(error)}`);
    }
  }

  const dialog = (
    <AlertDialog open={asking} onOpenChange={setAsking}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
          <AlertDialogDescription>Changes that have not been saved will be lost.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep editing</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => signOut({ force: true })}>
            Leave and lose them
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return { signOut: () => signOut(), dialog };
}

/** The session expired: signing in again without leaving the panel. */
export function SignInAgain({ editor, email }: { editor: Editor; email: string }) {
  const expired = useStore(editor.store, ({ status }) => status === "signedOut");
  return (
    // Without `onOpenChange`: there is no going on without signing in.
    <Dialog open={expired}>
      <DialogContent showCloseButton={false} className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Your session expired</DialogTitle>
          <DialogDescription>Sign in again. Your changes are still here.</DialogDescription>
        </DialogHeader>
        <LoginForm email={email} onSession={() => editor.resume()} />
      </DialogContent>
    </Dialog>
  );
}
