// Mosaic Label logic: a small, safe expression language for {{= …}} fields and "print when" rules,
// plus date formatting and date arithmetic. Parsed by hand: no eval, no access to the page.
(function(){
'use strict';
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
const DAYS=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const pad=(n,w=2)=>String(n).padStart(w,'0');
const isDate=v=>v instanceof Date;
const dayOfYear=d=>Math.round((Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())-Date.UTC(d.getFullYear(),0,1))/864e5)+1;
function isoWeek(d){const t=new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate()));const day=t.getUTCDay()||7;t.setUTCDate(t.getUTCDate()+4-day);
  const y0=new Date(Date.UTC(t.getUTCFullYear(),0,1));return Math.ceil(((t-y0)/864e5+1)/7);}

// Date format tokens: YYYY YY Y MMMM MMM MM M DD D dddd ddd HH H hh h mm ss A WW (ISO week) JJJ (day of year) Q, [literal text]
function formatDate(d,f){
  if(!isDate(d)||isNaN(d))return '';
  if(!f)return d.toLocaleDateString();
  return f.replace(/\[([^\]]*)\]|YYYY|YY|Y|MMMM|MMM|MM|M|DD|D|dddd|ddd|HH|H|hh|h|mm|ss|A|a|WW|JJJ|Q/g,(t,lit)=>{
    if(lit!==undefined)return lit;const H=d.getHours();
    switch(t){case 'YYYY':return String(d.getFullYear());case 'YY':return pad(d.getFullYear()%100);case 'Y':return String(d.getFullYear()%10);
      case 'MMMM':return MONTHS[d.getMonth()];case 'MMM':return MONTHS[d.getMonth()].slice(0,3);case 'MM':return pad(d.getMonth()+1);case 'M':return String(d.getMonth()+1);
      case 'DD':return pad(d.getDate());case 'D':return String(d.getDate());case 'dddd':return DAYS[d.getDay()];case 'ddd':return DAYS[d.getDay()].slice(0,3);
      case 'HH':return pad(H);case 'H':return String(H);case 'hh':return pad(H%12||12);case 'h':return String(H%12||12);
      case 'mm':return pad(d.getMinutes());case 'ss':return pad(d.getSeconds());case 'A':return H<12?'AM':'PM';case 'a':return H<12?'am':'pm';
      case 'WW':return pad(isoWeek(d));case 'JJJ':return pad(dayOfYear(d),3);case 'Q':return String(Math.floor(d.getMonth()/3)+1);}
    return t;});
}
function addTo(d,n,unit){const r=new Date(d);unit=(unit||'d').toLowerCase();
  if(unit==='d')r.setDate(r.getDate()+n);else if(unit==='w')r.setDate(r.getDate()+n*7);
  else if(unit==='m'||unit==='y'){const day=r.getDate();r.setDate(1);r.setMonth(r.getMonth()+(unit==='y'?n*12:n));
    const last=new Date(r.getFullYear(),r.getMonth()+1,0).getDate();r.setDate(Math.min(day,last));}
  else if(unit==='h')r.setHours(r.getHours()+n);
  return r;}
