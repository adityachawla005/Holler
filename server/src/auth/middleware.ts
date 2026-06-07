import type { FastifyRequest, FastifyReply } from "fastify";
import { supabase } from "./supabase.js";

// Extend FastifyRequest to carry the authenticated user
declare module "fastify" {
  interface FastifyRequest {
    user?: {
      id: string;
      email?: string;
    };
  }
}

/**
 * Fastify preHandler middleware for Supabase auth.
 *
 * - Reads Authorization: Bearer <token> header
 * - Calls supabase.auth.getUser(token)
 * - Attaches user to request.user
 * - If SUPABASE_URL is not set, skips auth entirely (dev mode)
 * - If token is invalid/expired, returns 401
 */
export async function requireAuth(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  // Dev mode: skip auth when Supabase is not configured
  if (!process.env.SUPABASE_URL) {
    return;
  }

  const authHeader = request.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return reply.status(401).send({ error: "Missing or invalid Authorization header" });
  }

  const token = authHeader.slice("Bearer ".length).trim();

  const { data, error } = await supabase!.auth.getUser(token);

  if (error || !data.user) {
    return reply.status(401).send({ error: "Invalid or expired token" });
  }

  request.user = {
    id: data.user.id,
    email: data.user.email,
  };
}
