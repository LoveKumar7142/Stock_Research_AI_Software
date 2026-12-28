import { createContext, useContext } from "react";
import type { Instrument, Session, TicketInit } from "./models";

type Desk = {
  session: Session;
  logout: () => void;
  instruments: Instrument[];
  online: boolean;
  ticket: (t: TicketInit) => void;
  details: (i: Instrument) => void;
  toast: (s: string) => void;
};
export const Context = createContext<Desk>(null!);
export const useDesk = () => useContext(Context);
