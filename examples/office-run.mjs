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
  function advance(command) {
    if (step >= steps.length || command !== steps[step])
      throw new Error("INVALID_STEP");
    const order = proposal.tasks.map((task, i) => ({
      ...task,
      expectedVersion: snapshot()[i].version,
    }));
    if (command === "finish") order.reverse();
    for (const { id: taskId, role, expectedVersion } of order) {
      const send = (
        action,
        fields = {},
        by = "ines",
        version = expectedVersion,
      ) =>
        run.dispatch(by, {
          action,
          commandId: "cmd-" + ++sequence,
          schemaVersion: 1,
          expectedVersion: version,
          taskId,
          ...fields,
        });
      const attemptId = "work-" + taskId;
      switch (command) {
        case "meet":
          if (["ceo", "leader"].includes(role)) send("plan");
          break;
        case "assign":
          if (!["ceo", "leader"].includes(role)) send("plan");
          break;
        case "work":
          send("queue");
          send("start", { attemptId }, "ines", expectedVersion + 1);
          break;
        case "review":
          send("submit", { attemptId, evidenceId: "example-" + taskId });
          break;
        case "finish":
          send("accept", {}, "leo");
          break;
      }
    }
    step++;
  }
  return { advance, snapshot };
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
