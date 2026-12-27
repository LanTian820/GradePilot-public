"""Local files only. A temporary Chrome profile and a stub replace the site and model."""
import subprocess
import tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
chrome = r'C:\Program Files\Google\Chrome\Application\chrome.exe'
stub = """
<script>
window.onerror = message => document.documentElement.dataset.error = message;
let disconnect;
function mockPort(native) {
  let deliver;
  return {
    onMessage:{addListener(f){deliver=f;if(!native && !location.search) queueMicrotask(()=>initial());}},
    onDisconnect:{addListener(f){if(native) disconnect=f}},
    disconnect(){},
    postMessage(m){
      if(native && m.action!=="info") throw Error("unexpected model request");
      const data = native ? {id:m.id,result:{host:"local.invalid",model:"mock",session:"x"}} :
        {supported:true,running:true,visible:true,candidates:[],examName:"测试考试",examId:"exam:1",
        subject:"测试",question:"1",codeno:"00001",maxScore:"6",step:"1",progress:"10"};
      queueMicrotask(()=>deliver(data));
    }
  };
}
window.chrome.runtime={connectNative:()=>mockPort(true)};
let initial;
window.chrome.tabs={connect(){const p=mockPort(false);initial=()=>p.postMessage({});return p;},query:async()=>[{id:1,windowId:1}]};
Object.defineProperty(navigator,"locks",{value:{request:(key,opts,fn)=>fn({})}});
</script>
"""
checks = """
<script>
setTimeout(async()=>{
  const check=(v,msg)=>{if(!v)throw Error(msg)};
  try {
    check(!document.documentElement.dataset.error,document.documentElement.dataset.error);
    check($("service").dataset.ready==="true","startup");
    check($("subject").value==="测试","editor");
    check($("batch").hidden!==inBatch,"layout");
    if(inBatch){
      check($("mode").value==="suggest" && $("autoSettings").hidden,"unsafe default");
      $("mode").value="auto";
      $("mode").onchange();
      check(!$("autoSettings").hidden && $("once").hidden && $("run").disabled,"auto controls");
    } else check(!$("openBatch").disabled,"launch");
    disconnect();
    check(!$("serviceHelp").hidden,"disconnect");
    await $("service").onclick();
    check($("serviceHelp").hidden && $("service").dataset.ready==="true","retry");
    document.body.textContent="PASS controls";
  } catch(e) { document.body.textContent=e.stack; }
},150);
</script>
"""
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
    folder = Path(tmp)
    page = folder / 'offline.html'
    html = (root/'code/popup.html').read_text(encoding='utf8')
    base = '<base href="' + (root/'code').as_uri() + '/">'
    page.write_text(html.replace('</head>', base + stub + '</head>').replace('</body>', checks + '</body>'),
                    encoding='utf8')
    for url, expected in [(page.as_uri(), 'controls'), (page.as_uri()+'?batch=1&window=1','controls'),
                          ((root/'tests/submission.html').as_uri(),'offline form, blocked 10')]:
        result = subprocess.run([chrome,'--headless','--no-first-run','--disable-background-networking',
            '--disable-sync','--disable-gpu','--user-data-dir='+str(folder/'profile'),
            '--virtual-time-budget=1000','--dump-dom',url],capture_output=True,timeout=20,check=True)
        output = result.stdout.decode('utf8','replace').replace('\r','').replace('\n','')
        assert '<body' in output and '>PASS '+expected+'</body>' in output, output[-400:]
        print('PASS',expected)
