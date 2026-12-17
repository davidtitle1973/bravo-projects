// Public by design (same values the web app ships). No service key is used anywhere:
// every call runs as the signed-in person, so Postgres row-level security applies.
export const SUPABASE_URL = 'https://cxpnwlvzrxtbeuaflhjx.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_BViHr2Swn-gb8zKozOTaNw_OxJU1yCE';

export function resourceMetadata(origin: string) {
  return {
    resource: `${origin}/mcp`,
    authorization_servers: [`${SUPABASE_URL}/auth/v1`],
    bearer_methods_supported: ['header'],
    resource_name: 'Bravo Projects',
    resource_documentation: `${origin}/`,
  };
}
