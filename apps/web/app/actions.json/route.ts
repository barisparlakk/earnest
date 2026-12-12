import { ACTIONS_CORS_HEADERS } from "@/lib/solana";

/** Tells Blink clients which site paths are Solana Actions, and where each one's action lives. */
export function GET() {
  return Response.json(
    { rules: [{ pathPattern: "/fund/*", apiPath: "/api/actions/fund/*" }] },
    { headers: ACTIONS_CORS_HEADERS },
  );
}

export function OPTIONS() {
  return new Response(null, { headers: ACTIONS_CORS_HEADERS });
}
