import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";
import { IS_DEMO } from "@/lib/mode";

export async function middleware(request: NextRequest) {
  // Demo: kein Login, keine Supabase-Verbindung. /login und /admin gibt es dort nicht.
  if (IS_DEMO) {
    const path = request.nextUrl.pathname;
    if (path.startsWith("/login") || path.startsWith("/admin")) {
      const url = request.nextUrl.clone();
      url.pathname = "/tippen";
      return NextResponse.redirect(url);
    }
    return NextResponse.next();
  }
  return await updateSession(request);
}

export const config = {
  matcher: [
    // Alles außer statischen Assets / Bildern und dem öffentlichen PWA-Manifest.
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|.*\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
