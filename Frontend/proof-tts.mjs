import fs from 'fs';
for (const line of fs.readFileSync('.env.local','utf8').split(/\r?\n/)) { const m=line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if(m&&!process.env[m[1]]) process.env[m[1]]=m[2].replace(/^["']|["']$/g,''); }
const { synthesizeSpeech, supportsExpressAs } = await import('./src/lib/voice/azure-speech.ts');
const { sanitizeSpokenReply } = await import('./src/lib/voice/conversation.ts');
console.log('express-as supported for bn-BD-NabanitaNeural:', supportsExpressAs('bn-BD-NabanitaNeural'));
console.log('express-as supported for en-US-JennyNeural   :', supportsExpressAs('en-US-JennyNeural'));
const line = 'ডাক্তার শাহিদা বুলবুল, ফি 500 টাকা, সময় 05:00 PM। বুক করে দেব?';
console.log('spoken line :', line);
console.log('sanitized   :', sanitizeSpokenReply(line));
const t0 = Date.now();
const mp3 = await synthesizeSpeech(line);
console.log(`TTS bytes=${mp3.length} ms=${Date.now()-t0} header=${mp3.subarray(0,3).toString('hex')}`);
fs.writeFileSync('./proof/sample-bn.mp3', mp3);
const en = await synthesizeSpeech('I understand. Shall I book the appointment for you?');
console.log(`TTS(en) bytes=${en.length}`);
