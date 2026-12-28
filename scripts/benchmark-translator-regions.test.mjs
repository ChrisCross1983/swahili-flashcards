import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseTranslation,parseSpeech,parseHeaders,parseCurlTiming} from './benchmark-translator-regions.mjs';
const diagnostics={transcriptionModel:'gpt-transcribe',translationModel:'gpt-5.6-terra',transcriptionFallbackUsed:false,transcriptionProvenance:{uploadPayload:{sha256:'hash'},models:[{}]},transcriptionMs:800,translationMs:900,translationAuthMs:200,translationSttMs:810,translationOpenAiTotalMs:890,translationServerPreOpenAiMs:1100,translationBodyReadMs:10};
const payload={originalText:'Nipe ndizi nne.',translatedText:'Gib mir vier Bananen.',sourceLanguage:'sw',targetLanguage:'de',diagnostics};
test('actual translation schema and error cases',()=>{
 assert.equal(parseTranslation(JSON.stringify(payload),'sw','hash').originalText,payload.originalText);
 for(const invalid of [{...payload,originalText:undefined,sourceText:'legacy'}, {...payload,diagnostics:{...diagnostics,translationAuthMs:null}}, {...payload,diagnostics:{...diagnostics,transcriptionFallbackUsed:true}}, {code:'auth_required'}, {...payload,targetLanguage:'sw'}]) assert.throws(()=>parseTranslation(JSON.stringify(invalid),'sw','hash'));
 assert.throws(()=>parseTranslation(JSON.stringify(payload),'sw','wrong hash'));
 assert.throws(()=>parseTranslation('not JSON','sw','hash'));
});
test('Azure headers and WAV validation',()=>{
 const d={ttsProvider:'azure',ttsRequestedModel:'azure-speech-standard-neural',ttsVoice:'de-DE-KatjaNeural',ttsSpeed:0.9,ttsAuthMs:200,ttsServerPreProviderMs:220,ttsProviderResponseReadyMs:600,ttsGenerationMs:610,ttsServerResponseReadyMs:850};
 const wav=Buffer.alloc(100);wav.write('RIFF');wav.write('WAVE',8);
 const headers=parseHeaders('HTTP/2 200\r\nX-Translator-Speech-Timing: '+JSON.stringify(d)+'\r\n');
 assert.equal(parseSpeech(headers,wav,'de').ttsGenerationMs,610);
 assert.throws(()=>parseSpeech(headers,wav,'sw'));assert.throws(()=>parseSpeech(headers,Buffer.alloc(0),'de'));assert.throws(()=>parseSpeech({},wav,'de'));
});
test('curl receipt including HTTP errors and missing receipt',()=>{assert.equal(parseCurlTiming('Q8RESULT:200|1.5|1.2|0.1|0.2').totalMs,1500);assert.equal(parseCurlTiming('Q8RESULT:429|1|1|0|0').status,429);assert.throws(()=>parseCurlTiming('timeout'));});
