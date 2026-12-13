import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";

const id = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/);
const principal = z.object({
  workspaceId: id,
  userId: id,
  role: z.enum(["admin", "manager", "member"]),
});

export type AccessConfig = {
  workspaceId: string;
  resolveSession: (sessionId: string) => unknown;
  isActiveUser: (workspaceId: string, userId: string) => boolean;
};

type Project = {
  managerId: string;
  members: Set<string>;
  threads: Map<string, { ownerId: string; sessionHash: string; text: string }>;
};

function sessionHash(sessionId: string) {
  return createHash("sha256").update(sessionId).digest("hex");
}

export { id as accessId };

// Una instancia por instalación. Ambos adaptadores pertenecen al servidor.
// Las decisiones son para la operación actual y deben repetirse en cada solicitud.
export function createIdentity({
  workspaceId,
  resolveSession,
  isActiveUser,
}: AccessConfig) {
  return function identify(sessionId: string) {
    if (typeof sessionId !== "string" || !sessionId.trim())
      throw new Error("DENIED");
    const result = principal.safeParse(resolveSession(sessionId));
    if (
      !result.success ||
      result.data.workspaceId !== workspaceId ||
      isActiveUser(workspaceId, result.data.userId) !== true
    )
      throw new Error("DENIED");
    return result.data;
  };
}

export function createAccess(config: AccessConfig) {
  const { workspaceId, isActiveUser } = config;
  const identify = createIdentity(config);
  const projects = new Map<string, Project>();

  function requireAdmin(sessionId: string) {
    const actor = identify(sessionId);
    if (actor.role !== "admin") throw new Error("DENIED");
    return { workspaceId, userId: actor.userId };
  }

  function createProject(sessionId: string, projectId: string) {
    const actor = identify(sessionId);
    if (
      actor.role !== "manager" ||
      !id.safeParse(projectId).success ||
      projects.has(projectId)
    )
      throw new Error("DENIED");
    projects.set(projectId, {
      managerId: actor.userId,
      members: new Set([actor.userId]),
      threads: new Map(),
    });
  }

  function membership(sessionId: string, projectId: string) {
    const actor = identify(sessionId);
    const project = projects.get(projectId);
    if (!project?.members.has(actor.userId)) throw new Error("DENIED");
    return { actor, project };
  }

  function requireProject(sessionId: string, projectId: string) {
    const { actor } = membership(sessionId, projectId);
    return { workspaceId, projectId, userId: actor.userId };
  }

  function managedProject(sessionId: string, projectId: string) {
    const { actor, project } = membership(sessionId, projectId);
    if (actor.role !== "manager" || actor.userId !== project.managerId)
      throw new Error("DENIED");
    return project;
  }

  function addMember(sessionId: string, projectId: string, userId: string) {
    const project = managedProject(sessionId, projectId);
    if (
      !id.safeParse(userId).success ||
      isActiveUser(workspaceId, userId) !== true
    )
      throw new Error("DENIED");
    project.members.add(userId);
  }

  function removeMember(sessionId: string, projectId: string, userId: string) {
    const project = managedProject(sessionId, projectId);
    if (userId === project.managerId || !project.members.delete(userId))
      throw new Error("DENIED");
  }

  function createThread(sessionId: string, projectId: string, text: string) {
    const { actor, project } = membership(sessionId, projectId);
    if (typeof text !== "string") throw new Error("DENIED");
    const threadId = "thread-" + randomUUID();
    project.threads.set(threadId, {
      ownerId: actor.userId,
      sessionHash: sessionHash(sessionId),
      text,
    });
    return threadId;
  }

  function readThread(sessionId: string, projectId: string, threadId: string) {
    const { actor, project } = membership(sessionId, projectId);
    const thread = project.threads.get(threadId);
    if (
      !thread ||
      thread.ownerId !== actor.userId ||
      thread.sessionHash !== sessionHash(sessionId)
    )
      throw new Error("DENIED");
    return thread.text;
  }

  return {
    requireAdmin,
    createProject,
    requireProject,
    addMember,
    removeMember,
    createThread,
    readThread,
  };
}
