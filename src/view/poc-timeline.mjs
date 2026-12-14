import { player } from "./tour.mjs";

// The office may animate while a decision is pending. Only the dedicated
// approval control can move the simulation past that point for the first time.
export function projectRun(plan, reduced) {
  const { steps } = plan;
  const decision = steps.findIndex((s) => s.gate);
  if (decision < 0 || steps.at(-1).gate) throw new RangeError("DECISION");
  const finalDecision = steps.findLastIndex((s) => s.gate);
  const itinerary = steps.map((step) => ({ seconds: step.preview ? 12 : 9 }));
  const clock = player(reduced, itinerary);
  let reached = 0,
    deferred = false,
    continuous = !reduced;
  function sync() {
    reached = Math.max(reached, clock.index);
    clock.auto = continuous && !project.waiting && !project.complete;
  }
  function go(index) {
    clock.go(index);
    sync();
    return true;
  }
  const project = {
    plan,
    get index() {
      return clock.index;
    },
    get current() {
      return steps[clock.index];
    },
    get elapsed() {
      return clock.elapsed;
    },
    get paused() {
      return clock.paused;
    },
    get auto() {
      return clock.auto;
    },
    get furthest() {
      return reached;
    },
    get waiting() {
      return !!this.current.gate && clock.index === reached && !deferred;
    },
    get approved() {
      return reached > finalDecision;
    },
    get deferred() {
      return deferred;
    },
    get outcome() {
      return deferred
        ? "Proyecto en espera. No se han ejecutado las fases posteriores."
        : plan.outcome;
    },
    get complete() {
      return clock.index === (deferred ? reached : steps.length - 1);
    },
    get remaining() {
      return this.auto && !this.paused
        ? Math.ceil(itinerary[this.index].seconds - this.elapsed)
        : null;
    },
    snapshot({ frames, revisions }) {
      const variant = Object.hasOwn(revisions, plan.id) && revisions[plan.id];
      const { frame } = this.current;
      if (!variant || this.index < decision) return frames[frame];
      if (this.index === decision) return variant.decision;
      return frame === 5
        ? variant.accepted
        : frame === 4
          ? variant.review
          : variant.working;
    },
    tick(dt) {
      const before = clock.index;
      clock.tick(dt);
      if (before === clock.index) return false;
      sync();
      return true;
    },
    manual() {
      continuous = false;
      sync();
    },
    togglePause() {
      clock.togglePause();
    },
    toggleAuto() {
      if (this.waiting || this.complete) return;
      continuous = !clock.auto || clock.paused;
      if (continuous) {
        clock.paused = false;
        clock.elapsed = 0;
      }
      sync();
    },
    motion(value) {
      clock.motion(value);
      if (value) this.manual();
    },
    seek(index) {
      if (!Number.isInteger(index) || index < 0 || index > reached)
        return false;
      this.manual();
      return go(index);
    },
    next() {
      if (this.waiting || this.complete) return false;
      this.manual();
      return go(clock.index + 1);
    },
    defer() {
      if (!this.waiting || this.current.gate.required) return false;
      deferred = true;
      this.manual();
      return true;
    },
    approve() {
      if (!this.waiting) return false;
      return go(clock.index + 1);
    },
  };
  sync();
  return project;
}

// A report includes only the interpreted parameters and artefacts seen so far.
// Never persist the private draft, notes, or a provider response here.
export function projectReport(project, speaker) {
  const { plan, furthest, deferred } = project;
  const lines = ["The AI Office · PoC local", plan.summary];
  for (const [i, step] of plan.steps.slice(0, furthest + 1).entries()) {
    lines.push(
      "",
      String(i + 1) + ". " + step.title + " · " + speaker(step),
      step.action,
      step.artifact,
    );
    for (const [name, value] of step.rows)
      lines.push("  " + name + " · " + value);
    for (const { actor, task, agents } of step.assignments ?? []) {
      lines.push("  " + speaker(step, actor) + " · " + task);
      for (const agent of agents)
        lines.push("    " + agent.name + " · " + agent.task);
    }
    if (step.gate)
      lines.push(
        step.gate.question,
        i < furthest
          ? "Decisión tomada · " + step.gate.approve
          : deferred
            ? "Decisión tomada · Dejar en espera"
            : "Pendiente de decisión",
      );
  }
  if (deferred || furthest === plan.steps.length - 1)
    lines.push(
      "",
      deferred || plan.status === "hold" ? "En espera" : "Entrega",
      project.outcome,
    );
  return lines.join("\n");
}
