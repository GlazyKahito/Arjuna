import { NextResponse, type NextRequest } from "next/server";

/**
 * When the site is shared online (SITE_PASSWORD is set), every page and file asks for that password first.
 * On this computer without it, nothing changes.
 */
export function proxy(request: NextRequest) {
  const password = process.env.SITE_PASSWORD;
  if (!password) return NextResponse.next();
  const given = request.headers.get("authorization") ?? "";
  if (given.startsWith("Basic ")) {
    try {
      const text = atob(given.slice(6));
      if (same(text.slice(text.indexOf(":") + 1), password)) return NextResponse.next();
    } catch {
      // not base64: asked again below
    }
  }
  return new NextResponse("Password needed.", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="Crime map", charset="UTF-8"' } });
}

/** Compares in the same time whatever the answer, so that the password cannot be guessed letter by letter. */
function same(a: string, b: string): boolean {
  let differ = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) differ |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return differ === 0;
}
