import { equal } from './dot.mjs';

export function agentForAuthorization(authorization, configuration) {
  let agents;
  try { agents=JSON.parse(configuration || '{}'); } catch { return null; }
  if(!agents || typeof agents!=='object' || Array.isArray(agents)) return null;
  let match=null;
  for(const [id,token] of Object.entries(agents)) {
    if(!/^[a-z0-9_-]{1,48}$/.test(id) || typeof token!=='string' || token.length<32) continue;
    if(equal(authorization,'Bearer '+token)) match='mcp:'+id;
  }
  return match;
}

