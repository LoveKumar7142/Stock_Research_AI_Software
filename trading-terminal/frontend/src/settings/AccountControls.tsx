import { useState } from "react";
import { useDesk } from "../desk/context";
import { request, qc } from "../desk/api";
import { Modal } from "../desk/ui";

export function Profile() {
  const { logout, toast } = useDesk(),
    [current, C] = useState(""),
    [next, N] = useState("");
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await request("password", "POST", { current, next });
          await logout();
        } catch (e) {
          toast((e as Error).message);
        }
      }}
    >
      <label>
        Current password
        <input
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => C(e.target.value)}
          required
        />
      </label>
      <label>
        New password
        <input
          type="password"
          autoComplete="new-password"
          minLength={12}
          value={next}
          onChange={(e) => N(e.target.value)}
          required
        />
      </label>
      <button>Change password</button>
    </form>
  );
}
export function Reset() {
  const [open, O] = useState(false),
    [word, W] = useState(""),
    { toast } = useDesk();
  return (
    <>
      <button
        className="danger"
        onClick={() => {
          W("");
          O(true);
        }}
      >
        Reset paper account
      </button>
      {open && (
        <Modal title="Reset the paper ledger?" onClose={() => O(false)}>
          <p>
            This clears simulated orders, trades and positions and restores your configured starting
            balance.
          </p>
          <label>
            Type RESET PAPER
            <input value={word} onChange={(e) => W(e.target.value)} />
          </label>
          <button
            disabled={word !== "RESET PAPER"}
            onClick={async () => {
              try {
                await request("reset", "POST", { confirm: word }, crypto.randomUUID());
                await qc.invalidateQueries();
                O(false);
                toast("Paper account reset");
              } catch (e) {
                toast((e as Error).message);
              }
            }}
          >
            Confirm reset
          </button>
        </Modal>
      )}
    </>
  );
}
