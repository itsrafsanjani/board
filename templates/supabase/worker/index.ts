// The page's Worker. Files are served without it: only the office's socket comes here.
import { routePartykitRequest, Server } from "partyserver";

type Env = { Office: DurableObjectNamespace<Office>; SUPABASE_URL: string };

export class Office extends Server<Env> {
  static options = { hibernate: true };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return (await routePartykitRequest(request, env)) ?? new Response("not found", { status: 404 });
  },
};
