export interface RoomView {
  id: string;
  icon: string;
  label: string;
  x: number;
  z: number;
  width: number;
}
export interface Room extends RoomView {
  kind: "ceo" | "meeting" | "desks" | "break";
  number: number;
  w: number;
  d: number;
  door: number;
  aisle: number;
}
export interface Seat {
  desk: number;
  roomId: string;
  x: number;
  z: number;
  angle: number;
}
interface RoomCounts {
  meetings: number;
  breaks: number;
}
interface Chair {
  x: number;
  z: number;
  angle: number;
}
export function meetingFurniture(room: Pick<Room, "w">): {
  length: number;
  chairs: Chair[];
};
export function loungeFurniture(room: Pick<Room, "w">): {
  seats: number;
  extra: Chair[];
};
export interface Site extends RoomCounts {
  limit: number;
  width: number;
  depth: number;
  left: number;
  right: number;
  back: number;
  front: number;
  lane: number;
  aisles: number[];
  rooms: Room[];
  seats: Seat[];
}
export function meetingCount(limit: number): number;
export function roomCounts(limit: number): RoomCounts;
export function roomSummary(counts: RoomCounts, separator?: string): string;
export function officeLayout(
  seed: string,
  limit?: number,
  floor?: number,
): Site;
export function roomViews(site: Site): RoomView[];
export function seatFor(
  site: Site,
  person: { id: number; desk?: number },
  upper?: boolean,
): Seat | undefined;
