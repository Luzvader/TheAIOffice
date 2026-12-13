import { createHash } from "node:crypto";
import { addAbortSignal } from "node:stream";
import http from "node:http";
import https from "node:https";
import { z } from "zod";

const secret = z
  .string()
  .min(8)
  .max(2048)
  .regex(/^[A-Za-z0-9._~+/=-]+$/);
// Evita intercambiar por error la clave de NVIDIA con un destino local.
export function withoutNvidiaKey(value: string) {
  return !/nvapi-[\w~-]{8,}/i.test(value);
}
const localKey = secret.refine(withoutNvidiaKey);
// El identificador de un modelo local nunca se interpreta como una URL.
const localModel = z
  .string()
  .min(1)
  .max(160)
  .refine(withoutNvidiaKey)
  .regex(
    /^[a-zA-Z0-9][a-zA-Z0-9._-]*(?:\/[a-zA-Z0-9][a-zA-Z0-9._-]*)*(?::[a-zA-Z0-9][a-zA-Z0-9._-]*)?$/,
  )
  .refine((name) => !/(?:^|[.:/_-])cloud(?:[.:/_-]|$)/i.test(name));
const config = z.discriminatedUnion("id", [
  z.strictObject({ id: z.literal("nvidia"), key: secret }),
  z.strictObject({ id: z.literal("ollama"), model: localModel }),
  z.strictObject({
    id: z.literal("lm-studio"),
    model: localModel,
    key: localKey.optional(),
  }),
  z.strictObject({
    id: z.literal("agent"),
    model: localModel,
    key: localKey.optional(),
  }),
]);
const destinations = {
  nvidia: {
    label: "NVIDIA · Nemotron 3.5 Lightning",
    origin: "https://integrate.api.nvidia.com",
  },
  ollama: { label: "Ollama", origin: "http://127.0.0.1:11434" },
  "lm-studio": { label: "LM Studio", origin: "http://127.0.0.1:1234" },
  agent: { label: "Agente local", origin: "http://127.0.0.1:8080" },
};
const answer = z.object({
  model: z.string().optional(),
  choices: z
    .array(
      z.object({
        finish_reason: z.enum(["stop", "length"]),
        message: z.object({
          role: z.literal("assistant").optional(),
          content: z
            .string()
            .trim()
            .min(1)
            .max(12000)
            .refine(
              (value) => !/\p{Cs}/u.test(value) && [...value].length <= 6000,
            ),
          tool_calls: z.array(z.never()).max(0).nullish(),
          function_call: z.null().optional(),
        }),
      }),
    )
    .length(1),
  usage: z.unknown().optional(),
});
const counts = z.object({
  prompt_tokens: z.int().nonnegative(),
  completion_tokens: z.int().nonnegative(),
  prompt_tokens_details: z
    .object({ cached_tokens: z.int().nonnegative() })
    .optional()
    .catch(undefined),
});
const maxBytes = 128 * 1024;
export type Message = { role: "system" | "user"; content: string };
export type Model = ReturnType<typeof createModel>;

function parse(bytes: Buffer, models: readonly string[], key?: string) {
  try {
    const data = answer.parse(
      JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
    );
    if (data.model !== undefined && !models.includes(data.model))
      throw new Error();
    const choice = data.choices[0]!;
    const text = choice.message.content;
    if (
      (key && text.includes(key)) ||
      !withoutNvidiaKey(text) ||
      /<\/?(?:think(?:ing)?|reasoning|analysis)\b|<\|(?:channel|start|end)\|>/i.test(
        text,
      )
    )
      throw new Error();
    const usage = counts.safeParse(data.usage);
    const cachedInput = usage.data?.prompt_tokens_details?.cached_tokens;
    return {
      text,
      truncated: choice.finish_reason === "length",
      usage: usage.success
        ? {
            input: usage.data.prompt_tokens,
            output: usage.data.completion_tokens,
            ...(cachedInput !== undefined &&
              cachedInput <= usage.data.prompt_tokens && { cachedInput }),
          }
        : null,
    };
  } catch {
    throw new Error("INVALID_RESPONSE");
  }
}

