/* Dati in Dropbox (cartella dell'app). Accesso con PKCE: nessun segreto nel codice. */
"use strict";
var DB=(function(){
  var TOK="fatture-dbx", VER="fatture-verifier", KEYK="fatture-appkey", access=null, until=0;
  function get(k){try{return localStorage.getItem(k)}catch(e){return null}}
  function set(k,v){try{v==null?localStorage.removeItem(k):localStorage.setItem(k,v)}catch(e){}}
  function key(){return DROPBOX_KEY||get(KEYK)||""}
  function b64(buf){return btoa(String.fromCharCode.apply(null,new Uint8Array(buf))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"")}
  function fail(code,msg){var e=new Error(msg);e.code=code;return e}
  function net(url,opt){return fetch(url,opt).catch(function(){throw fail("offline","Non riesco a raggiungere Dropbox: controlla la connessione.")})}
  /* indirizzo da aprire per autorizzare; Dropbox mostra un codice da copiare */
  function authUrl(){var v=get(VER);if(!v){v=b64(crypto.getRandomValues(new Uint8Array(48)));set(VER,v)}
    return crypto.subtle.digest("SHA-256",new TextEncoder().encode(v)).then(function(h){
      return"https://www.dropbox.com/oauth2/authorize?response_type=code&token_access_type=offline&code_challenge_method=S256&code_challenge="+b64(h)+"&client_id="+encodeURIComponent(key())})}
  function token(params){params.client_id=key();
    return net("https://api.dropboxapi.com/oauth2/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams(params).toString()})
      .then(function(r){return r.json().then(function(j){
        if(!r.ok){if(j.error==="invalid_grant"){if(params.grant_type==="refresh_token")set(TOK,null);throw fail("auth",params.grant_type==="refresh_token"?"Bisogna ricollegare Dropbox.":"Il codice non è valido o è scaduto: riapri Dropbox e copiane uno nuovo.")}
          throw fail("auth","Dropbox non ha accettato la richiesta.")}
        access=j.access_token;until=Date.now()+(j.expires_in-120)*1000;return j})})}
  function connect(code){return token({grant_type:"authorization_code",code:code.trim(),code_verifier:get(VER)}).then(function(j){set(TOK,j.refresh_token);set(VER,null)})}
  function bearer(){if(access&&Date.now()<until)return Promise.resolve(access);
    return token({grant_type:"refresh_token",refresh_token:get(TOK)}).then(function(){return access})}
  /* gli header HTTP accettano solo ASCII */
  function arg(o){return JSON.stringify(o).replace(/[\u007f-￿]/g,function(c){return"\\u"+("000"+c.charCodeAt(0).toString(16)).slice(-4)})}
  function call(route,a,body){return bearer().then(function(t){var h={Authorization:"Bearer "+t,"Dropbox-API-Arg":arg(a)};
      if(body!=null)h["Content-Type"]="application/octet-stream";
      return net("https://content.dropboxapi.com/2/files/"+route,{method:"POST",headers:h,body:body})}).then(function(r){
      if(r.ok)return r;
      if(r.status===401){access=null;throw fail("retry","Accesso a Dropbox scaduto: riprova.")}
      return r.text().then(function(t){
        if(r.status===409&&t.indexOf("not_found")>=0)throw fail("notfound","File non trovato.");
        if(r.status===409&&t.indexOf("conflict")>=0)throw fail("conflict","Il file è cambiato nel frattempo.");
        throw fail("dropbox","Dropbox ha risposto con un errore ("+r.status+").")})})}
  function rpc(route,a){return bearer().then(function(t){
      return net("https://api.dropboxapi.com/2/files/"+route,{method:"POST",headers:{Authorization:"Bearer "+t,"Content-Type":"application/json"},body:JSON.stringify(a)})}).then(function(r){
      if(r.ok)return r.json();
      return r.text().then(function(t){throw fail(r.status===409&&t.indexOf("not_found")>=0?"notfound":"dropbox","Dropbox ha risposto con un errore ("+r.status+").")})})}
  /* tutti i file di una cartella, sottocartelle comprese */
  function list(path){var out=[];
    function page(j){j.entries.forEach(function(e){if(e[".tag"]==="file")out.push(e.path_display)});return j.has_more?rpc("list_folder/continue",{cursor:j.cursor}).then(page):out}
    return rpc("list_folder",{path:path,recursive:true}).then(page,function(e){if(e.code==="notfound")return out;throw e})}
  return{
    list:list, remove:function(path){return rpc("delete_v2",{path:path}).catch(function(e){if(e.code!=="notfound")throw e})},
    key:key, setKey:function(k){set(KEYK,k.trim());set(VER,null)},
    linked:function(){return!!(key()&&get(TOK))}, authUrl:authUrl, connect:connect,
    unlink:function(){set(TOK,null);access=null},
    read:function(path){return call("download",{path:path}).then(function(r){
      var meta=JSON.parse(r.headers.get("dropbox-api-result"));return r.text().then(function(t){return{text:t,rev:meta.rev}})})},
    /* mode: "add", "overwrite" oppure {".tag":"update",update:rev} */
    write:function(path,data,mode){return call("upload",{path:path,mode:mode,autorename:false,mute:true,strict_conflict:typeof mode!=="string"},data).then(function(r){return r.json()})}
  };
})();
