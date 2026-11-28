import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { resolveLegacyRedirect } from "@/lib/legacy-redirects";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const ALLOW = (process.env.ADMIN_EMAILS ?? "")
  .split(",")
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);

export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;

  // 1) Legacy Ecwid URL → new URL (301). No DB/auth — just a map lookup.
  const dest = resolveLegacyRedirect(path);
  if (dest) {
    const url = request.nextUrl.clone();
    url.pathname = dest;
    url.search = "";
    return NextResponse.redirect(url, 301);
  }

  // 2) Admin auth gate — the only path that needs Supabase.
  if (path.startsWith("/admin") && !path.startsWith("/admin/login")) {
    let response = NextResponse.next({ request });
    const supabase = createServerClient(SUPABASE_URL, SUPABASE_KEY, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list) => {
          list.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    });
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.redirect(new URL("/admin/login", request.url));
    if (ALLOW.length && !ALLOW.includes((user.email ?? "").toLowerCase())) {
      return NextResponse.redirect(new URL("/admin/login?denied=1", request.url));
    }
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|api/|feed/).*)"],
};
