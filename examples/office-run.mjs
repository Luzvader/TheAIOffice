import { createTaskRun } from "../src/tasks.ts";
import policy from "./project.json" with { type: "json" };
import proposal from "./plan.json" with { type: "json" };

// A separate in-memory execution for the loopback example. No model calls.
export function officeRun() {
  const { workspaceId, projectId } = policy;
  const run = createTaskRun({
    policy,
    proposal,
    sessionId: "ines",
    resolveSession: (userId) => ({ userId, workspaceId, projectId }),
  });
  const snapshot = () => run.scene("ines");
  const steps = ["meet", "assign", "work", "review", "finish"];
  let step = 0,
    sequence = 0;
  let repeated;
  function send(taskId, action, fields = {}, by = "ines") {
    const index = proposal.tasks.findIndex((task) => task.id === taskId);
    run.dispatch(by, {
      action,
      commandId: "cmd-" + ++sequence,
      schemaVersion: 1,
      expectedVersion: snapshot()[index].version,
      taskId,
      ...fields,
    });
  }
  const attempt = (id) => (repeated === id ? "retry-" : "work-") + id;
  function submit(id) {
    send(id, "submit", {
      attemptId: attempt(id),
      evidenceId: "example-" + attempt(id),
    });
  }
  function begin(id) {
    send(id, "queue");
    send(id, "start", { attemptId: attempt(id) });
  }
  // An optional branch of the synthetic run. A failed operation and an
  // independent request for corrections take distinct paths in the engine.
  function rework(id, action) {
    if (
      step !== 3 ||
      repeated ||
      !["design", "ux"].includes(id) ||
      !["correct", "fail"].includes(action)
    )
      throw new Error("INVALID_STEP");
    if (action === "correct") {
      submit(id);
      send(id, "correct", {}, "leo");
    } else send(id, "fail", { attemptId: attempt(id) });
    const decision = snapshot();
    repeated = id;
    begin(id);
    return decision;
  }
  function advance(command) {
    if (step >= steps.length || command !== steps[step])
      throw new Error("INVALID_STEP");
    const order =
      command === "finish" ? [...proposal.tasks].reverse() : proposal.tasks;
    for (const { id, role } of order) {
      switch (command) {
        case "meet":
          if (["ceo", "leader"].includes(role)) send(id, "plan");
          break;
        case "assign":
          if (!["ceo", "leader"].includes(role)) send(id, "plan");
          break;
        case "work":
          begin(id);
          break;
        case "review":
          submit(id);
          break;
        case "finish":
          send(id, "accept", {}, "leo");
          break;
      }
    }
    step++;
  }
  return { advance, snapshot, rework };
}

export function localEvents(origin) {
  let run = officeRun();
  const viewers = new Set();
  const message = () => "data: " + JSON.stringify(run.snapshot()) + "\n\n";
  return (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    if (
      req.method === "GET" &&
      req.url === "/local/events" &&
      (!req.headers.origin || req.headers.origin === origin)
    ) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(message());
      viewers.add(res);
      res.on("close", () => viewers.delete(res));
      return;
    }
    const action = /^\/local\/(meet|assign|work|review|finish|reset)$/.exec(
      req.url,
    );
    if (
      !action ||
      req.method !== "POST" ||
      req.headers.origin !== origin ||
      req.headers["x-office-example"] !== "1"
    ) {
      res.writeHead(404).end();
      return;
    }
    try {
      if (action[1] === "reset") {
        if (!run.snapshot().every((s) => s.state === "accepted"))
          throw new Error("BUSY");
        run = officeRun();
        // An empty snapshot separates versions of consecutive runs.
        for (const client of viewers) client.write("data: []\n\n");
      } else run.advance(action[1]);
      for (const client of viewers) if (!client.write(message())) client.end();
      res.writeHead(204).end();
    } catch {
      res.writeHead(409).end();
    }
  };
}