// Sin proxy del entorno, redirecciones, reenvíos ni lectura de cuerpos de error.
async function read(response: http.IncomingMessage) {
  try {
    const status = response.statusCode;
    if (status === 401 || status === 403) throw new Error("AUTH");
    if (status === 429) throw new Error("RATE_LIMIT");
    if (status !== 200) throw new Error("UNAVAILABLE");
    if (
      !/^application\/json(?:\s*;|$)/i.test(
        response.headers["content-type"] ?? "",
      ) ||
      Number(response.headers["content-length"]) > maxBytes
    )
      throw new Error("INVALID_RESPONSE");
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of response) {
      size += chunk.length;
      if (size > maxBytes) throw new Error("INVALID_RESPONSE");
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  } finally {
    response.destroy();
  }
}

export function createModel(input: unknown) {
  const validated = config.safeParse(input);
  if (!validated.success) throw new Error("INVALID");
  const connection = validated.data;
  const { id } = connection;
  const key = "key" in connection ? connection.key : undefined;
  const profile = {
    id,
    ...destinations[id],
    model:
      connection.id === "nvidia"
        ? "nvidia/nemotron-3.5-lightning-30b-a3b"
        : connection.model,
    remote: id === "nvidia",
    maxTokens: 1024,
  };
  if (key && profile.model.includes(key)) throw new Error("INVALID");
  // Aceptar solo el nombre corto de NVIDIA o la etiqueta local implícita de Ollama.
  const aliases = [profile.model];
  if (id === "nvidia") aliases.push(profile.model.slice("nvidia/".length));
  if (id === "ollama" && !profile.model.includes(":"))
    aliases.push(profile.model + ":latest");
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(profile))
    .digest("hex");
  const info = Object.freeze({ ...profile, fingerprint });
  async function complete(
    messages: readonly Message[],
    cancel?: AbortSignal,
    maxTokens = info.maxTokens,
  ) {
    if (cancel?.aborted) throw new Error("CANCELLED");
    if (
      !Number.isSafeInteger(maxTokens) ||
      maxTokens < 1 ||
      maxTokens > info.maxTokens ||
      messages.some(
        ({ content }) =>
          !withoutNvidiaKey(content) || (key && content.includes(key)),
      )
    )
      throw new Error("INVALID");
    const timeout = AbortSignal.timeout(60000);
    const signal = cancel ? AbortSignal.any([cancel, timeout]) : timeout;
    const body = JSON.stringify({
      model: info.model,
      messages,
      max_tokens: maxTokens,
      stream: false,
      ...(info.remote
        ? { chat_template_kwargs: { enable_thinking: false } }
        : {}),
    });
    try {
      const httpClient = info.remote ? https : http;
      const response = await new Promise<http.IncomingMessage>(
        (resolve, reject) => {
          const request = httpClient.request(
            new URL("/v1/chat/completions", info.origin),
            {
              method: "POST",
              agent: false,
              signal,
              headers: {
                "Content-Type": "application/json",
                Accept: "application/json",
                "Content-Length": Buffer.byteLength(body),
                ...(key ? { Authorization: "Bearer " + key } : {}),
              },
            },
            resolve,
          );
          request.once("error", reject);
          request.end(body);
        },
      );
      const bytes = await read(addAbortSignal(signal, response));
      signal.throwIfAborted();
      return parse(bytes, aliases, key);
    } catch (error) {
      if (cancel?.aborted) throw new Error("CANCELLED");
      if (timeout.aborted) throw new Error("TIMEOUT");
      if (
        error instanceof Error &&
        ["AUTH", "RATE_LIMIT", "INVALID_RESPONSE"].includes(error.message)
      )
        throw new Error(error.message);
      throw new Error("UNAVAILABLE");
    }
  }
  return Object.freeze({ info, complete });
}
