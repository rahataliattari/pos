/**
 * Universal POS - Supabase transport proxy for networks that reset direct
 * connections to *.supabase.co.
 *
 * Deploy as a Cloudflare Worker. No Supabase secret/service-role key belongs here.
 * The browser continues sending the normal publishable apikey and user JWT.
 */
const UPSTREAM = 'https://coaqsescapfdgpnazcod.supabase.co';
const ALLOWED_ORIGIN = 'https://rahataliattari.github.io';

const ALLOWED_PREFIXES = [
  '/auth/v1/',
  '/rest/v1/',
  '/storage/v1/',
  '/functions/v1/',
  '/realtime/v1/'
];

function cors(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'apikey, authorization, content-type, x-client-info, x-supabase-api-version, prefer, range, accept, accept-profile, content-profile, x-upsert, if-match, x-requested-with',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
}

export default {
  async fetch(request) {
    const incoming = new URL(request.url);

    // Temporary diagnostic: checks Cloudflare-to-Supabase connectivity.
    if (incoming.pathname === '/__diag') {
      try {
        const upstream = await fetch(UPSTREAM + '/auth/v1/settings', {
          method: 'GET',
          headers: { 'Accept': 'application/json' }
        });
        const body = (await upstream.text()).slice(0, 500);
        return Response.json({
          worker: 'ok',
          upstream_status: upstream.status,
          upstream_body: body
        });
      } catch (error) {
        return Response.json({
          worker: 'ok',
          upstream_error: String(error && error.message || error)
        }, { status: 502 });
      }
    }

    const origin = request.headers.get('Origin') || '';
    if (origin !== ALLOWED_ORIGIN) {
      return new Response('Forbidden origin', { status: 403 });
    }

    const incoming = new URL(request.url);
    if (!ALLOWED_PREFIXES.some(prefix => incoming.pathname.startsWith(prefix))) {
      return new Response('Path not allowed', { status: 404 });
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors(origin) });
    }

    const upstreamUrl = new URL(incoming.pathname + incoming.search, UPSTREAM);
    try {
      // Re-target the original Request so streaming request bodies remain intact.
      const upstreamRequest = new Request(upstreamUrl.toString(), request);
      upstreamRequest.headers.set('Origin', ALLOWED_ORIGIN);
      upstreamRequest.headers.delete('Host');
      const upstreamResponse = await fetch(upstreamRequest);
      const responseHeaders = new Headers(upstreamResponse.headers);
      responseHeaders.set('Access-Control-Allow-Origin', origin);
      responseHeaders.set('Vary', 'Origin');
      responseHeaders.set('Access-Control-Expose-Headers', 'Content-Range, Range, X-Request-Id');
      return new Response(upstreamResponse.body, {
        status: upstreamResponse.status,
        statusText: upstreamResponse.statusText,
        headers: responseHeaders
      });
    } catch (error) {
      return new Response(JSON.stringify({
        error: 'Supabase upstream connection failed',
        detail: String(error && error.message || error)
      }), {
        status: 502,
        headers: { ...cors(origin), 'Content-Type': 'application/json' }
      });
    }
  }
};
