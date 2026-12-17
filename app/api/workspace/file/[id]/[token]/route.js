import { getPool } from '../../../../../../lib/db.mjs';
import { verifyAssetSignature, assetStream } from '../../../../../../lib/workspace-assets.mjs';
export const runtime='nodejs';
export async function GET(req,{params}) {
  const {id,token}=await params;
  if(!verifyAssetSignature(id,token))return new Response(null,{status:403});
  const row=(await getPool().query("SELECT * FROM workspace_assets WHERE id=$1 AND status='ready'",[id])).rows[0];
  if(!row)return new Response(null,{status:404});
  return new Response(await assetStream(row),{headers:{'Content-Type':row.mime,'Content-Length':String(row.size),
    'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
}
