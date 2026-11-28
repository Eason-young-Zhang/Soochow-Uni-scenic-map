const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

test('native photo bridge releases all files after reads settle, including partial failure',async()=>{
  const source=fs.readFileSync(path.resolve(__dirname,'../../mobile/app-shell/web/native-photo-bridge.js'),'utf8');
  for(const failing of [false,true]) {
    let readsFinished=0,released=0;
    const items=[1,2,3].map(n=>({fileName:`photo-${n}.jpg`,fileUri:`file://${n}`}));
    const window={Capacitor:{convertFileSrc:value=>value,Plugins:{NativePhoto:{
      pickImageWithMetadata:async()=>({items}),
      releaseTemporaryImages:async({fileNames})=>{assert.equal(readsFinished,3);assert.equal(fileNames.length,3);released++;}
    }}}};
    vm.runInNewContext(source,{window,File,console,fetch:async url=>{
      await new Promise(resolve=>setTimeout(resolve,url.endsWith('3')?15:1));readsFinished++;
      return {ok:!(failing&&url.endsWith('1')),blob:async()=>new Blob(['image'],{type:'image/jpeg'})};
    }});
    if(failing)await assert.rejects(()=>window.NativePhotoBridge.pickImageWithMetadata(),/无法读取/);
    else {const result=await window.NativePhotoBridge.pickImageWithMetadata();assert.equal(result.files.length,3);assert.equal(result.coords,null);}
    assert.equal(released,1);
  }
});
