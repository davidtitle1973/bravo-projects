import { resourceMetadata } from '../../_lib/config';

// OAuth protected-resource metadata (RFC 9728): tells Claude where to sign people in.
export const onRequest = ({ request }: { request: Request }) =>
  new Response(JSON.stringify(resourceMetadata(new URL(request.url).origin)), {
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'max-age=300' },
  });
