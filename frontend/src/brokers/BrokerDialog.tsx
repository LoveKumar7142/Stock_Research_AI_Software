import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export function BrokerDialog({
  title,
  close,
  children,
  busy = false,
}: {
  title: string;
  close: () => void;
  busy?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="brokerDialog"
      aria-labelledby="broker-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="brokerDialogHead">
        <h2 id="broker-dialog-title">{title}</h2>
        <button
          className="iconBtn"
          aria-label="Close dialog"
          onClick={close}
          disabled={busy}
        >
          <X size={18} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
