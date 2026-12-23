// Schemas describe the existing task contracts; submission performs additional
// domain validation, such as URLs, observation dates and contact provenance.
const string={type:'string',minLength:1};
const optionalString={type:'string'};
const object=(properties,required)=>({type:'object',properties,required,additionalProperties:true});

export function resultSchemaFor(template) {
  if(template.resultSchema)return template.resultSchema;
  if(template.process==='leads')return object({
    companies:{type:'array',maxItems:template.leadSearch?.count||10,items:object({
      company_name:string,website:string,summary:string,fit:string,proposal:string,
      observations:{type:'array',minItems:1,items:object({fact:string,url:string,checked_at:string,limitation:optionalString},['fact','url','checked_at'])},
      contacts:{type:'array',items:object({email:string,source_url:string,checked_at:string,name:optionalString,role:optionalString},['email','source_url','checked_at'])},
      email_subject:optionalString,email_body:optionalString
    },['company_name','website','summary','fit','proposal','observations'])}
  },['companies']);
  if(template.process==='post'&&template.customPost)return object({
    title:string,source_url:string,post_markdown:string,tool_url:optionalString,tool_name:optionalString,cover_title:optionalString,editor_note:optionalString
  },['title','source_url','post_markdown']);
  if(template.process==='post')return object({
    tool_name:string,title:string,paragraphs:{type:'array',minItems:1,items:string},source_url:string,action_url:string,
    action_label:string,tool_url:string,cover_title:string,checked_at:string,editor_note:optionalString
  },['tool_name','title','paragraphs','source_url','action_url','action_label','tool_url','cover_title','checked_at']);
  if(template.process==='email')return object({
    company_name:string,website:string,analysis:string,source_urls:{type:'array',minItems:1,items:string},
    service_proposal:string,email_subject:string,email_body:string
  },['company_name','website','analysis','source_urls','service_proposal','email_subject','email_body']);
  return null;
}

