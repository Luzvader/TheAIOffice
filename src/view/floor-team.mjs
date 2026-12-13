import { staff } from "./day.mjs";

// The local cast is independent of the human worker. Derive a stable seat
// from the task ID, even when another task moves or the list is reordered.
const seats = [3, 4, 7, 8];
function seat(id) {
  let index = 0;
  for (const char of id) index = (index * 31 + char.charCodeAt(0)) >>> 0;
  const mixed = (index ^ (index >>> 5) ^ (index >>> 16)) >>> 0;
  return seats[mixed % seats.length];
}
const states = {
  pending: "planned",
  running: "running",
  review: "review",
  done: "accepted",
};
const priority = ["draft", "accepted", "planned", "review", "running"];

export function crew(floor, team = staff) {
  const links = new Map(team.map(({ id }) => [id, []]));
  const desks = new Map();
  const scene = team.map(({ id, role }) => ({
    desk: id,
    role,
    state: "draft",
    version: 1,
  }));
  const agents = new Map(scene.map((agent) => [agent.desk, agent]));
  function assign(desk, item) {
    links.get(desk).push(item.id);
    const actor = agents.get(desk);
    const state = states[item.state];
    if (priority.indexOf(state) > priority.indexOf(actor.state))
      actor.state = state;
    actor.version = Math.max(actor.version, item.version);
  }
  for (const item of floor.items) {
    if (item.floor !== floor.number || !Object.hasOwn(states, item.state))
      continue;
    const specialist = seat(item.id);
    const review = item.state === "review";
    desks.set(item.id, review ? 5 : specialist);
    assign(1, item);
    assign(specialist < 5 ? 2 : 6, item);
    assign(specialist, item);
    if (review) assign(5, item);
  }
  return { scene, links, desks };
}

export function activeFloor(board, selected) {
  return board.floors.find((f) => f.number === selected) ?? board.floors[0];
}

// Revalidate an open form against the same snapshot used for the scene.
export function validDetail(previous, next, selected, item) {
  if (
    previous.user !== next.user ||
    previous.project !== next.project ||
    previous.manager !== next.manager
  )
    return false;
  const before = previous.floors.find((f) => f.number === selected);
  const after = next.floors.find((f) => f.number === selected);
  if (
    !before ||
    !after ||
    before.expired !== after.expired ||
    JSON.stringify(before.rights) !== JSON.stringify(after.rights)
  )
    return false;
  if (!item) return true;
  return after.items.some(
    (i) =>
      i.floor === selected &&
      i.id === item.id &&
      i.version === item.version &&
      JSON.stringify(i.proposal) === JSON.stringify(item.proposal),
  );
}
