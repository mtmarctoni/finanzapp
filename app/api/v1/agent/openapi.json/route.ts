import { describeAgentApi } from '@/lib/agent/openapi';

/** It holds the address of the request, so it is never made at build time. */
export const dynamic = 'force-dynamic';

/** GET /api/v1/agent/openapi.json: what an agent connects with. No key. */
export function GET(request: Request): Response {
  return Response.json(describeAgentApi(new URL(request.url).origin));
}

export {
  unknownAddress as POST,
  unknownAddress as PUT,
  unknownAddress as PATCH,
  unknownAddress as DELETE,
} from '@/lib/agent/http';
