// Preserve previously issued email links while keeping one parent entry page.
let proof=null;try{const match=location.hash.slice(1).match(/^([a-f0-9-]{36})\.([a-f0-9]{64})$/i);if(match)proof={id:match[1],token:match[2]};else{const s=JSON.parse(sessionStorage.getItem('gg-camp-email-link')||'null');if(s&&/^[a-f0-9-]{36}$/i.test(s.id)&&/^[a-f0-9]{64}$/.test(s.token))proof=s;}history.replaceState(null,'',location.pathname);}catch{}
location.replace('../weekend-camp.html'+(proof?'#camp-mail='+proof.id+'.'+proof.token:'#parent'));
