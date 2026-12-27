/**
 * Practice ponds: the same table fold and protocol as room play, with frog bots whose keys live on
 * the device. This module decides what each bot posts next; the widget runs it on a LocalRoom.
 */
import { botAction } from "./bots";
import { type Outgoing, actEvent, duty, holeOf, perform } from "./driver";
import type { FrogClient, Protocol } from "./protocol";
import type { Rng } from "./rng";
import type { Table } from "./table";

export interface Bot {
  mxid: string;
  tier: number;
  client: FrogClient;
  rng: Rng;
}

/** the next event one of the bots owes, with its sender (null when no bot owes anything) */
export function botMove(t: Table, room: string, bots: readonly Bot[], protocol: Protocol): (Outgoing & { sender: string }) | null {
  const h = t.hand;
  if (!h) return null;
  for (const b of bots) {
    const d = duty(t, b.mxid);
    if (!d) continue;
    if (d.step === "act") {
      const hole = holeOf(h, room, b.mxid, b.client);
      if (!hole) continue;
      const a = botAction({ me: b.mxid, hole, board: h.board, bet: h.bet }, b.tier, b.rng);
      return { ...actEvent(t, a), sender: b.mxid };
    }
    return { ...perform(t, room, d, b.client, protocol), sender: b.mxid };
  }
  return null;
}
