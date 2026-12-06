// Runs on Vercel's Edge Runtime for real streaming support
import {
  GUEST_LIMIT_CODE,
  GUEST_LIMIT_TITLE,
  GUEST_LIMIT_SUBTITLE,
  GUEST_REMAINING_HEADER,
  USAGE_KEY_HEADER,
  USAGE_KEY_PREFIX,
} from "../lib/guestQuota.js";

export const config = { runtime: "edge" };

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

// api/guest-quota.js needs firebase-admin, which can't run on the Edge runtime this
// function streams from — so ID-token verification and the guest counter happen over a
// server-to-server call to that Node function instead.
function quotaEndpoint(req) {
  let origin = "";
  try {
    origin = new URL(req.url).origin;
  } catch {
    origin = process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "";
  }
  return `${origin}/api/guest-quota`;
}

async function callQuota(req, authorization, action) {
  const res = await fetch(quotaEndpoint(req), {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: authorization },
    body: JSON.stringify({ action }),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ...data };
}

// After an answer finishes streaming, its token counts go to /api/guest-quota "usage" (the
// admin panel's AI costs page). The key proves the report came from this server. Logging
// never delays or breaks an answer: the text has already been sent when it runs, and
// failures are swallowed.
async function usageKey() {
  const data = new TextEncoder().encode(USAGE_KEY_PREFIX + process.env.ANTHROPIC_API_KEY);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function usageReporter(req, authorization, model, context) {
  if (!process.env.ANTHROPIC_API_KEY) return () => {};
  return (tokens) => {
    const p = (async () => {
      const res = await fetch(quotaEndpoint(req), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: authorization, [USAGE_KEY_HEADER]: await usageKey() },
        body: JSON.stringify({ action: "usage", model, in: tokens.in || 0, out: tokens.out || 0 }),
      });
      if (!res.ok) console.error("Usage log returned", res.status);
    })().catch((e) => console.error("Usage log failed:", e.message));
    context?.waitUntil?.(p);
    return p;
  };
}

export default async function handler(req, context) {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405 });
  }

  // Every in-app caller sends the signed-in Firebase user's ID token. Requiring it here is
  // what makes the guest limit real: a guest can't shed their anonymous identity just by
  // dropping the header, because a request with no valid token isn't served at all.
  const authorization = req.headers.get("authorization");
  if (!authorization) {
    return json({ error: "auth_required" }, 401);
  }

  // This both verifies the token and, for an anonymous one, reports how many questions are
  // left — so a guest who is already out is turned away before any AI tokens are spent.
  let gate;
  try {
    gate = await callQuota(req, authorization, "status");
  } catch (e) {
    console.error("Guest quota unreachable:", e.message);
    return json({ error: "quota_unavailable" }, 503);
  }

  if (gate.status === 401) return json({ error: "auth_required" }, 401);
  if (gate.status !== 200) return json({ error: "quota_unavailable" }, 503);

  const isGuest = gate.guest === true;
  const guestLimitResponse = () =>
    json(
      { error: GUEST_LIMIT_CODE, title: GUEST_LIMIT_TITLE, subtitle: GUEST_LIMIT_SUBTITLE, remaining: 0 },
      403
    );

  if (isGuest && !gate.granted) return guestLimitResponse();

  const { question, systemPrompt, image, model, history } = await req.json();
  const usageModel = ["haiku", "sonnet", "ibuddie"].includes(model) ? model : "gemini";
  const onUsage = usageReporter(req, authorization, usageModel, context);

  let response;
  if (model === "haiku") {
    response = await streamFromClaude(question, systemPrompt, image, "claude-haiku-4-5-20251001", history, onUsage);
  } else if (model === "sonnet") {
    response = await streamFromClaude(question, systemPrompt, image, "claude-sonnet-5", history, onUsage);
  } else if (model === "ibuddie") {
    response = await streamFromOllama(question, systemPrompt, onUsage);
  } else {
    response = await streamFromGemini(question, systemPrompt, image, onUsage);
  }

  // Nothing is counted until this point, which is what makes a failed AI request free:
  // the helpers above return the upstream error response without ever reaching the
  // consume call below.
  if (!response.ok || !isGuest) return response;

  let spent;
  try {
    spent = await callQuota(req, authorization, "consume");
  } catch (e) {
    // The answer is already paid for and in hand — serve it rather than punishing the
    // student for our own bookkeeping failing.
    console.error("Guest quota consume failed:", e.message);
    return response;
  }

  // The bookkeeping is down. Same call as above: serve the answer that was already paid
  // for, and leave the client's own count alone rather than reporting a made-up number.
  if (spent.status !== 200) {
    console.error("Guest quota consume returned", spent.status);
    return response;
  }

  // Lost a race with a question sent at the same moment — the last one is already spent.
  if (!spent.granted) {
    response.body?.cancel().catch(() => {});
    return guestLimitResponse();
  }

  // Re-wrapped rather than mutated so the streaming body passes through untouched while
  // the client still learns exactly how many guest questions are left.
  const headers = new Headers(response.headers);
  headers.set(GUEST_REMAINING_HEADER, String(spent.remaining ?? 0));
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

