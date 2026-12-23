const tools=[
  ['list_tasks','List available tasks',{}],
  ['claim_task','Claim an available task',{id:{type:'string'}}],
  ['get_task','Get a claimed task and its result example',{id:{type:'string'}}],
  ['renew_task','Renew an active claim',{id:{type:'string'},attempt:{type:'string'}}],
  ['submit_result','Submit a task result for review',{id:{type:'string'},attempt:{type:'string'},result:{type:'object',additionalProperties:true}}],
  ['request_data','Ask the editor for missing information',{id:{type:'string'},attempt:{type:'string'},question:{type:'string'}}]
].map(([name,description,properties])=>({
  name,description,inputSchema:{type:'object',properties,required:Object.keys(properties),additionalProperties:false},
  annotations:{readOnlyHint:['list_tasks','get_task'].includes(name),destructiveHint:false,openWorldHint:false}
}));

export default {
  async fetch(request,env) {
    if(new URL(request.url).pathname!=='/mcp'||request.method!=='POST')return new Response('Not found',{status:404});
    let body;
    try{body=await request.json();}catch{return Response.json({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}},{status:400});}
    if(body.id===undefined)return new Response(null,{status:202});
    const response=result=>Response.json({jsonrpc:'2.0',id:body.id,result},{headers:{'Cache-Control':'no-store'}});
    if(body.method==='server/discover')return response({supportedVersions:['2026-07-28'],capabilities:{tools:{}},serverInfo:{name:'faberlab-dot',version:'0.1.0'}});
    if(body.method==='tools/list')return response({tools});
    if(body.method==='tools/call'){
      const tool=tools.find(item=>item.name===body.params?.name);
      if(!tool)return response({content:[{type:'text',text:'Unknown tool'}],isError:true});
      const args=body.params?.arguments||{};
      const keys=Object.keys(tool.inputSchema.properties);
      if(!args||typeof args!=='object'||Array.isArray(args)||keys.some(key=>!(key in args))||Object.keys(args).some(key=>!keys.includes(key)))
        return response({content:[{type:'text',text:'Invalid arguments'}],isError:true});
      if(!env.DOT_MCP_API_TOKEN)return response({content:[{type:'text',text:'Backend connection is not configured'}],isError:true});
      try{
        const res=await fetch('https://faberlab-telegram-bot.vercel.app/api/dot-mcp',{
          method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+env.DOT_MCP_API_TOKEN},
          body:JSON.stringify({...args,action:tool.name}),signal:AbortSignal.timeout(55000)});
        const data=await res.json();
        return response({content:[{type:'text',text:JSON.stringify(data)}],isError:!res.ok});
      }catch{return response({content:[{type:'text',text:'Backend request failed'}],isError:true});}
    }
    return Response.json({jsonrpc:'2.0',id:body.id,error:{code:-32601,message:'Method not found'}});
  }
};
