import {createHash} from 'node:crypto';

// A file opened from disk has an opaque origin in Chromium. Its module
// worker and AudioWorklet use bundled data URLs. The hosted frame keeps
// its own policy, with the editor served as a same-origin script.
export function offlineDocument(template,credit,script,texel) {
  const body='\n'+script+'\n';
  const hash=createHash('sha256').update(body).digest('base64');
  const policy="script-src 'sha256-"+hash+"' 'wasm-unsafe-eval'"+(texel?' data:':'')+
    "; style-src 'unsafe-inline'; worker-src blob:"+(texel?' data:':'')+"; base-uri 'none'; form-action 'none'";
  const slot="script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'unsafe-inline'; worker-src blob:";
  if (!template.includes(slot) || /<\/script/i.test(script)) throw Error('Check the Studio script and policy.');
  return template.replace(slot,policy)
    .replace('<!-- studio -->',()=>credit+'\n<script type="module">'+body+'</script>');
}
