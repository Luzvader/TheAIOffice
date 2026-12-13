import { staff } from "./day.mjs";
import { capacity, extraStaff } from "./staffing.mjs";
import { mountStaffing } from "./staffing-ui.mjs";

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
  const settings = capacity(staff.length, floor);
  const roster = [...team, ...extraStaff(staff.length, settings)];
  const people = new Map(
    roster.map((person) => [person.desk ?? person.id, person]),
  );
  const links = new Map([...people.keys()].map((desk) => [desk, []]));
  const desks = new Map();
  const scene = roster.map(({ id, desk, role }) => ({
    desk: desk ?? id,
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
  return { scene, links, desks, roster, settings, people };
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

// Keep drafts across polling. The current response, not the outgoing
// command, determines which team belongs to this floor.
export function staffingPanel(host, send, mount = mountStaffing) {
  let active;
  function clear() {
    active?.dispose();
    active = undefined;
    host.hidden = true;
  }
  function update(board, floor) {
    if (!board.manager || floor.expired) return clear();
    const scope = JSON.stringify([board.project, board.user, floor.number]);
    const settings = capacity(staff.length, floor);
    const saved = JSON.stringify(settings);
    if (
      active?.scope === scope &&
      (saved === JSON.stringify(active.confirmed) || saved === active.pending)
    ) {
      active.confirmed = settings;
      return;
    }
    install(scope, floor.number, settings);
  }
  function install(scope, number, settings) {
    clear();
    host.hidden = false;
    const context = { scope, confirmed: settings };
    active = context;
    context.dispose = mount(host, {
      base: staff.length,
      settings,
      async onChange(next) {
        if (active !== context || context.pending) return false;
        context.pending = JSON.stringify(next);
        try {
          const accepted = await send({
            action: "staffing",
            floor: number,
            agentLimit: next.agentLimit,
            agentTeams: next.agentTeams,
            expected: {
              agentLimit: context.confirmed.agentLimit,
              agents: staff.length + context.confirmed.agentTeams.length,
            },
          });
          if (
            active !== context ||
            JSON.stringify(context.confirmed) !== context.pending
          )
            return false;
          // A failed POST can still be followed by a GET that confirms
          // this roster. Rebuild the control from that confirmed state.
          if (!accepted) install(scope, number, next);
          return accepted;
        } finally {
          context.pending = undefined;
        }
      },
    });
  }
  return { update, clear };
}
