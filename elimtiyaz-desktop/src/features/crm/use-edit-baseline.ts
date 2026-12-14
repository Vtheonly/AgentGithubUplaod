import { useEffect, useState } from "react";

export const EDIT_CONFLICT = "Cette fiche a changé. Copiez vos modifications puis rouvrez la fiche.";

/** Capture the record once per opening. Keep drafts intact on background refresh. */
export function useEditBaseline<T extends { id: string; updatedAt: string }>(
  open: boolean, id: string | null, live: T | null,
) {
  const [original, setOriginal] = useState<T | null>(null);
  useEffect(() => {
    setOriginal(previous => {
      if (!open || !id) return null;
      if (previous?.id === id) return previous;
      return live?.id === id ? live : null;
    });
  }, [open, id, live]);
  const record = open && original?.id === id ? original : null;
  const stale = !!record && (live?.id !== id || live?.updatedAt !== record.updatedAt);
  return { record, stale };
}
