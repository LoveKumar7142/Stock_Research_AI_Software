import Decimal from "decimal.js";
import { HttpError, requireThat } from "../infrastructure/errors.js";
import { fetchJSON } from "../integrations/http-client.js";

export const safeInteger = (n) => {
  const value = new Decimal(n).toNumber();
  requireThat(
    Number.isSafeInteger(value),
    422,
    "This allocation exceeds exact monetary precision. Reduce price or quantity.",
  );
  return value;
};

export async function fetchBrokerCash(broker, token) {
  const groww = broker === "groww";
  const url = groww
    ? "https://api.groww.in/v1/margins/detail/user"
    : "https://api.upstox.com/v3/user/get-funds-and-margin";
  try {
    const data = await fetchJSON(url, {
      timeout: 8000,
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/json",
        ...(groww ? { "X-API-VERSION": "1.0" } : { "Api-Version": "3.0" }),
      },
    });
    requireThat(
      String(data.status).toLowerCase() === "success",
      502,
      "Invalid broker response.",
    );
    const available = groww
      ? Decimal.min(
          new Decimal(data.payload.clear_cash),
          new Decimal(data.payload.equity_margin_details.cnc_balance_available),
        )
      : new Decimal(data.data.available_to_trade.cash_available_to_trade.total);
    requireThat(available.isFinite(), 502, "Invalid broker cash.");
    return safeInteger(Decimal.max(0, available.times(100).trunc()));
  } catch (error) {
    if (/HTTP (401|403)\./.test(error.message))
      throw new HttpError(
        403,
        "The broker rejected this session. Obtain a fresh access token.",
      );
    throw new HttpError(
      502,
      "Could not verify available cash with the broker. Retry the balance check.",
    );
  }
}
