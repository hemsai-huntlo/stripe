import { EventEmitter } from "node:events";
import { LOW_THRESHOLD_CREDITS } from "../config/pricing.js";

export type BalanceEvent = { balance: number; isLow: boolean };
export type TopupStartedEvent = { credits: number };
export type TopupSucceededEvent = { credits: number; balance: number };
export type TopupFailedEvent = { reason: string; topUpLink: string | null };

export type CustomerBusEvent =
  | { type: "balance"; data: BalanceEvent }
  | { type: "topup_started"; data: TopupStartedEvent }
  | { type: "topup_succeeded"; data: TopupSucceededEvent }
  | { type: "topup_failed"; data: TopupFailedEvent };

const buses = new Map<string, EventEmitter>();

function busFor(customerId: string): EventEmitter {
  let bus = buses.get(customerId);
  if (!bus) {
    bus = new EventEmitter();
    bus.setMaxListeners(100);
    buses.set(customerId, bus);
  }
  return bus;
}

export function emitBalance(customerId: string, balance: number): void {
  const data: BalanceEvent = {
    balance,
    isLow: balance < LOW_THRESHOLD_CREDITS,
  };
  busFor(customerId).emit("event", { type: "balance", data } satisfies CustomerBusEvent);
}

export function emitTopupStarted(customerId: string, credits: number): void {
  busFor(customerId).emit("event", {
    type: "topup_started",
    data: { credits },
  } satisfies CustomerBusEvent);
}

export function emitTopupSucceeded(
  customerId: string,
  credits: number,
  balance: number,
): void {
  busFor(customerId).emit("event", {
    type: "topup_succeeded",
    data: { credits, balance },
  } satisfies CustomerBusEvent);
  emitBalance(customerId, balance);
}

export function emitTopupFailed(
  customerId: string,
  reason: string,
  topUpLink: string | null,
): void {
  busFor(customerId).emit("event", {
    type: "topup_failed",
    data: { reason, topUpLink },
  } satisfies CustomerBusEvent);
}

/** Subscribe to ledger/SSE events for a customer. Returns an unsubscribe fn. */
export function onCustomerEvent(
  customerId: string,
  handler: (event: CustomerBusEvent) => void,
): () => void {
  const bus = busFor(customerId);
  const listener = (event: CustomerBusEvent) => handler(event);
  bus.on("event", listener);
  return () => {
    bus.off("event", listener);
  };
}
