import { answerAgent } from '@/lib/agent/http';
import { loadGuide } from '@/lib/agent/lists';

/** GET /api/v1/agent/guide: today's date and the owner's own names. */
export async function GET(request: Request): Promise<Response> {
  return await answerAgent(request, async ({ userId }) => ({
    status: 200,
    body: await loadGuide(userId, new Date()),
  }));
}

export {
  unknownAddress as POST,
  unknownAddress as PUT,
  unknownAddress as PATCH,
  unknownAddress as DELETE,
} from '@/lib/agent/http';
