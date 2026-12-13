import { cast, activity } from "./activity.mjs";
import { day, rooms, staff } from "./day.mjs";
import { design } from "./layout.mjs";
import { subCEO, visit } from "./visit.mjs";

export const chapters = [
  { id: "brief", frame: 0, room: "all" },
  { id: "plan", frame: 1, room: "ceo" },
  { id: "team", frame: 2, room: "sun" },
  { id: "hiring", frame: 2, room: "sun" },
  { id: "floors", frame: 2, room: "ceo", seconds: 26 },
  { id: "work", frame: 3, room: "desks" },
  { id: "design", frame: 3, room: "all" },
  { id: "review", frame: 4, room: "desks" },
  { id: "finish", frame: 5, room: "break" },
];

export function player(reduced, itinerary = chapters) {
  const last = itinerary.length - 1;
  return {
    index: 0,
    elapsed: 0,
    paused: reduced,
    auto: false,
    go(index) {
      this.index = Math.min(last, Math.max(0, index));
      this.elapsed = 0;
      if (this.index === last) this.auto = false;
    },
    restart() {
      this.go(0);
      this.paused = reduced;
      this.auto = false;
    },
    togglePause() {
      this.paused = !this.paused;
    },
    toggleAuto() {
      if (this.index === last) this.go(0);
      this.auto = !this.auto;
      if (this.auto) {
        this.paused = false;
        this.elapsed = 0;
      }
    },
    motion(preference) {
      reduced = preference;
      if (reduced) {
        this.paused = true;
        this.auto = false;
      }
    },
    tick(dt) {
      if (this.paused) return;
      this.elapsed += dt;
      if (this.auto && this.elapsed >= (itinerary[this.index].seconds ?? 16))
        this.go(this.index + 1);
    },
  };
}

export function shortcut({ key, target, altKey, ctrlKey, metaKey, shiftKey }) {
  if (
    target?.isContentEditable ||
    ["INPUT", "SELECT", "TEXTAREA"].includes(target?.tagName)
  )
    return;
  if (altKey || ctrlKey || metaKey || shiftKey) return;
  if (key === " " && ["BUTTON", "SUMMARY"].includes(target?.tagName)) return;
  return new Map([
    ["ArrowRight", "next"],
    ["ArrowLeft", "back"],
    [" ", "pause"],
    ["Home", "restart"],
    ["End", "last"],
    ["Escape", "overview"],
  ]).get(key);
}

// A chapter is self-contained, including when opened out of order or paused.
export function shot(frames, chapter, elapsed, paused, alternate, team = {}) {
  const people = cast(frames[chapter.frame]).map((p) => ({
    ...p,
    name: team.names?.[p.id - 1] ?? staff[p.id - 1].name,
    title: team.roles?.[p.id - 1] ?? staff[p.id - 1].title,
    color: team.colors?.[p.id - 1] ?? p.color,
  }));
  const style = design(
    alternate
      ? {
          wood: "#d9ad84",
          sofa: "#526dae",
          wall: "#bea5d7",
          sun: "circle",
          moon: "square",
          sunChair: "#75486c",
          moonChair: "#e0953d",
          bouquet: true,
        }
      : team.style,
  );
  const travelling = chapter.id === "floors";
  const colleagues = team.floor && team.id !== "dev" ? people.slice(1) : [];
  const mainStaff =
    travelling && team.headquarters
      ? people.map((p, i) => ({
          ...p,
          title: team.headquarters[i],
          color: staff[i].color ?? p.color,
        }))
      : people;
  let intro,
    motion,
    upstairs,
    trip,
    stops,
    travelTime,
    visitor,
    floor,
    destination,
    stopName;
  // Conservar la parada o la fase del trayecto cuando cambia el aforo.
  function locate(main, upper) {
    if (motion && floor === main && destination === upper) return;
    floor = main;
    destination = upper;
    intro = chapter.frame === 0 && day(style, main);
    function positions(site) {
      const state = activity(style, site);
      state.update(people, true, travelling);
      if (!paused && !travelling) state.update(people);
      return state;
    }
    motion = positions(main);
    if (!travelling) return;
    upstairs = colleagues.length && upper ? positions(upper) : motion;
    const previous = trip;
    trip = visit(1, "both", main && upper ? { main, upper } : undefined);
    stops = {
      outbound: 10,
      meeting: trip.meeting + 2.6,
      return: trip.duration - 1,
    };
    if (!previous || stopName)
      travelTime = stops[stopName ?? (paused ? "meeting" : "outbound")];
    else if (travelTime < previous.meeting)
      travelTime *= trip.meeting / previous.meeting;
    else if (travelTime <= previous.meeting + 5.6)
      travelTime += trip.meeting - previous.meeting;
    else {
      const remaining =
        (previous.duration - travelTime) /
        (previous.duration - previous.meeting - 5.6);
      travelTime =
        trip.duration -
        Math.max(0, remaining) * (trip.duration - trip.meeting - 5.6);
    }
    visitor = trip.at(travelTime);
  }
  locate();
  const frame = {
    locate,
    people,
    style,
    // The camera follows the actual meeting or desk poses of this snapshot.
    room: rooms.find(
      (r) =>
        r.id ===
        (trip
          ? "ceo"
          : chapter.room === "all"
            ? "all"
            : ["all", "ceo", "sun", "desks", "desks", "break"][chapter.frame]),
    ),
    mode: trip ? "both" : undefined,
    get phase() {
      if (!trip) return "";
      if (visitor.action === "talk") return "Entrega";
      return travelTime < trip.meeting ? "Ida" : "Vuelta";
    },
    get upper() {
      return !!visitor?.floor;
    },
    get staff() {
      return this.upper
        ? [subCEO, ...colleagues]
        : trip
          ? [...mainStaff, subCEO]
          : people;
    },
    sample(person) {
      if (person.id === subCEO.id) return visitor;
      return intro
        ? intro(person, elapsed)
        : (this.upper ? upstairs : motion).pose(person.id);
    },
    cards() {
      if (visitor?.card)
        return [
          {
            to: 9,
            sender: motion.pose(1),
            recipient: visitor,
            progress: visitor.card,
          },
        ];
      return trip ? [] : motion.cards;
    },
    stop(name) {
      stopName = name;
      travelTime = stops[name];
      visitor = trip.at(travelTime);
    },
    step(dt) {
      elapsed += dt;
      motion.step(dt);
      if (trip) {
        stopName = undefined;
        if (upstairs !== motion) upstairs.step(dt);
        travelTime += dt * 1.8;
        visitor = trip.at(travelTime);
      }
    },
  };
  return frame;
}
