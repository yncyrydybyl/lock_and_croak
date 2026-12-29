/**
 * The final capability list (GAME.md §6.4), in one place: net/room.ts requests exactly this at
 * module load, CAPABILITIES.md documents it and a unit test keeps the two in step.
 *
 * Never requested: m.room.message, m.room.encrypted. The power-levels SEND capability is asked
 * for later via MSC2974 (`powerSendCap`), only when an admin presses "Let everyone save".
 */
import { EV } from "@lockcroak/sim";

export const FROG = EV.frog;
export const POWER = "m.room.power_levels";
export const MEMBER = "m.room.member";
/** read only: in room version 12 the creators hold the top power, outside power_levels.users */
export const CREATE = "m.room.create";
/** Element's room widget layout (containers top/right/center; "center" = maximised). */
export const LAYOUT = "io.element.widgets.layout";

/** every custom event type, sent and received on the timeline */
export const TIMELINE_TYPES = [EV.frog, EV.seat, EV.hand, EV.key, EV.shuffle, EV.share, EV.act, EV.reveal, EV.claim, EV.hello, EV.digest] as const;

/**
 * The client that hosts the widget, from the MSC2873 `clientId` URL template variable:
 * io.element.web (Element Web/Desktop), io.element.marcade (Marcade Player), io.element.android.x.
 */
export const clientIdOf = (q: URLSearchParams) => q.get("clientId") ?? q.get("client_id") ?? "";
/** Element's layout event only means something in Element Web/Desktop (or an unknown client). */
export const layoutCapable = (clientId: string) => clientId === "" || clientId === "io.element.web";

export const REQUIRES_CLIENT = "io.element.requires_client";
export const sendState = (type: string, key?: string) => `org.matrix.msc2762.send.state_event:${type}${key !== undefined ? "#" + key : ""}`;
export const receiveState = (type: string, key?: string) => `org.matrix.msc2762.receive.state_event:${type}${key !== undefined ? "#" + key : ""}`;
export const sendEvent = (type: string) => `org.matrix.msc2762.send.event:${type}`;
export const receiveEvent = (type: string) => `org.matrix.msc2762.receive.event:${type}`;

/** the capabilities requested at start, in request order */
export function startCapabilities(clientId: string): string[] {
  const caps = [REQUIRES_CLIENT];
  if (layoutCapable(clientId)) caps.push(sendState(LAYOUT, ""), receiveState(LAYOUT, ""));
  caps.push(sendState(FROG), receiveState(FROG), receiveState(MEMBER), receiveState(POWER, ""), receiveState(CREATE, ""));
  for (const t of TIMELINE_TYPES) caps.push(sendEvent(t), receiveEvent(t));
  return caps;
}

/** requested later (MSC2974) only for the admin "Let everyone save" button */
export const powerSendCap = sendState(POWER, "");
