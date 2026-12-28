import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { parseEnv } from 'node:util';
import { createServerClient } from '@supabase/ssr';
import { pathToFileURL } from 'node:url';

const scope = 'chriscross-projects-79715c15';
const regions = { iad1: 'dpl_4RHSbmgJGp6eS6KXnUhpPQH3jgvi', fra1: 'dpl_Bypiq55hcmAgJiuM6V9HaobKxDYB' };
const clips = [
  ['sw-daudi', 'sw', 'q5-azure-f0/96380922722091558e1097bd58f8ac593cb7a9f993b380768b493eacc7500946', '6e30e728ee42a740818b3f4a403f405c775d9c73d159bcf8ec6126ebea20e9a3'],
  ['de-price', 'de', 'q5-azure-de-f0/fc2eac0c32b524de7e09c15f18aa1ca3044198f6fa6a9d65e589f8ab413db2b4', 'ed966e6800a0bdf7ca4b125f1393e406b44092852b92a386322d7ddc143b77d9'],
  ['sw-rehema', 'sw', 'q5-azure-f0/7d98673903382914dd988114f4750a5a83b0ade5522ef8b7309dd21ac5f4426c', 'fea0b0ab1d31b2b117caba44c0b2327fdbcdbd9831b40a13971ae302ab8e754e'],
  ['de-date', 'de', 'q5-azure-de-f0/80b498bdcea1554ec25428715eb02eba70969b4220dabe7ef93582cb54381c42', '1372d8f52ba447f97ccd869713d0659dabadd427011167a8fa85293bee1e72ac'],
];
function requireValue(condition, label) { if (!condition) throw new Error(label); }
function measure(value, label) { requireValue(Number.isFinite(value) && value >= 0, label); return value; }
export function parseHeaders(raw) {
  return Object.fromEntries(raw.trim().split(/\r?\n/).filter(line => /^[\w-]+:/.test(line)).map(line => { const i = line.indexOf(':'); return [line.slice(0, i).toLowerCase(), line.slice(i + 1).trim()]; }));
}
export function parseTranslation(body, source, hash) {
  const p = JSON.parse(body); const d = p.diagnostics;
  requireValue(typeof p.originalText === 'string' && p.originalText.trim() && typeof p.translatedText === 'string' && p.translatedText.trim(), 'missing originalText/translatedText');
  requireValue(p.sourceLanguage === source && p.targetLanguage === (source === 'de' ? 'sw' : 'de'), 'direction mismatch');
  requireValue(d?.transcriptionModel === 'gpt-transcribe' && d.translationModel === 'gpt-5.6-terra' && d.transcriptionFallbackUsed === false, 'model mismatch');
  requireValue(d.transcriptionProvenance?.uploadPayload?.sha256 === hash && d.transcriptionProvenance.models?.length === 1, 'upload provenance mismatch');
  for (const key of ['transcriptionMs','translationMs','translationAuthMs','translationSttMs','translationOpenAiTotalMs','translationServerPreOpenAiMs','translationBodyReadMs']) measure(d[key], key);
  return p;
}
export function parseSpeech(headers, bytes, target) {
  const d = JSON.parse(headers['x-translator-speech-timing'] || '{}');
  requireValue(d.ttsProvider === 'azure' && d.ttsRequestedModel === 'azure-speech-standard-neural' && d.ttsVoice === (target === 'de' ? 'de-DE-KatjaNeural' : 'sw-TZ-DaudiNeural') && d.ttsSpeed === 0.9, 'speech profile mismatch');
  requireValue(bytes.length > 44 && bytes.toString('ascii',0,4) === 'RIFF' && bytes.toString('ascii',8,12) === 'WAVE', 'invalid WAV');
  for (const key of ['ttsAuthMs','ttsServerPreProviderMs','ttsProviderResponseReadyMs','ttsGenerationMs','ttsServerResponseReadyMs']) measure(d[key], key);
  return d;
}
export function parseCurlTiming(stdout) {
  const m = stdout.match(/Q8RESULT:(\d{3})\|([\d.]+)\|([\d.]+)\|([\d.]+)\|([\d.]+)/);
  requireValue(m, 'missing curl receipt');
  return { status: Number(m[1]), totalMs: Number(m[2])*1000, firstByteMs: Number(m[3])*1000, connectMs: Number(m[4])*1000, tlsMs: Number(m[5])*1000 };
}
function invoke(deploy, route, args, base, cookie) {
  const r = spawnSync('vercel', ['curl',route,'--deployment',deploy,'--scope',scope,'--','--config',cookie,'--max-time','90','--dump-header',base+'.headers','--output',base+'.body','--write-out','Q8RESULT:%{http_code}|%{time_total}|%{time_starttransfer}|%{time_connect}|%{time_appconnect}',...args],{encoding:'utf8',timeout:120000,maxBuffer:1000000});
  // Curl writes the full HTTP response to disk before either parser runs.
  writeFileSync(base+'.receipt.json',JSON.stringify({exit:r.status,stdout:r.stdout,error:r.error?.code??null},null,2),{mode:0o600});
  const timing = parseCurlTiming(r.stdout || '');
  requireValue(r.status === 0 && timing.status === 200, `HTTP ${timing.status} / exit ${r.status}`);
  return { timing, headers:parseHeaders(readFileSync(base+'.headers','utf8')), body:readFileSync(base+'.body') };
}
async function main() {
  requireValue(process.argv[2] === '--live' && process.argv[3], 'usage: --live <preview-env-file>');
  process.umask(0o077);
  const folder = resolve('.translator-stt-benchmark/q8f55-regional',new Date().toISOString().replaceAll(':','-')); mkdirSync(folder,{recursive:true});
  const env = parseEnv(readFileSync(process.argv[3],'utf8')); const test = parseEnv(readFileSync('.vercel/q7b-test-login.env','utf8'));
  requireValue(env.TRANSLATOR_STT_PREVIEW_PROFILE === 'gpt-transcribe-dual-speaker' && env.TRANSLATOR_AZURE_PREVIEW_ENABLED === 'true' && env.AZURE_SPEECH_REGION === 'germanywestcentral' && env.TRANSLATOR_TTS_PROVIDER_DE === 'azure' && env.TRANSLATOR_TTS_PROVIDER_SW === 'azure', 'preview configuration mismatch');
  for (const [, , path, hash] of clips) requireValue(createHash('sha256').update(readFileSync('.tts-comparison/'+path+'.wav')).digest('hex') === hash,'audio hash mismatch');
  const tmp = mkdtempSync(join(tmpdir(),'q8f55-')); const cookie = join(tmp,'cookie');
  try {
    let cookies=[]; const s=createServerClient(env.NEXT_PUBLIC_SUPABASE_URL,env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{cookies:{getAll:()=>cookies,setAll:v=>{cookies=v}}});
    const login=await s.auth.signInWithPassword({email:test.Q7B_TEST_EMAIL,password:test.Q7B_TEST_PASSWORD}); requireValue(!login.error && login.data.user,'test login failed');
    writeFileSync(cookie,`header = "Cookie: ${cookies.map(c=>`${c.name}=${c.value}`).join('; ')}"\n`,{mode:0o600});
    const rows=[];
    for (const [i,[id,source,path,hash]] of clips.entries()) {
      for (const region of i%2 ? ['fra1','iad1'] : ['iad1','fra1']) {
        const target=source==='de'?'sw':'de'; const base=join(folder,`${region}-${id}`); const file=resolve('.tts-comparison',path+'.wav');
        const audio=readFileSync(file); const duration=Math.round((audio.length-44)/48); // Q5 PCM 24 kHz mono 16-bit
        const a=invoke(regions[region],'/api/translator/translate',['--header',`X-Translator-Correlation-Id: ${randomUUID()}`,'--form',`audio=@${file};type=audio/wav`,'--form',`sourceLanguage=${source}`,'--form',`targetLanguage=${target}`,'--form',`recordingDurationMs=${duration}`,'--form','chunkCount=1','--form',`totalChunkBytes=${audio.length}`],base+'-translate',cookie);
        const p=parseTranslation(a.body.toString(),source,hash);
        requireValue(!(p.diagnostics.providerDetectedLanguages?.length===1 && p.diagnostics.providerDetectedLanguages[0]!==source),'language mismatch; user decision required');
        const b=invoke(regions[region],'/api/translator/speech',['--header','Content-Type: application/json','--header',`X-Translator-Correlation-Id: ${randomUUID()}`,'--data-binary',JSON.stringify({text:p.translatedText,language:target,speed:0.9,voice:'alloy'})],base+'-speech',cookie);
        const speech=parseSpeech(b.headers,b.body,target);
        rows.push({region,id,source,target,originalText:p.originalText,translatedText:p.translatedText,translation:a.timing,speech:b.timing,translationDiagnostics:p.diagnostics,speechDiagnostics:speech,translationVercelId:a.headers['x-vercel-id'],speechVercelId:b.headers['x-vercel-id']});
        writeFileSync(join(folder,'results.json'),JSON.stringify(rows,null,2)); console.log(`${region} ${id} completed (${rows.length}/8)`);
      }
    }
  } finally { rmSync(tmp,{recursive:true,force:true}); }
}
if (import.meta.url===pathToFileURL(process.argv[1]).href) main().catch(e=>{console.error(e.message);process.exitCode=1});
