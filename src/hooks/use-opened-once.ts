import { useState } from "react";

/**
 * True from the first time `open` is true onwards. Lets a page skip mounting
 * a heavy dialog (and the requests it makes) until someone opens it, while
 * keeping it mounted afterwards so its closing animation still plays.
 */
export function useOpenedOnce(open: boolean): boolean {
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  return opened || open;
}
