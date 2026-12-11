// ConfirmHost — the one in-app confirmation dialog (see lib/confirm.ts).
// Built on Modal, so it inherits the focus trap, Escape, backdrop dismissal,
// role="dialog"/aria-modal, aria-labelledby (the title) and focus restore to
// whatever opened it. On top of that: initial focus goes to Cancel, the safe
// choice, never to the destructive button.
import React, { useEffect, useId, useSyncExternalStore } from "react";
import {
  currentConfirmRequest, registerConfirmHost, settleConfirm, subscribeConfirm,
} from "../../lib/confirm";
import { Button } from "./button";
import { Modal } from "./modal";

export function ConfirmHost() {
  useEffect(() => registerConfirmHost(), []);
  const request = useSyncExternalStore(subscribeConfirm, currentConfirmRequest, () => undefined);
  return request ? <ConfirmDialog key={request.id} request={request} /> : null;
}

export function ConfirmDialog({ request, onSettle = settleConfirm }: {
  request: { id: number; title: string; message: string; confirmLabel: string; cancelLabel?: string; tone?: "danger" | "default" };
  onSettle?: (id: number, confirmed: boolean) => void;
}) {
  const messageId = useId();
  const cancel = () => onSettle(request.id, false);
  return (
    <Modal
      open
      title={request.title}
      onClose={cancel}
      width={460}
      describedBy={messageId}
      footer={
        <>
          {/* autoFocus lands before Modal's focus trap looks for a starting point (it keeps focus already inside) */}
          <Button variant="ghost" onClick={cancel} autoFocus>{request.cancelLabel ?? "Cancel"}</Button>
          <Button variant={request.tone === "default" ? "primary" : "danger"} onClick={() => onSettle(request.id, true)}>
            {request.confirmLabel}
          </Button>
        </>
      }
    >
      <p className="confirm-message" id={messageId}>{request.message}</p>
    </Modal>
  );
}
