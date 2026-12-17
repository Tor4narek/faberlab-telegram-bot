import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';

function dpapi(value, operation) {
  const command = "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; " +
    "$k=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); " +
    "[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::" + operation +
    "($k,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser))";
  const result = spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],
    {input:value,encoding:'utf8',windowsHide:true});
  if(result.status!==0||!result.stdout.trim())throw Error('Не удалось использовать DPAPI');
  return result.stdout.trim();
}
function wrappingKey() {
  const key=Buffer.from(process.env.WORKSPACE_MIGRATION_BACKUP_KEY||'','base64');
  if(key.length!==32)throw Error('Задайте WORKSPACE_MIGRATION_BACKUP_KEY из 32 байт в Base64');
  return key;
}
function encrypt(data,key,iv) {
  const cipher=createCipheriv('aes-256-gcm',key,iv);
  const encrypted=Buffer.concat([cipher.update(data),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),encrypted]).toString('base64');
}
function decrypt(data,key) {
  const bytes=Buffer.from(data,'base64');
  const cipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
  cipher.setAuthTag(bytes.subarray(12,28));
  return Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]);
}
export function encryptWorkspaceBackup(snapshot) {
  const key=randomBytes(32);
  const protection=process.platform==='win32'?'windows-current-user':'aes-256-gcm';
  const wrappedKey=protection==='windows-current-user'?dpapi(key.toString('base64'),'Protect'):
    encrypt(key,wrappingKey(),randomBytes(12));
  return {format:'faber-workspace-backup-v1',protection,wrappedKey,
    data:encrypt(gzipSync(Buffer.from(JSON.stringify(snapshot))),key,randomBytes(12))};
}
export function decryptWorkspaceBackup(envelope) {
  if(envelope.format!=='faber-workspace-backup-v1')throw Error('Неизвестный формат копии');
  let key;
  if(envelope.protection==='windows-current-user')key=Buffer.from(dpapi(envelope.wrappedKey,'Unprotect'),'base64');
  else if(envelope.protection==='aes-256-gcm')key=decrypt(envelope.wrappedKey,wrappingKey());
  else throw Error('Неизвестный способ защиты копии');
  return JSON.parse(gunzipSync(decrypt(envelope.data,key)).toString('utf8'));
}