// Reads ISO dates (2025-12-31), dates with a given format, Excel serial numbers, and common written forms.
function parseDate(v,fmt){
  if(isDate(v))return v;const s=String(v??'').trim();if(!s)return null;
  if(fmt){const parts={};let re='^';const order=[];
    fmt.replace(/YYYY|YY|MM|M|DD|D|[^YMD]+/g,t=>{if(/^(YYYY|YY|MM|M|DD|D)$/.test(t)){order.push(t[0]);re+=t.length===4?'(\\d{4})':t.length===2?'(\\d{2})':'(\\d{1,2})';}else re+=t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');return t;});
    const m=s.match(new RegExp(re+'$'));if(!m)return null;order.forEach((k,i)=>parts[k]=+m[i+1]);
    let y=parts.Y;if(y<100)y+=2000;const d=new Date(y,(parts.M||1)-1,parts.D||1);return isNaN(d)?null:d;}
  let m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if(m)return new Date(+m[1],+m[2]-1,+m[3],+(m[4]||0),+(m[5]||0),+(m[6]||0));
  if(/^\d{5}(\.\d+)?$/.test(s)){const n=+s;const d=new Date(Date.UTC(1899,11,30)+Math.round(n*864e5));return new Date(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate(),d.getUTCHours(),d.getUTCMinutes());}
  const t=Date.parse(s);return isNaN(t)?null:new Date(t);}

function toNum(v){if(typeof v==='number')return v;if(typeof v==='boolean')return v?1:0;if(isDate(v))return v.getTime();
  const s=String(v??'').trim().replace(/^[$€£¥]\s*/,'').replace(/,(?=\d{3}(\D|$))/g,'');if(s==='')return 0;const n=Number(s);return isNaN(n)?NaN:n;}
const numLike=v=>typeof v==='number'||(typeof v==='string'&&v.trim()!==''&&!isNaN(toNum(v)));
function formatNumber(n,f){n=toNum(n);if(isNaN(n))return '';
  const [ip,dp='']=f.split('.'),dec=dp.replace(/[^0#]/g,'').length,minDec=dp.replace(/[^0]/g,'').length,minInt=ip.replace(/[^0]/g,'').length,group=ip.includes(',');
  let s=Math.abs(n).toFixed(dec);let [a,b='']=s.split('.');
  while(b.length>minDec&&b.endsWith('0'))b=b.slice(0,-1);
  a=a.padStart(minInt,'0');if(minInt===0&&a==='0'&&b)a='';
  if(group)a=a.replace(/\B(?=(\d{3})+(?!\d))/g,',');
  const pre=ip.match(/^[^#0,]*/)[0],post=(dp||ip).match(/[^#0,.]*$/)[0];
  return (n<0?'-':'')+pre+a+(b?'.'+b:'')+(post&&post!==pre?post:'');}
function toText(v){if(v==null)return '';if(isDate(v))return v.toLocaleDateString();if(typeof v==='boolean')return v?'TRUE':'FALSE';
  if(typeof v==='number'){if(!isFinite(v))return '#NUM';return String(Math.round(v*1e10)/1e10);}return String(v);}
const truthy=v=>typeof v==='boolean'?v:typeof v==='number'?v!==0:isDate(v)?true:(s=>s!==''&&s!=='0'&&s.toLowerCase()!=='false'&&s.toLowerCase()!=='no')(String(v??'').trim());
function gs1Check(d){d=String(d).replace(/\D/g,'');let s=0;for(let i=0;i<d.length;i++)s+=(+d[d.length-1-i])*(i%2?1:3);return String((10-s%10)%10);}
function mod43(v){const C='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%';let s=0;for(const c of String(v).toUpperCase()){const k=C.indexOf(c);if(k<0)return '';s+=k;}return C[s%43];}

// ---- allergens: groups of words, one group per line ("Milk: milk, butter, cream"). Used to bold allergens in text
// and by ALLERGENS() for a "Contains:" statement. Plurals (-s, -es) match too. Lines starting with # are notes;
// words starting with - are exceptions ("-cream of tartar") that are never bolded.
const ALLERGEN_DEFAULT=`Wheat: wheat, spelt, kamut, semolina, durum, farro, bulgur, couscous, triticale, einkorn, emmer
Gluten: gluten, rye, barley, oats, oat, malt
Milk: milk, butter, buttermilk, cream, cheese, yoghurt, yogurt, whey, casein, caseinate, lactose, ghee, curd, milk powder
Egg: egg, albumen, mayonnaise
Fish: fish, anchovy, anchovies, cod, haddock, hake, pollock, salmon, trout, tuna, mackerel, sardine, herring, tilapia, catfish, plaice, sole
Crustacean shellfish: crustacean, crab, lobster, prawn, shrimp, crayfish, langoustine, krill
Molluscs: mollusc, mollusk, mussel, oyster, clam, scallop, squid, calamari, octopus, cuttlefish, whelk, abalone, snail
Tree nuts: nut, almond, hazelnut, walnut, cashew, pecan, brazil nut, pistachio, macadamia, pine nut
Peanuts: peanut, groundnut, arachis
Soy: soy, soya, soybean, edamame, tofu, miso, tempeh
Sesame: sesame, tahini
Celery: celery, celeriac
Mustard: mustard
Lupin: lupin, lupine
Sulphites: sulphite, sulfite, sulphur dioxide, sulfur dioxide, metabisulphite, metabisulfite
# Words starting with - are never bolded, even though they contain an allergen word:
Not allergens: -cream of tartar, -cocoa butter, -shea butter, -coconut milk, -coconut cream, -butternut, -nut-free, -egg-free, -milk-free, -dairy-free, -gluten-free`;
let allergenSource=()=>ALLERGEN_DEFAULT;
const allergenCache=new Map();
function allergenMatcher(listText){listText=listText==null?ALLERGEN_DEFAULT:String(listText);if(allergenCache.has(listText))return allergenCache.get(listText);
  const groups=[],words=[];
  for(const line of listText.split(/\r?\n/)){const t=line.trim();if(!t||t[0]==='#')continue;const i=t.indexOf(':');
    const name=(i>=0?t.slice(0,i):t).trim(),list=(i>=0?t.slice(i+1):t).split(/[,;]/).map(w=>w.trim().toLowerCase()).filter(Boolean);
    const g=groups.length;groups.push(name);for(const w of list)if(w[0]==='-'){if(w.length>1)words.push([w.slice(1).trim(),-2]);}else words.push([w,g]);}
  words.sort((a,b)=>b[0].length-a[0].length);
  const esc=w=>w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/\s+/g,'\\s+');
  const re=words.length?new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.map(w=>esc(w[0])).join('|')})(?:e?s)?(?![\\p{L}\\p{N}])`,'giu'):null;
  const groupOf=m=>{m=m.toLowerCase().replace(/\s+/g,' ');for(const [w,g] of words)if(m===w||m===w+'s'||m===w+'es')return g;return -1;};
  const r={groups,re,groupOf};if(allergenCache.size>20)allergenCache.clear();allergenCache.set(listText,r);return r;}
// [{start, end, group}] for each allergen word in the text
function allergenMatches(text,listText){const m=allergenMatcher(listText===undefined?allergenSource():listText),out=[];if(!m.re)return out;
  for(const x of String(text).matchAll(m.re)){const g=m.groupOf(x[0]);if(g>=0)out.push({start:x.index,end:x.index+x[0].length,group:g});}return out;}
// SSCC: extension digit + GS1 company prefix + serial reference, 17 digits, then the check digit.
function sscc(ext,prefix,serial){ext=String(ext).replace(/\D/g,'');prefix=String(prefix).replace(/\D/g,'');serial=String(serial).replace(/\D/g,'');
  if(ext.length!==1)throw new Error('SSCC: the extension digit is one digit (0-9)');if(prefix.length<6||prefix.length>12)throw new Error('SSCC: the company prefix has 6 to 12 digits');
  const room=16-prefix.length;if(serial.length>room)throw new Error(`SSCC: the serial number can have at most ${room} digits with this company prefix`);
  const body=ext+prefix+serial.padStart(room,'0');return body+gs1Check(body);}

// ---- the functions available in expressions
const F={
  IF:(c,a,b)=>truthy(c)?a:(b??''),AND:(...a)=>a.every(truthy),OR:(...a)=>a.some(truthy),NOT:a=>!truthy(a),
  EMPTY:a=>toText(a).trim()==='',FIRST:(...a)=>a.find(x=>toText(x).trim()!=='')??'',
  UPPER:s=>toText(s).toUpperCase(),LOWER:s=>toText(s).toLowerCase(),PROPER:s=>toText(s).toLowerCase().replace(/(^|[\s\-'])(\p{L})/gu,(m,a,b)=>a+b.toUpperCase()),
  TRIM:s=>toText(s).trim().replace(/\s+/g,' '),LEN:s=>toText(s).length,
  LEFT:(s,n=1)=>toText(s).slice(0,Math.max(0,toNum(n))),RIGHT:(s,n=1)=>{s=toText(s);n=Math.max(0,toNum(n));return n?s.slice(-n):'';},
  MID:(s,start,n)=>toText(s).substr(Math.max(0,toNum(start)-1),n==null?undefined:Math.max(0,toNum(n))),
  REPLACE:(s,a,b='')=>toText(s).split(toText(a)).join(toText(b)),CONTAINS:(s,a)=>toText(s).toLowerCase().includes(toText(a).toLowerCase()),
  STARTSWITH:(s,a)=>toText(s).toLowerCase().startsWith(toText(a).toLowerCase()),ENDSWITH:(s,a)=>toText(s).toLowerCase().endsWith(toText(a).toLowerCase()),
  PADLEFT:(s,n,c='0')=>toText(s).padStart(toNum(n),toText(c)||' '),PADRIGHT:(s,n,c=' ')=>toText(s).padEnd(toNum(n),toText(c)||' '),
  CONCAT:(...a)=>a.map(toText).join(''),DIGITS:s=>toText(s).replace(/\D/g,''),
  NUMBER:s=>toNum(s),ROUND:(n,d=0)=>{const k=10**toNum(d);return Math.round(toNum(n)*k)/k;},FLOOR:n=>Math.floor(toNum(n)),CEILING:n=>Math.ceil(toNum(n)),
  ABS:n=>Math.abs(toNum(n)),MIN:(...a)=>Math.min(...a.map(toNum)),MAX:(...a)=>Math.max(...a.map(toNum)),MOD:(a,b)=>{a=toNum(a);b=toNum(b);return ((a%b)+b)%b;},
  FIXED:(n,d=2)=>{n=toNum(n);return isNaN(n)?'':n.toFixed(toNum(d));},
  FORMAT:(v,f)=>{f=toText(f);if(isDate(v))return formatDate(v,f);if(/^[^#0]*[#0,]+(\.[#0]+)?[^#0]*$/.test(f)&&numLike(v))return formatNumber(v,f);const d=parseDate(v);return d&&/[YMD]/.test(f)?formatDate(d,f):toText(v);},
  TODAY:()=>{const d=new Date();d.setHours(0,0,0,0);return d;},NOW:()=>new Date(),
  DATE:(y,m,d)=>new Date(toNum(y),toNum(m)-1,toNum(d)),DATEVALUE:(s,f)=>parseDate(s,f==null?null:toText(f))||'',
  ADDDAYS:(d,n)=>{d=parseDate(d);return d?addTo(d,toNum(n),'d'):'';},ADDWEEKS:(d,n)=>{d=parseDate(d);return d?addTo(d,toNum(n),'w'):'';},
  ADDMONTHS:(d,n)=>{d=parseDate(d);return d?addTo(d,toNum(n),'m'):'';},ADDYEARS:(d,n)=>{d=parseDate(d);return d?addTo(d,toNum(n),'y'):'';},
  DAYSBETWEEN:(a,b)=>{a=parseDate(a);b=parseDate(b);if(!a||!b)return '';return Math.round((Date.UTC(b.getFullYear(),b.getMonth(),b.getDate())-Date.UTC(a.getFullYear(),a.getMonth(),a.getDate()))/864e5);},
  YEAR:d=>(d=parseDate(d))?d.getFullYear():'',MONTH:d=>(d=parseDate(d))?d.getMonth()+1:'',DAY:d=>(d=parseDate(d))?d.getDate():'',
  WEEKDAY:d=>(d=parseDate(d))?d.getDay()+1:'',WEEKNUM:d=>(d=parseDate(d))?isoWeek(d):'',DAYOFYEAR:d=>(d=parseDate(d))?dayOfYear(d):'',
  CHECKDIGIT:s=>gs1Check(s),MOD43:s=>mod43(s),SSCC:(e,p,n)=>sscc(toText(e),toText(p),toText(n)),
  ALLERGENS:(s,sep=', ')=>{const m=allergenMatcher(allergenSource()),seen=new Set(allergenMatches(toText(s)).map(x=>x.group));return m.groups.filter((_,i)=>seen.has(i)).join(toText(sep));},
  SGTIN96:(gtin,serial,cp=7,filter=1)=>window.MosaicZPL.sgtin96(toText(gtin),toText(serial),toNum(cp),toNum(filter)),HEX:s=>window.MosaicZPL.toHexASCII(toText(s)),
};
const FNAMES=Object.keys(F);

// ---- tokenizer and Pratt parser
function tokenize(src){const t=[];let i=0;
  while(i<src.length){const c=src[i];
    if(/\s/.test(c)){i++;continue;}
    if(/[0-9]/.test(c)||(c==='.'&&/[0-9]/.test(src[i+1]))){const m=src.slice(i).match(/^\d*\.?\d+(e[+-]?\d+)?/i);t.push({k:'num',v:+m[0]});i+=m[0].length;continue;}
    if(c==='"'||c==="'"){let s='',j=i+1;for(;j<src.length;j++){if(src[j]===c){if(src[j+1]===c){s+=c;j++;continue;}break;}s+=src[j];}
      if(j>=src.length)throw new Error('A text value is missing its closing quote');t.push({k:'str',v:s});i=j+1;continue;}
    if(c==='['){const j=src.indexOf(']',i);if(j<0)throw new Error('A [field name] is missing its closing ]');t.push({k:'id',v:src.slice(i+1,j).trim()});i=j+1;continue;}
    if(/[\p{L}_]/u.test(c)){const m=src.slice(i).match(/^[\p{L}_][\p{L}\p{N}_.]*/u)[0];const u=m.toUpperCase();
      if(u==='AND'||u==='OR'||u==='NOT')t.push({k:'op',v:u});else if(u==='TRUE'||u==='FALSE')t.push({k:'bool',v:u==='TRUE'});else t.push({k:'id',v:m});i+=m.length;continue;}
    const two=src.slice(i,i+2);
    if(['<=','>=','<>','!=','==','&&','||'].includes(two)){t.push({k:'op',v:two==='&&'?'AND':two==='||'?'OR':two==='!='?'<>':two==='=='?'=':two});i+=2;continue;}
    if('+-*/%&=<>!(),'.includes(c)){t.push({k:c==='('||c===')'||c===','?c:'op',v:c==='!'?'NOT':c});i++;continue;}
    throw new Error(`Unexpected "${c}"`);}
  return t;}
const BP={OR:1,AND:2,'=':4,'<>':4,'<':4,'<=':4,'>':4,'>=':4,'&':5,'+':6,'-':6,'*':7,'/':7,'%':7};
function parse(src){const t=tokenize(src);let p=0;
  const peek=()=>t[p],next=()=>t[p++],expect=k=>{const x=next();if(!x||x.k!==k)throw new Error(k===')'?'A ")" is missing':`Expected "${k}"`);return x;};
  function prefix(){const x=next();if(!x)throw new Error('The expression ends too early');
    if(x.k==='num'||x.k==='str'||x.k==='bool')return {t:'lit',v:x.v};
    if(x.k==='('){const e=expr(0);expect(')');return e;}
    if(x.k==='op'&&x.v==='-')return {t:'neg',a:expr(8)};
    if(x.k==='op'&&x.v==='+')return expr(8);
    if(x.k==='op'&&x.v==='NOT')return {t:'not',a:expr(3)};
    if(x.k==='id'){if(peek()&&peek().k==='('){next();const name=x.v.toUpperCase();if(!F[name])throw new Error(`Unknown function ${x.v}()`);
        const args=[];if(peek()&&peek().k===')'){next();return {t:'call',f:name,args};}
        for(;;){args.push(expr(0));const y=next();if(!y)throw new Error('A ")" is missing');if(y.k===')')break;if(y.k!==',')throw new Error('Expected "," or ")"');}
        return {t:'call',f:name,args};}
      return {t:'ref',n:x.v};}
    throw new Error(`Unexpected "${x.v??x.k}"`);}
  function expr(rbp){let left=prefix();
    for(;;){const x=peek();if(!x||x.k!=='op'||!(x.v in BP)||BP[x.v]<=rbp)break;next();left={t:'bin',op:x.v,a:left,b:expr(BP[x.v])};}
    return left;}
  const e=expr(0);if(p<t.length)throw new Error(`Unexpected "${t[p].v??t[p].k}"`);return e;}
const cmp=(a,b)=>{if(isDate(a)||isDate(b)){const x=parseDate(a),y=parseDate(b);if(x&&y)return x-y;}
  if(numLike(a)&&numLike(b))return toNum(a)-toNum(b);const s=toText(a).toLowerCase(),u=toText(b).toLowerCase();return s<u?-1:s>u?1:0;};
function run(n,look){switch(n.t){
  case 'lit':return n.v;
  case 'ref':{const v=look(n.n);if(v===undefined)throw new Error(`Unknown field "${n.n}"`);return v;}
  case 'neg':return -toNum(run(n.a,look));
  case 'not':return !truthy(run(n.a,look));
  case 'call':{if(n.f==='IF'){return truthy(run(n.args[0],look))?(n.args[1]?run(n.args[1],look):''):(n.args[2]?run(n.args[2],look):'');}
    return F[n.f](...n.args.map(a=>run(a,look)));}
  case 'bin':{if(n.op==='AND')return truthy(run(n.a,look))&&truthy(run(n.b,look));if(n.op==='OR')return truthy(run(n.a,look))||truthy(run(n.b,look));
    const a=run(n.a,look),b=run(n.b,look);
    switch(n.op){case '&':return toText(a)+toText(b);
      case '+':if(isDate(a)&&numLike(b))return addTo(a,toNum(b),'d');if(numLike(a)&&numLike(b))return toNum(a)+toNum(b);return toText(a)+toText(b);
      case '-':if(isDate(a)&&isDate(b))return Math.round((b-a)/-864e5);if(isDate(a))return addTo(a,-toNum(b),'d');return toNum(a)-toNum(b);
      case '*':return toNum(a)*toNum(b);case '/':return toNum(b)===0?NaN:toNum(a)/toNum(b);case '%':return F.MOD(a,b);
      case '=':return cmp(a,b)===0;case '<>':return cmp(a,b)!==0;case '<':return cmp(a,b)<0;case '<=':return cmp(a,b)<=0;case '>':return cmp(a,b)>0;case '>=':return cmp(a,b)>=0;}}}}
const cache=new Map();
function compile(src){if(cache.has(src))return cache.get(src);let r;try{r={ast:parse(src)};}catch(e){r={error:e.message};}if(cache.size>500)cache.clear();cache.set(src,r);return r;}
function evaluate(src,look){const c=compile(src);if(c.error)throw new Error(c.error);return run(c.ast,look);}
// A field token like  date+30d:DD/MM/YYYY  or  Expiry:MMM YYYY  -> {name, n, unit, fmt}
function parseToken(s){const m=s.match(/^(.+?)(?:\s*([+-])\s*(\d+)\s*([dwmyh]?))?(?:\s*:\s*(.*))?$/i);if(!m)return null;
  return {name:m[1].trim(),n:m[2]?(m[2]==='-'?-1:1)*+m[3]:0,unit:m[4]||'d',fmt:m[5]};}
window.MosaicLogic={evaluate,compile,toText,truthy,formatDate,formatNumber,parseDate,addTo,parseToken,FUNCTIONS:FNAMES,isDate,allergenMatches,ALLERGEN_DEFAULT,setAllergenSource:f=>{allergenSource=f;},sscc};
})();
