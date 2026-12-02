import { NextResponse, type NextRequest } from "next/server";

/**
 * Artist campaign subdomains. lancastarmoon.icreateflow.com serves the
 * campaign page at its front page; every other path (assets, /api via
 * Apache) passes through untouched.
 */
const CAMPAIGN_HOSTS: Record<string, string> = {
  lancastarmoon: "/campaigns/lancastarmoon",
};

export function proxy(request: NextRequest) {
  const host = (request.headers.get("x-forwarded-host") || request.headers.get("host") || "").toLowerCase();
  const sub = host.split(".")[0];
  const target = CAMPAIGN_HOSTS[sub];
  if (target && host.split(".").length > 2) {
    return NextResponse.rewrite(new URL(target, request.url));
  }
  return NextResponse.next();
}

export const config = { matcher: "/" };
