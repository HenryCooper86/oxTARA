import { useEffect, useRef, useState } from "react";

/** Move focus after a requested record is mounted and the search overlay has closed. */
export function useRecordHeading(selectedId: string | null) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [requestedId, requestFocus] = useState<string | null>(null);
  useEffect(() => {
    if (!requestedId) return;
    if (requestedId !== selectedId) {
      requestFocus(null);
      return;
    }
    const frame = requestAnimationFrame(() => {
      heading.current?.focus();
      requestFocus(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [requestedId, selectedId]);
  return { heading, requestFocus };
}
