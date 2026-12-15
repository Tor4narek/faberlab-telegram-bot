export function resultExample(template) {
  const example = template.process === 'post'
    ? { tool_name:'', title:'', paragraphs:['',''], source_url:'', action_url:'', action_label:'', tool_url:'', cover_title:'', checked_at:'', editor_note:'' }
    : { company_name:'', website:'', analysis:'', source_urls:[], service_proposal:'', email_subject:'', email_body:'', contact_email:'', contact_source_url:'' };
  for (const f of template.responseFields ?? []) example[f.key] = f.type === 'number' ? 0 : '';
  return example;
}
