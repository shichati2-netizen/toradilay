import { randomUUID } from "node:crypto";

const cookieName = "kitvei-feedback-session";
const maxAge = 8 * 60 * 60;
type Student = { studentId: string; name: string };
type Session = Student & { expires: number };
const state = globalThis as typeof globalThis & { kitveiFeedbackSessions?: Map<string, Session> };
const sessions = (state.kitveiFeedbackSessions ??= new Map());

function tokenFor(req: Request) {
  return req.headers.get("cookie")?.match(/(?:^|;\s*)kitvei-feedback-session=([a-f0-9-]{36})(?:;|$)/i)?.[1] ?? "";
}

export function getFeedbackStudent(req: Request) {
  const session = sessions.get(tokenFor(req));
  return session && session.expires > Date.now() ? session : null;
}

export function setFeedbackSession(req: Request, response: Response, student: Student | null) {
  const previous = tokenFor(req);
  const active = sessions.get(previous);
  if (student && active?.studentId === student.studentId && active.expires > Date.now()) return;
  sessions.delete(previous);
  const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";
  const token = student ? randomUUID() : "";
  if (student) {
    const now = Date.now();
    for (const [id, session] of sessions) {
      if (session.expires <= now) sessions.delete(id);
    }
    sessions.set(token, { ...student, expires: now + maxAge * 1000 });
  }
  response.headers.append("Set-Cookie", `${cookieName}=${token}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${student ? maxAge : 0}${secure}`);
}
