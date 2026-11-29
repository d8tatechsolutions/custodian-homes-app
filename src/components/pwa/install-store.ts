/**
 * Holds the browser's install offer (Chrome, Edge, Samsung Internet, Opera on
 * Android) from the moment it fires, so the landing-page pop-up can use it
 * even if the offer arrived before the pop-up mounted.
 */
export interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

type Listener = () => void;

let deferred: InstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<Listener>();

function emit() {
  for (const listener of listeners) listener();
}

export const installStore = {
  get offer(): InstallPromptEvent | null {
    return deferred;
  },
  get installed(): boolean {
    return installed;
  },
  setOffer(event: InstallPromptEvent | null) {
    deferred = event;
    emit();
  },
  markInstalled() {
    installed = true;
    deferred = null;
    emit();
  },
  /** Test helper: back to the first-visit state. */
  reset() {
    deferred = null;
    installed = false;
  },
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
