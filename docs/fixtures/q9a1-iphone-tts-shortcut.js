// Safari Shortcut: "Run JavaScript on Web Page". No provider request until a case button is tapped.
(() => {
  const deployments = {
    "swahili-flashcards-d7mjo09nq-chriscross-projects-79715c15.vercel.app": {
      format: "MP3", de: "azure-mp3:0b220379120506a8f27435d0cc772e6651183c45ff682d6c3c4ade7709853a84",
      sw: "azure-mp3:917137f6602fae34d38f5428cfcc352371a6bbef75cd8d48068a8ee23e284e5f"
    },
    "swahili-flashcards-eczgcxswb-chriscross-projects-79715c15.vercel.app": {
      format: "WAV", de: "57d283cec41a1f61b3a9296b7c82515478af2b3ce10daa5b8bae81637b4dd1e8",
      sw: "bb37e5e28f1c1dda2c7ad0c9f6cfa498351f9beddd0c345716bdbc11038be63b"
    }
  };
  const profile = deployments[location.hostname];
  if (!profile || location.pathname !== "/translator") { completion("Bitte authentifizierte Q9a.1-Preview öffnen."); return; }
  if (document.getElementById("q9a1-panel")) { completion("Testfenster bereits offen."); return; }
  const cases = [
    ["1", "de", "Eine Mango kostet achthundert Schilling, aber drei kosten zusammen zweitausend Schilling."],
    ["2", "sw", "Tafadhali subiri mbele ya lango. Tutakutana saa nne na nusu asubuhi."],
    ["3", "de", "Morgen bringst du den Wagen zuerst zur Werkstatt. Sag dem Mechaniker, dass die Bremse nur bei Regen quietscht und das Rücklicht seit gestern gar nicht mehr funktioniert. Wenn er die Teile heute nicht bekommt, soll er noch nichts ausbauen. Ruf mich danach an, auch ohne Termin."],
    ["4", "sw", "Baada ya kufunga maji, ndipo ufungue bomba hili. Weka ndoo chini yake. Usiondoe ndoo mpaka maji yakome, kisha futa sakafu kabla ya kuondoka."]
  ];
  const key = "q9a1-" + profile.format;
  const saved = JSON.parse(localStorage.getItem(key) || "{}");
  const save = () => localStorage.setItem(key, JSON.stringify(saved));
  const panel = document.createElement("section");
  panel.id = "q9a1-panel";
  panel.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:white;color:#111;padding:18px;overflow:auto;font:16px system-ui";
  document.body.append(panel);
  const heading = document.createElement("h2"); heading.textContent = "Q9a.1 " + profile.format; panel.append(heading);
  const status = document.createElement("p"); panel.append(status);
  const makeButton = (label, action) => { const b = document.createElement("button"); b.textContent = label; b.style.cssText = "display:block;margin:10px 0;padding:12px;border:1px solid #888;background:#eee;color:#111;border-radius:6px"; b.onclick = action; panel.append(b); return b; };
  let busy = false;
  const buttons = [];
  for (const [id, language, text] of cases) {
    const b = makeButton("Fall " + id + " – " + language, async () => {
      if (busy || saved[id]) return;
      busy = true; b.disabled = true; saved[id] = {id, language, text, format:profile.format, requestStarted:true}; save();
      const row = saved[id]; const start = performance.now();
      try {
        const response = await fetch("/api/translator/speech", {
          method:"POST", credentials:"same-origin", headers:{"Content-Type":"application/json","X-Translator-Correlation-Id":crypto.randomUUID()},
          body:JSON.stringify({text,language,speed:0.9,voice:"alloy",speechProfile:profile[language]})
        });
        row.headersMs = Math.round(performance.now()-start); row.status = response.status;
        row.timing = JSON.parse(response.headers.get("X-Translator-Speech-Timing") || "{}");
        row.mime = response.headers.get("content-type");
        if(!response.ok) throw Error("HTTP " + response.status);
        const reader = response.body.getReader(); const chunks = [];
        for (;;) {const part=await reader.read(); if(part.done) break; if(row.firstByteMs===undefined)row.firstByteMs=Math.round(performance.now()-start);chunks.push(part.value);}
        row.readyMs=Math.round(performance.now()-start); row.downloadMs=row.readyMs-row.headersMs;
        const blob=new Blob(chunks,{type:row.mime}); row.bytes=blob.size; row.playbacks=[];save();
        const audio = new Audio(URL.createObjectURL(blob)); audio.controls=true; audio.preload="metadata";
        const play=document.createElement("button"); play.textContent="Fall "+id+" abspielen / Replay"; play.style.cssText="display:block;padding:12px;margin:10px 0";
        let clicked, playback;
        play.onclick=()=>{clicked=performance.now();playback={replay:row.playbacks.length>0,clickedAt:new Date().toISOString()};row.playbacks.push(playback);audio.currentTime=0;audio.play().catch(e=>{playback.error=e.name;save();});};
        audio.addEventListener("playing",()=>{if(playback){playback.startMs=Math.round(performance.now()-clicked);playback.startedAt=new Date().toISOString();save();}});
        audio.addEventListener("ended",()=>{if(playback){playback.endMs=Math.round(performance.now()-clicked);playback.duration=audio.duration;save();}});
        panel.append(play,audio); status.textContent="Fall "+id+" geladen. Bitte abspielen, dann Replay. Kein neuer Download beim Replay.";
        const rating=document.createElement("textarea"); rating.placeholder="Fall "+id+": Aussprache 1–5, Verständlichkeit 1–5, Artefakte / Notizen"; rating.style.cssText="display:block;width:95%;height:85px"; rating.oninput=()=>{row.rating=rating.value;save();};panel.append(rating);
      } catch(e){row.error=String(e);status.textContent="Stopp: "+row.error;buttons.forEach(x=>x.disabled=true);save();return;}
      finally{busy=false;save();}
    });
    b.disabled=Boolean(saved[id]);buttons.push(b);
  }
  makeButton("Messreport exportieren",()=>{
    const data=JSON.stringify(saved,null,2);
    const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([data],{type:"application/json"}));a.download=key+".json";a.click();
    const field=document.createElement("textarea");field.value=data;field.style.cssText="width:95%;height:180px";panel.append(field);
  });
  completion("Testfenster bereit. Erst ein Fall-Button löst eine Azure-Anfrage aus.");
})();
