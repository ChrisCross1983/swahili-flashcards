"use client";

import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

export default function TranslatorAccountBoundary({
  initialOwnerId,
  children,
}: {
  initialOwnerId: string;
  children: (ownerId: string, isCurrentOwner: () => boolean) => ReactNode;
}) {
  const ownerRef = useRef<string | null>(null);
  const [scope, setScope] = useState<{ ownerId: string; generation: number } | null>(null);
  const generation = useRef(0);

  useEffect(() => {
    const supabase = supabaseBrowser();
    let active = true;
    let authRevision = 0;
    const setOwner = (ownerId: string | null) => {
      if (!active || ownerRef.current === ownerId) return;
      ownerRef.current = ownerId;
      generation.current++;
      setScope(ownerId ? { ownerId, generation: generation.current } : null);
    };
    const verify = (expectedOwner: string) => {
      const revision = ++authRevision;
      void supabase.auth.getUser().then(({ data, error }) => {
        if (!active || revision !== authRevision) return;
        const id = error ? null : data.user?.id ?? null;
        setOwner(expectedOwner === id ? id : null);
      }).catch(() => {
        if (revision === authRevision) setOwner(null);
      });
    };
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      const id = session?.user.id ?? null;
      if (!id) {
        authRevision++;
        setOwner(null);
      } else if (id !== ownerRef.current) {
        setOwner(null);
        // Supabase auth callbacks run inside its lock. Verify outside it.
        const revision = ++authRevision;
        setTimeout(() => {
          if (active && revision === authRevision) verify(id);
        }, 0);
      }
    });
    verify(initialOwnerId);
    const checkVisibleOwner = () => {
      if (!document.hidden && ownerRef.current) verify(ownerRef.current);
    };
    document.addEventListener("visibilitychange", checkVisibleOwner);
    return () => {
      active = false;
      ownerRef.current = null;
      subscription.unsubscribe();
      document.removeEventListener("visibilitychange", checkVisibleOwner);
    };
  }, [initialOwnerId]);

  if (!scope) return null;
  return (
    <Fragment key={scope.generation}>
      {children(scope.ownerId, () =>
        ownerRef.current === scope.ownerId && generation.current === scope.generation,
      )}
    </Fragment>
  );
}
