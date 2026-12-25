export async function workspaceRequest(path,method='GET',body,headers={}) {
  const r=await fetch('/api/workspace/v1/'+path,{method,headers:{...(body&&!(body instanceof FormData)?{'Content-Type':'application/json'}:{}),...headers},
    body:body?(body instanceof FormData?body:JSON.stringify(body)):undefined,cache:'no-store'});
  const data=await r.json();
  if(!r.ok){const error=Error(data.error||'Ошибка запроса');error.status=r.status;throw error;}
  return data;
}
