import { NextRequest, NextResponse } from "next/server";

const internalRoutes = ["/dashboard", "/change-password", "/clients", "/contracts", "/documents", "/legal", "/requests", "/services", "/settings", "/tasks"];

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (internalRoutes.some((route) => pathname === route || pathname.startsWith(route + "/"))) {
    if (!request.cookies.has("ins_session")) {
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      url.search = "";
      return NextResponse.redirect(url);
    }
  }

  if (pathname === "/portal" || pathname.startsWith("/portal/")) {
    if (pathname !== "/portal/login" && !pathname.startsWith("/portal/login/") && !request.cookies.has("ins_portal_session")) {
      const url = request.nextUrl.clone();
      url.pathname = "/portal/login";
      url.search = "";
      return NextResponse.redirect(url);
    }
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard/:path*", "/change-password/:path*", "/clients/:path*", "/contracts/:path*", "/documents/:path*", "/legal/:path*", "/requests/:path*", "/services/:path*", "/settings/:path*", "/tasks/:path*", "/portal/:path*", "/portal"],
};
