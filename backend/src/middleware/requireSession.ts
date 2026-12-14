import type { Request, Response, NextFunction } from "express";
import { descopeClient } from "../config/descope.js";
import { ensureUser } from "../repositories/user.repository.js";

export type AuthContext = {
  authUserId: string;
  email?: string;
  name?: string;
  userId: string;
  token: Record<string, unknown>;
};

declare module "express-serve-static-core" {
  interface Request {
    userAuth?: AuthContext;
  }
}

export function getAuthUser(req: Request): AuthContext {
  if (!req.userAuth) {
    throw new Error("User is not authenticated");
  }
  return req.userAuth;
}

export async function requireSession(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const header = req.headers.authorization;
  const token = header?.startsWith("Bearer ")
    ? header.slice("Bearer ".length).trim()
    : null;

  if (!token) {
    res.status(401).json({ error: "Unauthorized", success: false });
    return;
  }

  let authInfo;
  try {
    authInfo = await descopeClient.validateSession(token);
  } catch (error) {
    // Descope wraps the JOSE exception in an Error in some SDK versions.
    const expired =
      error instanceof Error &&
      (error.name === "JWTExpired" || /\bJWTExpired\b/.test(error.message));
    res
      .status(401)
      .json(
        expired
          ? {
              error: "session expired",
              code: "SESSION_EXPIRED",
              success: false,
            }
          : { error: "Unauthorized", success: false },
      );
    return;
  }

  const claims = authInfo?.token as Record<string, unknown> | undefined;
  const authUserId = typeof claims?.sub === "string" ? claims.sub.trim() : "";
  if (!claims || !authUserId) {
    res.status(401).json({ error: "Unauthorized", success: false });
    return;
  }

  const email = typeof claims.email === "string" ? claims.email : undefined;
  try {
    const user = await ensureUser({ authUserId, email });
    req.userAuth = {
      authUserId,
      email,
      name: typeof claims.name === "string" ? claims.name : undefined,
      userId: user.id,
      token: claims,
    };
  } catch {
    console.error("Authenticated user lookup failed");
    res
      .status(503)
      .json({ error: "Account service unavailable", success: false });
    return;
  }
  next();
}