// ---- Haiku / Sonnet tiers: Claude (Anthropic) ----
// `history` is optional — an array of prior { role: "user"|"assistant", content } turns from
// a multi-turn session (e.g. Voice Viva mode's running oral-exam transcript). Every other
// caller omits it, which preserves the original single-turn behavior exactly.
async function streamFromClaude(question, systemPrompt, image, modelId, history, onUsage) {
  const content = image
    ? [
        { type: "image", source: { type: "base64", media_type: image.mediaType, data: image.data } },
        { type: "text", text: question },
      ]
    : question;

  const messages = [...(Array.isArray(history) ? history : []), { role: "user", content }];

  const anthropicRes = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: modelId,
      max_tokens: 1000,
      system: systemPrompt,
      stream: true,
      messages,
    }),
  });

  if (!anthropicRes.ok || !anthropicRes.body) {
    const errText = await anthropicRes.text();
    return new Response(errText, { status: anthropicRes.status });
  }

  const reader = anthropicRes.body.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let buffer = "";
      const tokens = { in: 0, out: 0 };
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop();
        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const jsonStr = line.slice(6).trim();
          if (!jsonStr) continue;
          try {
            const evt = JSON.parse(jsonStr);
            if (evt.type === "content_block_delta" && evt.delta?.type === "text_delta") {
              controller.enqueue(encoder.encode(evt.delta.text));
            } else if (evt.type === "message_start") {
              const u = evt.message?.usage || {};
              tokens.in = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
              tokens.out = u.output_tokens || 0;
            } else if (evt.type === "message_delta" && evt.usage?.output_tokens != null) {
              tokens.out = evt.usage.output_tokens; // cumulative
            }
          } catch {
            // ignore partial/incomplete JSON lines
          }
        }
      }
      controller.close();
      await onUsage?.(tokens);
    },
  });

  return new Response(stream, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

// ---- Free tier: Gemini ----
async function streamFromGemini(question, systemPrompt, image, onUsage) {
  const parts = image
    ? [{ inline_data: { mime_type: image.mediaType, data: image.data } }, { text: question }]
    : [{ text: question }];

  const geminiRes = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:streamGenerateContent?alt=sse&key=${process.env.GEMINI_API_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts }],
      }),
    }
  );

  if (!geminiRes.ok || !geminiRes.body) {
    const errText = await geminiRes.text();
    return new Response(errText, { status: geminiRes.status });
  }

  const reader = geminiRes.body.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let buffer = "";
      const tokens = { in: 0, out: 0 };
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop();
        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const jsonStr = line.slice(6).trim();
          if (!jsonStr) continue;
          try {
            const evt = JSON.parse(jsonStr);
            const text = evt?.candidates?.[0]?.content?.parts?.[0]?.text;
            if (text) controller.enqueue(encoder.encode(text));
            if (evt?.usageMetadata) {
              tokens.in = evt.usageMetadata.promptTokenCount || tokens.in;
              tokens.out = evt.usageMetadata.candidatesTokenCount || tokens.out;
            }
          } catch {
            // ignore partial/incomplete JSON lines
          }
        }
      }
      controller.close();
      await onUsage?.(tokens);
    },
  });

  return new Response(stream, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}



// ---- iBuddie Local AI: Ollama + Qwen2.5-3B ----
// OLLAMA_SERVER_URL / OLLAMA_AUTH_TOKEN point this at the always-on Oracle Cloud VM in
// production. Left unset, it falls back to 127.0.0.1 for local `vercel dev` testing
// against Ollama running on this same machine, same as before.
async function streamFromOllama(question, systemPrompt, onUsage) {
  const baseUrl = process.env.OLLAMA_SERVER_URL || "http://127.0.0.1:11434";
  const authToken = process.env.OLLAMA_AUTH_TOKEN; // only needed once a remote server is in front of nginx's auth check

  const ollamaRes = await fetch(`${baseUrl}/api/generate`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    },
    body: JSON.stringify({
      model: "ibuddie",
      system: systemPrompt,
      prompt: question,
      stream: true,
      options: {
        temperature: 0.25,
        top_p: 0.9,
        num_ctx: 8192,
      },
    }),
  });

  if (!ollamaRes.ok || !ollamaRes.body) {
    const errText = await ollamaRes.text();

    return new Response(
      JSON.stringify({
        error: "Ollama request failed",
        details: errText,
      }),
      {
        status: ollamaRes.status,
        headers: {
          "Content-Type": "application/json",
        },
      }
    );
  }

  const reader = ollamaRes.body.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let buffer = "";

      try {
        while (true) {
          const { done, value } = await reader.read();

          if (done) break;

          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split("\n");
          buffer = lines.pop() || "";

          for (const line of lines) {
            if (!line.trim()) continue;

            try {
              const data = JSON.parse(line);

              if (data.response) {
                // Strip markdown bold markers -- the fine-tuned iBuddie model writes
                // **Concept:**-style section headers, but the chat UI renders plain text
                // (no markdown), and the shared parseReply() parser expects a bare
                // "TOPIC:"/"DIFFICULTY:" prefix with no asterisks in front of it.
                const cleaned = data.response.replace(/\*\*/g, "");
                if (cleaned) {
                  controller.enqueue(encoder.encode(cleaned));
                }
              }

              if (data.done) {
                break;
              }
            } catch {
              // Ignore incomplete JSON chunks
            }
          }
        }

        controller.close();
        await onUsage?.({ in: 0, out: 0 }); // self-hosted: counted as a question, no token cost
      } catch (error) {
        controller.error(error);
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-cache",
    },
  });
}