export function resultExample(template) {
  if(!['post','leads','email'].includes(template.process))return template.resultExample ?? null;
  if(template.customPost)return {title:'',source_url:'',post_markdown:'',tool_url:'',tool_name:'',cover_title:'',editor_note:''};
  if(template.process==='leads')return {companies:[{
    company_name:'',website:'',summary:'',fit:'',proposal:'',
    observations:[{fact:'',url:'',checked_at:'YYYY-MM-DD',limitation:''}],
    contacts:[{email:'',source_url:'',checked_at:'YYYY-MM-DD',name:'',role:''}],
    email_subject:'',email_body:'',
  }]};
  const example = template.process === 'post'
    ? { tool_name:'', title:'', paragraphs:['',''], source_url:'', action_url:'', action_label:'', tool_url:'', cover_title:'', checked_at:'', editor_note:'' }
    : { company_name:'', website:'', analysis:'', source_urls:[], service_proposal:'', email_subject:'', email_body:'', contact_email:'', contact_source_url:'' };
  for (const f of template.responseFields ?? []) example[f.key] = f.type === 'number' ? 0 : '';
  return example;
}
