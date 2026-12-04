// Mosaic Label barcode encoders: 1D (Code 128, GS1-128, Code 39, EAN/UPC, ITF, Codabar, GS1 DataBar)
// and 2D (QR, Data Matrix, PDF417, Aztec). Pure JavaScript, no dependencies.
// 1D encoders return {bits:'1010…', lp, rp (quiet modules reserved for printed digits), guards, hr:[{s,a,b}], bearer}.
// 2D encoders return {grid: rows of booleans, rows, cols, info}. Errors come back as {error:'…'}.
(function(){
'use strict';
const C128=('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 '+
  '221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 '+
  '231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 '+
  '314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 '+
  '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 '+
  '114131 311141 411131 211412 211214 211232 2331112').split(' ');
const widthsToBits=(w,startBar=true)=>{let s='',bar=startBar;for(const c of w){s+=(bar?'1':'0').repeat(+c);bar=!bar;}return s;};
function enc128(v,hrText){
  if(!v.length)return {error:'Enter a value to encode'};
  for(const ch of v){const c=ch.charCodeAt(0);if(ch!==FNC1&&(c<32||c>126))return {error:`Code 128 can't encode "${ch}"`};}
  const codes=[];let i=0,set;
  const digitsAt=k=>{let n=0;while(k+n<v.length&&/\d/.test(v[k+n]))n++;return n;};
  // Start in C when the value opens with 4+ digits (or is only digits, even length); switch sets for long digit runs.
  const f0=v[0]===FNC1?1:0,lead=digitsAt(f0);
  if(lead>=4||(lead===v.length-f0&&lead>=2&&lead%2===0)){set='C';codes.push(105);}else{set='B';codes.push(104);}
  while(i<v.length){
    if(v[i]===FNC1){codes.push(102);i++;continue;}
    const run=digitsAt(i);
    if(set==='C'){
      if(run>=2){codes.push(+v.substr(i,2));i+=2;continue;}
      set='B';codes.push(100);continue;
    }
    if(run>=4&&(i+run===v.length||v[i+run]===FNC1||run>=6)){const even=run-(run%2);if(run%2){codes.push(v.charCodeAt(i)-32);i++;}codes.push(99);set='C';for(let k=0;k<even;k+=2){codes.push(+v.substr(i,2));i+=2;}continue;}
    codes.push(v.charCodeAt(i)-32);i++;
  }
  let sum=codes[0];for(let k=1;k<codes.length;k++)sum+=k*codes[k];codes.push(sum%103);
  const bits=codes.map(c=>widthsToBits(C128[c])).join('')+widthsToBits(C128[106]);
  return {bits,lp:0,rp:0,hr:[{s:hrText||v,a:0,b:bits.length}]};
}
const C39={'0':'nnnwwnwnn','1':'wnnwnnnnw','2':'nnwwnnnnw','3':'wnwwnnnnn','4':'nnnwwnnnw','5':'wnnwwnnnn','6':'nnwwwnnnn','7':'nnnwnnwnw','8':'wnnwnnwnn','9':'nnwwnnwnn',
  A:'wnnnnwnnw',B:'nnwnnwnnw',C:'wnwnnwnnn',D:'nnnnwwnnw',E:'wnnnwwnnn',F:'nnwnwwnnn',G:'nnnnnwwnw',H:'wnnnnwwnn',I:'nnwnnwwnn',J:'nnnnwwwnn',K:'wnnnnnnww',L:'nnwnnnnww',M:'wnwnnnnwn',
  N:'nnnnwnnww',O:'wnnnwnnwn',P:'nnwnwnnwn',Q:'nnnnnnwww',R:'wnnnnnwwn',S:'nnwnnnwwn',T:'nnnnwnwwn',U:'wwnnnnnnw',V:'nwwnnnnnw',W:'wwwnnnnnn',X:'nwnnwnnnw',Y:'wwnnwnnnn',Z:'nwwnwnnnn',
  '-':'nwnnnnwnw','.':'wwnnnnwnn',' ':'nwwnnnwnn','$':'nwnwnwnnn','/':'nwnwnnnwn','+':'nwnnnwnwn','%':'nnnwnwnwn','*':'nwnnwnwnn'};
const nwBits=(p,startBar=true)=>widthsToBits([...p].map(c=>c==='w'?3:1).join(''),startBar);
function enc39(v){
  v=v.toUpperCase();if(!v.length)return {error:'Enter a value to encode'};
  for(const ch of v)if(!C39[ch]||ch==='*')return {error:`Code 39 can't encode "${ch}" (use A–Z, 0–9, space and - . $ / + %)`};
  const bits=['*',...v,'*'].map(c=>nwBits(C39[c])).join('0');
  return {bits,lp:0,rp:0,hr:[{s:'*'+v+'*',a:0,b:bits.length}]};
}
const EAN_L=['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
const EAN_R=EAN_L.map(s=>[...s].map(c=>c==='1'?'0':'1').join(''));
const EAN_G=EAN_R.map(s=>[...s].reverse().join(''));
const EAN_PAR=['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];
const eanCheck=d=>{let s=0;for(let i=0;i<d.length;i++)s+=(+d[i])*((d.length-i)%2?3:1);return (10-s%10)%10;};
function digitsWithCheck(v,n,name){
  v=v.replace(/\s/g,'');if(!/^\d+$/.test(v))return {error:`${name} needs digits only`};
  if(v.length===n-1)return {d:v+eanCheck(v)};
  if(v.length===n){if(+v[n-1]!==eanCheck(v.slice(0,n-1)))return {error:`Check digit should be ${eanCheck(v.slice(0,n-1))} (or enter ${n-1} digits and it's added for you)`};return {d:v};}
  return {error:`${name} needs ${n-1} digits (the check digit is added) or ${n} digits`};
}
function encEAN13(v,upc){
  const r=upc?digitsWithCheck(v,12,'UPC-A'):digitsWithCheck(v,13,'EAN-13');if(r.error)return r;
  const d=upc?'0'+r.d:r.d,par=EAN_PAR[+d[0]];let bits='101';
  for(let i=1;i<=6;i++)bits+=(par[i-1]==='L'?EAN_L:EAN_G)[+d[i]];bits+='01010';for(let i=7;i<=12;i++)bits+=EAN_R[+d[i]];bits+='101';
  if(upc)return {bits,lp:9,rp:9,guards:[[0,10],[45,50],[85,95]],hr:[{s:d[1],a:-9,b:-1,side:1},{s:d.slice(2,7),a:10,b:45},{s:d.slice(7,12),a:50,b:85},{s:d[12],a:96,b:104,side:1}]};
  return {bits,lp:9,rp:2,guards:[[0,3],[45,50],[92,95]],hr:[{s:d[0],a:-9,b:-1,side:1},{s:d.slice(1,7),a:3,b:45},{s:d.slice(7),a:50,b:92}]};
}
function encEAN8(v){const r=digitsWithCheck(v,8,'EAN-8');if(r.error)return r;const d=r.d;let bits='101';
  for(let i=0;i<4;i++)bits+=EAN_L[+d[i]];bits+='01010';for(let i=4;i<8;i++)bits+=EAN_R[+d[i]];bits+='101';
  return {bits,lp:2,rp:2,guards:[[0,3],[31,36],[64,67]],hr:[{s:d.slice(0,4),a:3,b:31},{s:d.slice(4),a:36,b:64}]};}
const I25=['nnwwn','wnnnw','nwnnw','wwnnn','nnwnw','wnwnn','nwwnn','nnnww','wnnwn','nwnwn'];
function encITF14(v){const r=digitsWithCheck(v,14,'ITF-14');if(r.error)return r;const d=r.d;let w='1111';
  for(let i=0;i<14;i+=2){const a=I25[+d[i]],b=I25[+d[i+1]];for(let k=0;k<5;k++)w+=(a[k]==='w'?'3':'1')+(b[k]==='w'?'3':'1');}
  w+='311';const bits=widthsToBits(w);return {bits,lp:15,rp:15,bearer:true,hr:[{s:d,a:0,b:bits.length}]};}

// ---- QR code (byte mode, versions 1–40, all four error-correction levels)
const QR_ECC={L:[-1,7,10,15,20,26,18,20,24,30,18,20,24,26,30,22,24,28,30,28,28,28,28,30,30,26,28,30,30,30,30,30,30,30,30,30,30,30,30,30,30],
  M:[-1,10,16,26,18,24,16,18,22,22,26,30,22,22,24,24,28,28,26,26,26,26,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28],
  Q:[-1,13,22,18,26,18,24,18,22,20,24,28,26,24,20,30,24,28,28,26,30,28,30,30,30,30,28,30,30,30,30,30,30,30,30,30,30,30,30,30,30],
  H:[-1,17,28,22,16,22,28,26,26,24,28,24,28,22,24,24,30,28,28,26,28,30,24,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30]};
const QR_BLK={L:[-1,1,1,1,1,1,2,2,2,2,4,4,4,4,4,6,6,6,6,7,8,8,9,9,10,12,12,12,13,14,15,16,17,18,19,19,20,21,22,24,25],
  M:[-1,1,1,1,2,2,4,4,4,5,5,5,8,9,9,10,10,11,13,14,16,17,17,18,20,21,23,25,26,28,29,31,33,35,37,38,40,43,45,47,49],
  Q:[-1,1,1,2,2,4,4,6,6,8,8,8,10,12,16,12,17,16,18,21,20,23,23,25,27,29,34,34,35,38,40,43,45,48,51,53,56,59,62,65,68],
  H:[-1,1,1,2,4,4,4,5,6,8,8,11,11,16,16,18,16,19,21,25,25,25,34,30,32,35,37,40,42,45,48,51,54,57,60,63,66,70,74,77,81]};
const QR_FMT={L:1,M:0,Q:3,H:2};
const gfMul=(x,y)=>{let z=0;for(let i=7;i>=0;i--){z=(z<<1)^((z>>>7)*0x11D);z^=((y>>>i)&1)*x;}return z;};
function rsDivisor(deg){const r=new Array(deg).fill(0);r[deg-1]=1;let root=1;for(let i=0;i<deg;i++){for(let j=0;j<deg;j++){r[j]=gfMul(r[j],root);if(j+1<deg)r[j]^=r[j+1];}root=gfMul(root,2);}return r;}
function rsRemainder(data,div){const r=div.map(()=>0);for(const b of data){const f=b^r.shift();r.push(0);div.forEach((c,i)=>r[i]^=gfMul(c,f));}return r;}
const rawModules=v=>{let r=(16*v+128)*v+64;if(v>=2){const n=Math.floor(v/7)+2;r-=(25*n-10)*n-55;if(v>=7)r-=36;}return r;};
const dataCodewords=(v,e)=>Math.floor(rawModules(v)/8)-QR_ECC[e][v]*QR_BLK[e][v];
function alignPos(v){if(v===1)return [];const n=Math.floor(v/7)+2,size=v*4+17,step=v===32?26:Math.ceil((v*4+4)/(n*2-2))*2;const r=[6];for(let p=size-7;r.length<n;p-=step)r.splice(1,0,p);return r;}
function encQR(text,ecl='M',gs1){
  if(gs1){const g=parseGS1(text);if(g.error)return g;text=g.s.split(FNC1).join('\u001d');}
  if(!text.length)return {error:'Enter a value to encode'};
  const bytes=[...new TextEncoder().encode(text)],eci=!gs1&&/[^\x00-\x7f]/.test(text),extra=(gs1?4:0)+(eci?12:0);let ver=0;
  for(let v=1;v<=40;v++){const cc=v<10?8:16;if(extra+4+cc+bytes.length*8<=dataCodewords(v,ecl)*8){ver=v;break;}}
  if(!ver)return {error:'Too much data for a QR code — shorten it or lower the error correction'};
  const cap=dataCodewords(ver,ecl)*8,bb=[];const put=(val,n)=>{for(let i=n-1;i>=0;i--)bb.push((val>>>i)&1);};
  if(gs1)put(5,4);if(eci){put(7,4);put(26,8);}put(4,4);put(bytes.length,ver<10?8:16);bytes.forEach(b=>put(b,8));put(0,Math.min(4,cap-bb.length));put(0,(8-bb.length%8)%8);
  for(let p=0xEC;bb.length<cap;p^=0xEC^0x11)put(p,8);
  const data=[];for(let i=0;i<bb.length;i+=8){let b=0;for(let k=0;k<8;k++)b=b<<1|bb[i+k];data.push(b);}
  // error correction + interleave
  const nb=QR_BLK[ecl][ver],el=QR_ECC[ecl][ver],raw=Math.floor(rawModules(ver)/8),nShort=nb-raw%nb,shortLen=Math.floor(raw/nb),div=rsDivisor(el),blocks=[];
  for(let i=0,k=0;i<nb;i++){const d=data.slice(k,k+shortLen-el+(i<nShort?0:1));k+=d.length;const e=rsRemainder(d,div);if(i<nShort)d.push(0);blocks.push(d.concat(e));}
  const cw=[];for(let i=0;i<blocks[0].length;i++)blocks.forEach((b,j)=>{if(i!==shortLen-el||j>=nShort)cw.push(b[i]);});
  // matrix
  const size=ver*4+17,M=[...Array(size)].map(()=>new Array(size).fill(false)),F=[...Array(size)].map(()=>new Array(size).fill(false));
  const set=(x,y,d)=>{M[y][x]=d;F[y][x]=true;};
  for(let i=0;i<size;i++){set(6,i,i%2===0);set(i,6,i%2===0);}
  for(const [cx,cy] of [[3,3],[size-4,3],[3,size-4]])for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){const x=cx+dx,y=cy+dy,d=Math.max(Math.abs(dx),Math.abs(dy));if(x>=0&&y>=0&&x<size&&y<size)set(x,y,d!==2&&d!==4);}
  const ap=alignPos(ver),na=ap.length;
  for(let i=0;i<na;i++)for(let j=0;j<na;j++){if((i===0&&j===0)||(i===0&&j===na-1)||(i===na-1&&j===0))continue;for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)set(ap[i]+dx,ap[j]+dy,Math.max(Math.abs(dx),Math.abs(dy))!==1);}
  const drawFormat=mask=>{const d=QR_FMT[ecl]<<3|mask;let r=d;for(let i=0;i<10;i++)r=(r<<1)^((r>>>9)*0x537);const bits=(d<<10|r)^0x5412,b=i=>((bits>>>i)&1)===1;
    for(let i=0;i<=5;i++)set(8,i,b(i));set(8,7,b(6));set(8,8,b(7));set(7,8,b(8));for(let i=9;i<15;i++)set(14-i,8,b(i));
    for(let i=0;i<8;i++)set(size-1-i,8,b(i));for(let i=8;i<15;i++)set(8,size-15+i,b(i));set(8,size-8,true);};
  drawFormat(0);
  if(ver>=7){let r=ver;for(let i=0;i<12;i++)r=(r<<1)^((r>>>11)*0x1F25);const bits=ver<<12|r;for(let i=0;i<18;i++){const bt=((bits>>>i)&1)===1,a=size-11+i%3,b=Math.floor(i/3);set(a,b,bt);set(b,a,bt);}}
  let bi=0;
  for(let right=size-1;right>=1;right-=2){if(right===6)right=5;for(let vert=0;vert<size;vert++)for(let j=0;j<2;j++){const x=right-j,up=((right+1)&2)===0,y=up?size-1-vert:vert;
    if(!F[y][x]&&bi<cw.length*8){M[y][x]=((cw[bi>>>3]>>>(7-(bi&7)))&1)===1;bi++;}}}
  const maskFn=[(x,y)=>(x+y)%2===0,(x,y)=>y%2===0,(x,y)=>x%3===0,(x,y)=>(x+y)%3===0,(x,y)=>(Math.floor(x/3)+Math.floor(y/2))%2===0,(x,y)=>x*y%2+x*y%3===0,(x,y)=>(x*y%2+x*y%3)%2===0,(x,y)=>((x+y)%2+x*y%3)%2===0];
  const applyMask=m=>{for(let y=0;y<size;y++)for(let x=0;x<size;x++)if(!F[y][x]&&maskFn[m](x,y))M[y][x]=!M[y][x];};
  const penalty=()=>{let p=0,dark=0;
    for(let y=0;y<size;y++){let run=1;for(let x=1;x<=size;x++){if(x<size&&M[y][x]===M[y][x-1])run++;else{if(run>=5)p+=run-2;run=1;}}}
    for(let x=0;x<size;x++){let run=1;for(let y=1;y<=size;y++){if(y<size&&M[y][x]===M[y-1][x])run++;else{if(run>=5)p+=run-2;run=1;}}}
    for(let y=0;y<size-1;y++)for(let x=0;x<size-1;x++){const c=M[y][x];if(c===M[y][x+1]&&c===M[y+1][x]&&c===M[y+1][x+1])p+=3;}
    for(let y=0;y<size;y++){const r=M[y];for(let x=0;x+10<size;x++){const s=r.slice(x,x+11).map(v=>v?1:0).join('');if(s==='10111010000'||s==='00001011101')p+=40;}}
    for(let x=0;x<size;x++){for(let y=0;y+10<size;y++){let s='';for(let k=0;k<11;k++)s+=M[y+k][x]?1:0;if(s==='10111010000'||s==='00001011101')p+=40;}}
    for(const r of M)for(const v of r)if(v)dark++;p+=Math.floor(Math.abs(dark*20-size*size*10)/(size*size))*10;return p;};
  let best=0,bestP=Infinity;
  for(let m=0;m<8;m++){applyMask(m);drawFormat(m);const p=penalty();if(p<bestP){bestP=p;best=m;}applyMask(m);}
  applyMask(best);drawFormat(best);
  return {grid:M,rows:size,cols:size,ver,info:`Version ${ver} · ${size} × ${size} modules`};
}
// ---- GS1 Application Identifiers
// Input looks like (01)09506000134352(17)251231(10)ABC123. AIs with a predefined length need no separator;
// every other AI is followed by FNC1 unless it is the last one.
const GS1_FIXED={'00':18,'01':14,'02':14,'03':14,'04':16,'11':6,'12':6,'13':6,'14':6,'15':6,'16':6,'17':6,'18':6,'19':6,'20':2,'31':6,'32':6,'33':6,'34':6,'35':6,'36':6,'41':13};
const FNC1='ñ';
function parseGS1(v){
  v=String(v).trim();if(!v)return {error:'Enter GS1 data such as (01)09506000134352(17)251231(10)ABC123'};
  if(v[0]!=='(')return {error:'GS1 data starts with an AI in brackets, e.g. (01)09506000134352'};
  const parts=[],re=/\((\d{2,4})\)([^()]*)/g;let m,pos=0;
  while((m=re.exec(v))){if(m.index!==pos)return {error:'Could not read the GS1 data near "'+v.slice(pos,pos+12)+'"'};pos=re.lastIndex;
    let ai=m[1],d=m[2].trim();if(!d)return {error:`AI (${ai}) has no data`};
    const fixed=GS1_FIXED[ai.slice(0,2)];
    if(['00','01','02'].includes(ai)){if(!/^\d+$/.test(d))return {error:`AI (${ai}) needs digits only`};const n=ai==='00'?18:14;
      if(d.length===n-1)d+=eanCheck(d);else if(d.length!==n)return {error:`AI (${ai}) needs ${n-1} or ${n} digits`};else if(+d[n-1]!==eanCheck(d.slice(0,n-1)))return {error:`AI (${ai}) check digit should be ${eanCheck(d.slice(0,n-1))}`};}
    else if(fixed&&d.length!==fixed)return {error:`AI (${ai}) needs exactly ${fixed} characters`};
    if(/^1[1-7]$/.test(ai)&&!/^\d{6}$/.test(d))return {error:`AI (${ai}) is a date: 6 digits YYMMDD`};
    if(d.length>90)return {error:`AI (${ai}) data is too long`};
    for(const ch of d){const c=ch.charCodeAt(0);if(c<33||c>126)return {error:`"${ch}" isn't allowed in GS1 data`};}
    parts.push({ai,d,fixed:!!fixed});}
  if(pos!==v.length||!parts.length)return {error:'Could not read the GS1 data near "'+v.slice(pos,pos+12)+'"'};
  // Element string with FNC1 separators (the leading FNC1 is added by each symbology)
  let s='';parts.forEach((p,i)=>{s+=p.ai+p.d;if(!p.fixed&&i<parts.length-1)s+=FNC1;});
  return {parts,s,hr:parts.map(p=>`(${p.ai})${p.d}`).join('')};
}
function encGS1_128(v){const g=parseGS1(v);if(g.error)return g;const r=enc128(FNC1+g.s,g.hr);return r;}

// ---- UPC-E (6 digits, number system 0 or 1, check digit from the expanded UPC-A)
const UPCE_PAR=['EEEOOO','EEOEOO','EEOOEO','EEOOOE','EOEEOO','EOOEEO','EOOOEE','EOEOEO','EOEOOE','EOOEOE'];
function upceToA(ns,d){const [d1,d2,d3,d4,d5,d6]=d;const m=+d6<=2?d1+d2+d6+'0000'+d3+d4+d5:d6==='3'?d1+d2+d3+'00000'+d4+d5:d6==='4'?d1+d2+d3+d4+'00000'+d5:d1+d2+d3+d4+d5+'0000'+d6;return ns+m;}
function encUPCE(v){v=v.replace(/\s/g,'');if(!/^\d+$/.test(v))return {error:'UPC-E needs digits only'};
  let ns='0',d;if(v.length===6)d=v;else if(v.length===7||v.length===8){ns=v[0];d=v.slice(1,7);}else return {error:'UPC-E needs 6 digits (or 7–8 with number system and check digit)'};
  if(ns!=='0'&&ns!=='1')return {error:'UPC-E number system must be 0 or 1'};
  const a=upceToA(ns,d),chk=eanCheck(a);if(v.length===8&&+v[7]!==chk)return {error:`Check digit should be ${chk}`};
  let par=UPCE_PAR[chk];if(ns==='1')par=[...par].map(c=>c==='E'?'O':'E').join('');
  let bits='101';for(let i=0;i<6;i++)bits+=(par[i]==='O'?EAN_L:EAN_G)[+d[i]];bits+='010101';
  return {bits,lp:9,rp:9,guards:[[0,3],[45,51]],hr:[{s:ns,a:-9,b:-1,side:1},{s:d,a:3,b:45},{s:String(chk),a:52,b:60,side:1}]};}
// ---- Interleaved 2 of 5 (even number of digits; a leading 0 is added when needed)
function encI25(v){v=v.replace(/\s/g,'');if(!/^\d+$/.test(v))return {error:'Interleaved 2 of 5 needs digits only'};if(!v)return {error:'Enter a value to encode'};if(v.length%2)v='0'+v;
  let w='1111';for(let i=0;i<v.length;i+=2){const a=I25[+v[i]],b=I25[+v[i+1]];for(let k=0;k<5;k++)w+=(a[k]==='w'?'3':'1')+(b[k]==='w'?'3':'1');}w+='311';
  const bits=widthsToBits(w);return {bits,lp:10,rp:10,hr:[{s:v,a:0,b:bits.length}]};}
// ---- Codabar (start/stop A–D; A is used when none is given)
const CODABAR={'0':'nnnnnww','1':'nnnnwwn','2':'nnnwnnw','3':'wwnnnnn','4':'nnwnnwn','5':'wnnnnwn','6':'nwnnnnw','7':'nwnnwnn','8':'nwwnnnn','9':'wnnwnnn','-':'nnnwwnn','$':'nnwwnnn',
  ':':'wnnnwnw','/':'wnwnnnw','.':'wnwnwnn','+':'nnwnwnw',A:'nnwwnwn',B:'nwnwnnw',C:'nnnwnww',D:'nnnwwwn'};
function encCodabar(v){v=v.toUpperCase().replace(/\s/g,'');if(!v)return {error:'Enter a value to encode'};
  if(!/^[ABCD]/.test(v))v='A'+v;if(!/[ABCD]$/.test(v.slice(1))||v.length<3)v+='A';
  const body=v.slice(1,-1);for(const ch of body)if(!CODABAR[ch]||/[ABCD]/.test(ch))return {error:`Codabar can't encode "${ch}" (use 0–9 - $ : / . +)`};
  const bits=[...v].map(c=>widthsToBits([...CODABAR[c]].map(x=>x==='w'?'3':'1').join(''))).join('0');return {bits,lp:0,rp:0,hr:[{s:body,a:0,b:bits.length}]};}

// ---- GS1 DataBar Omnidirectional (14-digit GTIN)
const RSS_W=[...Array(32)].map((_,i)=>{let v=1;for(let k=0;k<i;k++)v=v*3%79;return v;});
const RSS_FINDER=[3,8,2,1,1,3,5,5,1,1,3,3,7,1,1,3,1,9,1,1,2,7,4,1,1,2,5,6,1,1,2,3,8,1,1,1,5,7,1,1,1,3,9,1,1];
function combins(n,r){let maxD,minD;if(n-r>r){minD=r;maxD=n-r;}else{minD=n-r;maxD=r;}let val=1,j=1;for(let i=n;i>maxD;i--){val*=i;if(j<=minD){val/=j;j++;}}for(;j<=minD;j++)val/=j;return val;}
function rssWidths(val,n,elements,maxWidth,noNarrow){const widths=[];let narrowMask=0,bar,elmWidth,subVal;
  for(bar=0;bar<elements-1;bar++){for(elmWidth=1,narrowMask|=1<<bar;;elmWidth++,narrowMask&=~(1<<bar)){
      subVal=combins(n-elmWidth-1,elements-bar-2);
      if(!noNarrow&&!narrowMask&&n-elmWidth-(elements-bar-1)>=elements-bar-1)subVal-=combins(n-elmWidth-(elements-bar),elements-bar-2);
      if(elements-bar-1>1){let lessVal=0;for(let mxw=n-elmWidth-(elements-bar-2);mxw>maxWidth;mxw--)lessVal+=combins(n-elmWidth-mxw-1,elements-bar-3);subVal-=lessVal*(elements-1-bar);}
      else if(n-elmWidth>maxWidth)subVal--;
      val-=subVal;if(val<0)break;}
    val+=subVal;n-=elmWidth;widths[bar]=elmWidth;}
  widths[bar]=n;return widths;}
function encDataBar(v){v=v.replace(/^\(01\)/,'').replace(/\s/g,'');if(!/^\d+$/.test(v))return {error:'GS1 DataBar needs a GTIN: digits only'};
  if(v.length<=13)v=v.padStart(13,'0')+eanCheck(v.padStart(13,'0'));else if(v.length===14){if(+v[13]!==eanCheck(v.slice(0,13)))return {error:`Check digit should be ${eanCheck(v.slice(0,13))}`};}else return {error:'GS1 DataBar holds a 14-digit GTIN (13 digits + check digit)'};
  const acc=BigInt(v.slice(0,13)),L=Number(acc/4537077n),R=Number(acc%4537077n),chars=[Math.floor(L/1597),L%1597,Math.floor(R/1597),R%1597];
  const OG=[0,161,961,2015,2715,2841],OT=[1,10,34,70,126],OW=[8,6,4,3,1],IG=[0,336,1036,1516,1597],IT=[4,20,48,81],IW=[2,4,6,8];
  const dw=[...Array(8)].map(()=>[0,0,0,0]);
  chars.forEach((c,i)=>{let g=0,odd,even,mo,me,wo;
    if(i%2===0){while(c>=OG[g+1])g++;odd=Math.floor((c-OG[g])/OT[g]);even=(c-OG[g])%OT[g];mo=12-2*g;me=4+2*g;wo=OW[g];
      const a=rssWidths(odd,mo,4,wo,1),b=rssWidths(even,me,4,9-wo,0);for(let k=0;k<4;k++){dw[k*2][i]=a[k];dw[k*2+1][i]=b[k];}}
    else{while(c>=IG[g+1])g++;odd=(c-IG[g])%IT[g];even=Math.floor((c-IG[g])/IT[g]);me=10-2*g;mo=5+2*g;wo=IW[g];
      const a=rssWidths(odd,mo,4,wo,0),b=rssWidths(even,me,4,9-wo,1);for(let k=0;k<4;k++){dw[k*2][i]=a[k];dw[k*2+1][i]=b[k];}}});
  let cs=0;for(let i=0;i<8;i++)cs+=RSS_W[i]*dw[i][0]+RSS_W[i+8]*dw[i][1]+RSS_W[i+16]*dw[i][2]+RSS_W[i+24]*dw[i][3];
  cs%=79;if(cs>=8)cs++;if(cs>=72)cs++;const cl=Math.floor(cs/9),cr=cs%9;
  const t=new Array(46).fill(0);t[0]=1;t[1]=1;t[44]=1;t[45]=1;
  for(let i=0;i<8;i++){t[i+2]=dw[i][0];t[i+15]=dw[7-i][1];t[i+23]=dw[i][3];t[i+36]=dw[7-i][2];}
  for(let i=0;i<5;i++){t[i+10]=RSS_FINDER[i+5*cl];t[i+31]=RSS_FINDER[4-i+5*cr];}
  const bits=widthsToBits(t.join(''),false);return {bits,lp:0,rp:0,hr:[{s:'(01)'+v,a:0,b:bits.length}],minAspect:0.33};}

// ---- 2D helpers: Reed–Solomon over GF(2^m), generator roots α^1…α^n
function makeGF(prim,size){const exp=new Array(size*2),log=new Array(size);let x=1;for(let i=0;i<size-1;i++){exp[i]=x;log[x]=i;x<<=1;if(x>=size)x^=prim;}for(let i=size-1;i<size*2;i++)exp[i]=exp[i-(size-1)];
  const mul=(a,b)=>a&&b?exp[log[a]+log[b]]:0;return {exp,log,mul,size};}
const GFs={};const gf=(p,s)=>GFs[p]||(GFs[p]=makeGF(p,s));
function rsEncode(F,data,n){let g=[1];for(let i=1;i<=n;i++){const r=F.exp[i],ng=new Array(g.length+1).fill(0);for(let j=0;j<g.length;j++){ng[j]^=g[j];ng[j+1]^=F.mul(g[j],r);}g=ng;}
  const rem=new Array(n).fill(0);for(const d of data){const f=d^rem[0];rem.shift();rem.push(0);if(f)for(let j=0;j<n;j++)rem[j]^=F.mul(g[j+1],f);}return rem;}
const gridOf=(rows,cols)=>[...Array(rows)].map(()=>new Array(cols).fill(false));

// ---- Data Matrix ECC 200 (ASCII encodation, square or rectangular, optional GS1)
// [rows, cols, data codewords, ecc codewords, regions down, regions across, blocks]
const DM_SIZES=[[10,10,3,5,1,1,1],[12,12,5,7,1,1,1],[8,18,5,7,1,1,1],[14,14,8,10,1,1,1],[8,32,10,11,1,2,1],[16,16,12,12,1,1,1],[12,26,16,14,1,1,1],[18,18,18,14,1,1,1],
  [20,20,22,18,1,1,1],[12,36,22,18,1,2,1],[22,22,30,20,1,1,1],[16,36,32,24,1,2,1],[24,24,36,24,1,1,1],[26,26,44,28,1,1,1],[16,48,49,28,1,2,1],[32,32,62,36,2,2,1],[36,36,86,42,2,2,1],
  [40,40,114,48,2,2,1],[44,44,144,56,2,2,1],[48,48,174,68,2,2,1],[52,52,204,84,2,2,2],[64,64,280,112,4,4,2],[72,72,368,144,4,4,4],[80,80,456,192,4,4,4],[88,88,576,224,4,4,4],
  [96,96,696,272,4,4,4],[104,104,816,336,4,4,6],[120,120,1050,408,6,6,6],[132,132,1304,496,6,6,8],[144,144,1558,620,6,6,10]];
function dmPlacement(nrow,ncol){const a=new Array(nrow*ncol).fill(0);
  const mod=(r,c,ch,bit)=>{if(r<0){r+=nrow;c+=4-((nrow+4)%8);}if(c<0){c+=ncol;r+=4-((ncol+4)%8);}a[r*ncol+c]=ch*10+bit;};
  const utah=(r,c,ch)=>{mod(r-2,c-2,ch,1);mod(r-2,c-1,ch,2);mod(r-1,c-2,ch,3);mod(r-1,c-1,ch,4);mod(r-1,c,ch,5);mod(r,c-2,ch,6);mod(r,c-1,ch,7);mod(r,c,ch,8);};
  const c1=ch=>{mod(nrow-1,0,ch,1);mod(nrow-1,1,ch,2);mod(nrow-1,2,ch,3);mod(0,ncol-2,ch,4);mod(0,ncol-1,ch,5);mod(1,ncol-1,ch,6);mod(2,ncol-1,ch,7);mod(3,ncol-1,ch,8);};
  const c2=ch=>{mod(nrow-3,0,ch,1);mod(nrow-2,0,ch,2);mod(nrow-1,0,ch,3);mod(0,ncol-4,ch,4);mod(0,ncol-3,ch,5);mod(0,ncol-2,ch,6);mod(0,ncol-1,ch,7);mod(1,ncol-1,ch,8);};
  const c3=ch=>{mod(nrow-3,0,ch,1);mod(nrow-2,0,ch,2);mod(nrow-1,0,ch,3);mod(0,ncol-2,ch,4);mod(0,ncol-1,ch,5);mod(1,ncol-1,ch,6);mod(2,ncol-1,ch,7);mod(3,ncol-1,ch,8);};
  const c4=ch=>{mod(nrow-1,0,ch,1);mod(nrow-1,ncol-1,ch,2);mod(0,ncol-3,ch,3);mod(0,ncol-2,ch,4);mod(0,ncol-1,ch,5);mod(1,ncol-3,ch,6);mod(1,ncol-2,ch,7);mod(1,ncol-1,ch,8);};
  let ch=1,r=4,c=0;
  do{if(r===nrow&&c===0)c1(ch++);if(r===nrow-2&&c===0&&ncol%4)c2(ch++);if(r===nrow-2&&c===0&&ncol%8===4)c3(ch++);if(r===nrow+4&&c===2&&!(ncol%8))c4(ch++);
    do{if(r<nrow&&c>=0&&!a[r*ncol+c])utah(r,c,ch++);r-=2;c+=2;}while(r>=0&&c<ncol);r+=1;c+=3;
    do{if(r>=0&&c<ncol&&!a[r*ncol+c])utah(r,c,ch++);r+=2;c-=2;}while(r<nrow&&c>=0);r+=3;c+=1;}while(r<nrow||c<ncol);
  if(!a[nrow*ncol-1]){a[nrow*ncol-1]=1;a[nrow*ncol-ncol-2]=1;}return a;}
function encDataMatrix(v,shape,gs1){
  let src;if(gs1){const g=parseGS1(v);if(g.error)return g;src=g.s;}else{if(!v.length)return {error:'Enter a value to encode'};src=v;}
  const bytes=gs1?[...src].map(c=>c===FNC1?-1:c.charCodeAt(0)):[...new TextEncoder().encode(src)];const cw=gs1?[232]:/[^\x00-\x7f]/.test(src)?[241,27]:[];
  for(let i=0;i<bytes.length;i++){const b=bytes[i];
    if(b===-1){cw.push(232);continue;}
    if(b>=48&&b<=57&&i+1<bytes.length&&bytes[i+1]>=48&&bytes[i+1]<=57){cw.push(130+(b-48)*10+(bytes[i+1]-48));i++;continue;}
    if(b<128)cw.push(b+1);else{cw.push(235,b-127);}}
  const size=DM_SIZES.find(s=>s[2]>=cw.length&&(shape==='rect'?s[0]!==s[1]:shape==='square'?s[0]===s[1]:true));
  if(!size)return {error:'Too much data for a Data Matrix code'};
  const [rows,cols,nd,ne,rr,rc,blocks]=size;
  if(cw.length<nd){cw.push(129);while(cw.length<nd){let p=129+((149*(cw.length+1))%253)+1;if(p>254)p-=254;cw.push(p);}}
  const F=gf(0x12d,256),eb=ne/blocks,all=cw.slice();
  for(let b=0;b<blocks;b++){const d=[];for(let i=b;i<nd;i+=blocks)d.push(cw[i]);const e=rsEncode(F,d,eb),off=((b-nd)%blocks+blocks)%blocks;e.forEach((x,k)=>all[nd+k*blocks+off]=x);}
  const rh=rows/rr-2,rw=cols/rc-2,nrow=rh*rr,ncol=rw*rc,pl=dmPlacement(nrow,ncol),G=gridOf(rows,cols);
  for(let r=0;r<nrow;r++)for(let c=0;c<ncol;c++){const p=pl[r*ncol+c];const on=p===1||(p>=10&&((all[Math.floor(p/10)-1]>>(8-p%10))&1));
    const R=Math.floor(r/rh)*(rh+2)+1+r%rh,C=Math.floor(c/rw)*(rw+2)+1+c%rw;G[R][C]=!!on;}
  for(let br=0;br<rr;br++)for(let bc=0;bc<rc;bc++){const y0=br*(rh+2),x0=bc*(rw+2);
    for(let x=0;x<rw+2;x++){G[y0+rh+1][x0+x]=true;G[y0][x0+x]=x%2===0;}
    for(let y=0;y<rh+2;y++){G[y0+y][x0]=true;G[y0+y][x0+rw+1]=y%2===1||y===rh+1;}}
  return {grid:G,rows,cols,info:`${rows} × ${cols} modules`};}

// ---- PDF417 (byte and numeric compaction). Codeword patterns from ISO/IEC 15438, as tabulated in ZXing (MIT).
const P417='d5c0eaf0f57cd4e0ea78f53ea8c0d470a8605040a8305020adc0d6f0eb7cace0d678eb3e58c0ac7058605dc0aef0d77c5ce0ae78d73e5c70ae3c5ef0af7c5e78af3e5f7cf5fad2e0e978f4bea4c0d270e93ca460d2384840a430d21c4820a4184810a6e0d378e9be4cc0a670d33c4c60a638d31e4c30a61c4ee0a778d3be4e70a73c4e38a71e4f78a7be4f3c4f1ea2c0d170e8bca260d138e89e4440a230d11c4420a2184410440846c0a370d1bc4660a338d19e4630a31c4618460c4770a3bc4738a39e471c47bca160d0b8e85e4240a130d09c4220a118d08e4210a10c4208a1064360a1b8d0de4330a19c4318a18e430c4306a1de438e4140a0b0d05c4120a098d04e4110a08c4108a086410441b04198418c40a0d02ea04ca0464082cae0e578f2be94c0ca70e53c9460ca38e51e28409430282096e0cb78e5be2cc09670cb3c2c6096382c302c182ee09778cbbe2e70973c2e382e1c2f7897be2f3c2fbedac0ed70f6bcda60ed38f69eb440da30ed1cb420da18ed0eb410da0c92c0c970e4bcb6c09260c938e49eb660db38ed9e6c4024209218c90e6c20b6186c1026c09370c9bc6ec026609338c99e6e60b738db9e6e3026186e18277093bc6f702738939e6f38b79e6f1c27bc6fbc279e6f9ed960ecb8f65eb240d930ec9cb220d918ec8eb210d90cb208b2049160c8b8e45eb3609130c89c66402220d99cc88e66202210910c6610b30c91062204236091b8c8de67602330919c6730b39c918e6718230c230623b891de67b8239c679c238e678e67deb140d8b0ec5cb120d898ec4eb110d88cb108d886b104b102214090b0c85c634021209098c84e6320b198d8ce6310210890866308b186630421b090dc63b0219890ce6398b1ce638c2186638663dc63ceb0a0d858ec2eb090d84cb088d846b084b08220a09058c82e61a02090904c6190b0cc9046618820846184208220d861d861cc61c6d82cd826b042902c204860c860c460c28ac0c570e2bc8a60c53814408a30c51c14208a181410140816c08b70c5bc16608b38c59e16308b1c1618160c17708bbc17388b9e171c17bc179ecd60e6b8f35e9a40cd30e69c9a20cd18e68e9a10cd0c9a08cd068960c4b8e25e9b608930c49c36401220cd9cc48e36209b18890c361012083608136089b8c4de37601330cdde37309b9c898e3718130c370c13b889de37b8139c379c138e13de37dedd40eeb0f75cdd20ee98f74edd10ee8cdd08ee86dd049940ccb0e65cbb409920eedce64ebb20dd98eecebb109908cc86bb08dd869902114088b0c45c334011208898c44e774033209998ccce7720bb98ddce88867710330899867708110211b088dc33b0119888ce77b0339899ce7798bbce1186338611dc33dc11ce77dc33cedca0ee58f72edc90ee4cdc88ee46dc84dc8298a0cc58e62eb9a09890ee6eb990dccccc46b9889884b9849882b98210a08858c42e31a01090884c73a0319098cc88467390b9cc1084738831841082318210d8886e31d810cc73d831cc10c673cc31c610ee73eedc50ee2cdc48ee26dc44dc429850cc2cb8d09848cc26b8c8dc66b8c49842b8c21050882c30d01048882671d030c8986671c8b8e6104271c430c271c230ec71ec71e6ee16dc22cc16982498221028306870e81022306285600a4085300a208518c28e0a10850c0a0885060b6085b8c2de0b30859c0b18858e0b0c0b060bb885de0b9c0b8e0bde8d40c6b0e35c8d20c6988d10c68c8d08c6868d04094084b0c25c1b400920c6dcc24e1b208d98c6ce1b10090884861b088d86090209b084dc1bb0099884ce1b988dce1b8c098609dc1bdc09ce1bcecea0e758f3aece90e74cce88e746ce84ce828ca0c6589da08c90c64c9d90ceccc6469d888c849d848c829d8208a0845819a00890c66e3ba019908ccc84463b909dcc08843b8819840882198208d8846e19d808cc3bd819cc08c63bcc19c608ee19ee3beeef50f7acef48f7a6ef44ef42ce50e72cded0ef6ce726dec8ef66dec4ce42dec28c50c62c9cd08c48c626bdd09cc8ce66bdc8dee68c42bdc49cc2bdc20850842c18d00848842639d018c88c667bd039c89ce608427bc8bde618c27bc4086c18ec086639ec18e67bec39e67be6ef28f796ef24ef22ce28e716de68ef36de64ce22de628c28c6169c688c24bce89c648c22bce49c62bce20828841618688c3638e81864082279e838e4186279e438e279e2187679f6ef12de34de329c34bc74bc721834387478f478f205400520829805100508050405b00598058c058605dc05ce86a08690c34c8688c3468684868204a082580da086d8824c0d9086cc0d8886c60d8404820d8204d8826e0dd886ee0dcc04c60dc604ee0deec750c748c744c74286508ed0c76cc3268ec8c7668ec486428ec204500cd0044882261dd00cc804441dc80cc404421dc40cc2046c0cec04661dec0ce61de6e7a8e7a4e7a2c728cf68e7b6cf64c722cf628628c3168e68c7369ee88e6486229ee48e629ee2042882160c6886361ce80c6404223de81ce40c623de41ce204360c761cf63df6f7d4f7d2e794efb4e792efb2c714cf34c712df74cf32df7286148e3486129e748e32bef4f560fab8ea40f530fa9cea20f518fa8eea10f50cea08f506ea04eb60f5b8faded640eb30f59cd620eb18f58ed610eb0cd608eb06d604d760ebb8f5deae40d730eb9cae20d718eb8eae10d70cae08d706ae04af60d7b8ebde5e40af30d79c5e20af18d78e5e10af0c5e08af065f60afb8d7de5f30af9c5f18af8e5f0c5fb8afde5f9c5f8ee940f4b0fa5ce920f498fa4ee910f48ce908f486e904e902d340e9b0f4dcd320e998f4ced310e98cd308e986d304d302a740d3b0e9dca720d398e9cea710d38ca708d386a704a7024f40a7b0d3dc4f20a798d3ce4f10a78c4f08a7864f044fb0a7dc4f98a7ce4f8c4f864fdc4fcee8a0f458fa2ee890f44ce888f446e884e882d1a0e8d8f46ed190e8ccd188e8c6d184d182a3a0d1d8e8eea390d1cca388d1c6a384a38247a0a3d8d1ee4790a3cc4788a3c64784478247d8a3ee47cc47c647eee850f42ce848f426e844e842d0d0e86cd0c8e866d0c4d0c2a1d0d0eca1c8d0e6a1c4a1c243d0a1ec43c8a1e643c443c243ec43e6e828f416e824e822d068e836d064d062a0e8d076a0e4a0e241e8a0f641e441e2e814e812d034d032a074a072e540f2b0f95ce520f298f94ee510f28ce508f286e504e502cb40e5b0f2dccb20e598f2cecb10e58ccb08e586cb04cb029740cbb0e5dc9720cb98e5ce9710cb8c9708cb86970497022f4097b0cbdc2f209798cbce2f10978c2f0897862f042fb097dc2f9897ce2f8c2f862fdc2fcef6a0fb586bf0f690fb4c69f8f688fb4668fcf684f682e4a0f258f92eeda0e490fb6eed90f6ccf246ed88e484ed84e482ed82c9a0e4d8f26edba0c990e4ccdb90edcce4c6db88c984db84c982db8293a0c9d8e4eeb7a09390c9ccb790dbccc9c6b7889384b7849382b78227a093d8c9ee6fa0279093cc6f90b7cc93c66f8827846f84278227d893ee6fd827cc6fcc27c66fc627eef650fb2c65f8f648fb2664fcf644647ef642e450f22cecd0e448f226ecc8f666ecc4e442ecc2c8d0e46cd9d0c8c8e466d9c8ece6d9c4c8c2d9c291d0c8ecb3d091c8c8e6b3c8d9e6b3c491c2b3c223d091ec67d023c891e667c8b3e667c423c267c223ec67ec23e667e6f628fb1662fcf624627ef622e428f216ec68f636ec64e422ec62c868e436d8e8c864d8e4c862d8e290e8c876b1e8d8f6b1e490e2b1e221e890f663e821e463e421e263e221f663f6f614617ef612e414ec34e412ec32c834d874c832d8729074b0f49072b0f220f461f420f261f2f60ae40aec1ac81ad83a903ab07ae2a0f158f8aee290f14ce288f146e284e282c5a0e2d8f16ec590e2ccc588e2c6c584c5828ba0c5d8e2ee8b90c5cc8b88c5c68b848b8217a08bd8c5ee17908bcc17888bc61784178217d88bee17cc17c617eef350f9ac35f8f348f9a634fcf344347ef342e250f12ce6d0e248f126e6c8f366e6c4e242e6c2c4d0e26ccdd0c4c8e266cdc8e6e6cdc4c4c2cdc289d0c4ec9bd089c8c4e69bc8cde69bc489c29bc213d089ec37d013c889e637c89be637c413c237c213ec37ec13e637e6fba875f0bafcfba474f8ba7efba2747c743ef328f99632fcf768fbb676fc327ef764f322767ef762e228f116e668e224eee8f776e222eee4e662eee2c468e236cce8c464dde8cce4c462dde4cce2dde288e8c47699e888e4bbe899e488e2bbe499e2bbe211e888f633e811e477e833e411e277e433e277e211f633f6fb9472f8b97efb92727c723ef314317ef734f312737ef732e214e634e212ee74e632ee72c434cc74c432dcf4cc72dcf2887498f48872b9f498f2b9f210f431f410f273f431f273f2fb8a717c713ef30af71ae20ae61aee3ac41acc3adc7a883a987ab8fa107a30fa71fa70bee150f0ace148f0a6e144e142c2d0e16cc2c8e166c2c4c2c285d0c2ec85c8c2e685c485c20bd085ec0bc885e60bc40bc20bec0be6f1a8f8d61afcf1a41a7ef1a2e128f096e368e124e364e122e362c268e136c6e8c264c6e4c262c6e284e8c2768de884e48de484e28de209e884f61be809e41be409e21be209f61bf6f9d43af89d7ef9d23a7c3a3ef194197ef3b4f1923b7ef3b2e114e334e112e774e332e772c234c674c232cef4c672cef284748cf484729df48cf29df208f419f408f23bf419f23bf27af0bd7c7a78bd3e7a3c7a1ef9ca397cfbda7b7c393e7b3ef18af39af7bae10ae31ae73aef7ac21ac63ace7adefa843a8c7a9cfabdfa087a18fa39fa7978bcbe793c791e38be79be78bc789e785ee0a8e0a4e0a2c168e0b6c164c16282e8c17682e482e205e882f605e405e205f6f0d40d7ef0d2e094e1b4e092e1b2c134c374c132c372827486f4827286f204f40df404f20df2f8ea1d7c1d3ef0caf1dae08ae19ae3bac11ac33ac77a823a867a8efa047a0cfa1dfa3d789ebe3d3c3d1e1cbe3dbe7d70bebc7d38be9e7d1c7d0e3cbc7dbc3c9e7d9e7cb8be5e7c9c7c8e3c5e7cde7c5c7c4e7c2ec0b4c0b28174817202f402f2e0dac09ac1ba813a837a027a06fa0ebe1ebc1e9e3eb89f5e3e9c3e8e1e5e3ede7eb0bf5c7e98bf4e7e8c7e863e5c7edc3e4e7ece7e58bf2e7e4c7e463e2e7e6e7e2c7e260f5e1f5c1f4e3f589fae3f4c3f461f2e3f6e3f2c3f26abe0d5f853c0a9f0d4fc51e0a8f8d47e50f0a87c5078fad05be0adf8fac859f0acfcfac458f8ac7efac2587cf5d0faec5df8f5c8fae65cfcf5c45c7ef5c2ebd0f5ecebc8f5e6ebc4ebc2d7d0ebecd7c8ebe6d7c4d7c2afd0d7ecafc8d7e6afc44bc0a5f0d2fc49e0a4f8d27e48f0a47c4878a43e483cfa684df0a6fcfa644cf8a67efa624c7c4c3ef4e8fa764efcf4e44e7ef4e2e9e8f4f6e9e4e9e2d3e8e9f6d3e4d3e2a7e8d3f6a7e4a7e245e0a2f8d17e44f0a27c4478a23e443c441efa3446f8a37efa32467c463ef474477ef472e8f4e8f2d1f4d1f2a3f4a3f242f0a17c4278a13e423c421efa1a437c433ef43ae87ad0fa4178a0be413c411e41be40bc409e2bc095f0cafc29e094f8ca7e28f0947c2878943e283cf9682df096fcf9642cf8967ef9622c7c2c3ef2e8f9762efcf2e42e7ef2e2e5e8f2f6e5e4e5e2cbe8e5f6cbe4cbe297e8cbf697e497e2b5e0daf8ed7e69c0b4f0da7c68e0b478da3e6870b43c6838b41e681c25e092f8c97e6de024f0927c6cf0b67c923e6c78243c6c3c241e6c1ef93426f8937efb74f9326ef8267cfb726e7c263e6e3ef274277ef6f4f2726f7ef6f2e4f4edf4e4f2edf2c9f4dbf4c9f2dbf293f493f265c0b2f0d97c64e0b278d93e6470b23c6438b21e641c640e22f0917c66f02278913e6678b33e663c221e661ef91a237cfb3a677c233e673ef23af67ae47aecfac8fad9fa91fa62e0b178d8be6270b13c6238b11e621c620e217890be6378213c633c211e631e21be63be6170b0bc6138b09e611c610e20bc61bc209e619e60b8b05e609c608e205e60de605c604e15e08af8c57e14f08a7c14788a3e143c141ef8b416f88b7ef8b2167c163ef174177ef172e2f4e2f2c5f4c5f28bf48bf235c09af0cd7c34e09a78cd3e34709a3c34389a1e341c340e12f0897c36f01278893e36789b3e363c121e361ef89a137cf9ba377c133e373ef13af37ae27ae6fac4facdfa89fabae0dd78eebe74c0ba70dd3c7460ba38dd1e7430ba1c7418ba0e740c32e09978ccbe76e03270993c7670bb3c991e7638321c761c320e760e117888be3378113c7778333c111e773c331e771e11be33be77be72c0b970dcbc7260b938dc9e7230b91c7218b90e720c7206317098bc73703138989e7338b99e731c310e730e10bc31bc109e73bc319e739e7160b8b8dc5e7130b89c7118b88e710c710630b8985e71b8309c719c308e718e105e30de71de70b0b85c7098b84e708c7086305c70dc304e70ce7058b82e704c7046302e706e702c70260af0857c0a78853e0a3c0a1e0b7c0b3ef0bae17ac2fa85fa1ae08d78c6be1a708d3c1a388d1e1a1c1a0e097884be1b78093c1b3c091e1b1e09be1bbe3ac09d70cebc3a609d38ce9e3a309d1c3a189d0e3a0c3a0619708cbc3b7019388c9e3b38191c3b1c190e3b0e08bc19bc089e3bbc199e3b9ebd60deb8ef5e7a40bd30de9c7a20bd18de8e7a10bd0c7a08bd067a0439609cb8ce5e7b6039309c9c7b30bd9c9c8e7b18390c7b0c39067b0618b88c5e39b8189c7bb8399c188e7b9c398e7b8e085e18de39de7bde7940bcb0de5c7920bc98de4e7910bc8c7908bc867904790238b09c5c79b038989c4e7998bcce798c38867986185c38dc184e79dc38ce79ce78a0bc58de2e7890bc4c7888bc467884788238589c2e78d8384c78cc384678c6182e386e78ee7850bc2c7848bc2678447842382c786c382678667828bc167824782238167836057882be053c051e05be0d7086bc0d38869e0d1c0d0e04bc0dbc049e0d9e1d608eb8c75e1d308e9c1d188e8e1d0c1d060cb8865e1db80c9c1d9c0c8e1d8e045e0cde1dde3d409eb0cf5c3d209e98cf4e3d109e8c3d089e863d043d021cb08e5c3db01c988e4e3d989ece3d8c1c863d860c5c1cdc0c4e3ddc1cce3dcebea0df58efaebe90df4cbe88df46be84be823ca09e58cf2e7da03c909e4c7d90becc9e467d883c847d843c827d821c588e2e3cd81c4c7dd83ccc1c467dcc3cc67dc60c2e1c6e3cee7deebe50df2cbe48df26be44be423c509e2c7cd03c489e267cc8be667cc43c427cc21c2c3c6c1c267cec3c667ce6be28df16be24be223c289e167c683c247c643c227c621c163c367c76be14be123c147c343c127c3202bc029e06b8835e069c068e025e06de0eb0875c0e98874e0e8c0e86065c0edc064e0ece1ea08f58c7ae1e908f4c1e888f461e841e820e58872e1ed88f6e1ecc0e461ec6062e0e6e1eee9f50cfac9f48cfa69f449f421e508f2c3ed09f6c8f263ec81e443ec41e423ec20e2c1e6c0e263eec1e663ee6dfa8efd6dfa4dfa29f28cf96bf689f24bf649f22bf621e288f163e681e247ee83e641e227ee43e627ee20e161e363e767ef6df94df929f14bf349f12bf321e143e341e127e743e327e72df8a9f0abf1a1e0a3e1a7e3a035c034e075883ae074c0746032e076e0f5087ac0f4887a60f440f42072c0f6c07260f668fa8c7d68fa48fa20f2887961f688fb61f640f221f6207160f361f76cfd4cfd28f949fb48f929fb20f141f340f123f741f323f72cfca8f8a9f9a0f0a1f1a3f3a03ac03a607a883d607a407a2039607b687d487d207940fb407920fb2c7ea';
const p417=(cl,cw)=>parseInt(P417.substr((cl*929+cw)*4,4),16)+65536;
function p417Data(bytes){const out=[];const isDigit=b=>b>=48&&b<=57;
  if(bytes.length>=13&&bytes.every(isDigit)){out.push(902);const s=String.fromCharCode(...bytes);for(let i=0;i<s.length;i+=44){let n=BigInt('1'+s.slice(i,i+44));const g=[];while(n>0n){g.unshift(Number(n%900n));n/=900n;}out.push(...g);}return out;}
  out.push(bytes.length%6===0?924:901);let i=0;
  for(;i+6<=bytes.length;i+=6){let n=0n;for(let k=0;k<6;k++)n=n*256n+BigInt(bytes[i+k]);const g=[];for(let k=0;k<5;k++){g.unshift(Number(n%900n));n/=900n;}out.push(...g);}
  for(;i<bytes.length;i++)out.push(bytes[i]);return out;}
function encPDF417(v,ecl,aspect){
  if(!v.length)return {error:'Enter a value to encode'};
  const data=p417Data([...new TextEncoder().encode(v)]);if(/[^\x00-\x7f]/.test(v))data.unshift(927,26);
  let lvl=ecl==='auto'||ecl==null||isNaN(+ecl)?(data.length<=40?2:data.length<=160?3:data.length<=320?4:data.length<=863?5:6):+ecl;
  const nEcc=1<<(lvl+1),n=data.length+1;if(n+nEcc>928)return {error:'Too much data for a PDF417 code'};
  // choose columns so the symbol's shape is close to the box (rows are 3 modules tall)
  let best=null;for(let cols=1;cols<=30;cols++){const rows=Math.max(3,Math.ceil((n+nEcc)/cols));if(rows>90)continue;
    const w=17*cols+69,h=rows*3,score=Math.abs(Math.log((w/h)/(aspect||3)));if(!best||score<best.score)best={cols,rows,score};}
  if(!best)return {error:'Too much data for a PDF417 code'};
  const {cols,rows}=best,cw=[rows*cols-nEcc,...data];while(cw.length<rows*cols-nEcc)cw.push(900);
  // error correction over GF(929)
  let g=[1];for(let i=1;i<=nEcc;i++){let r=1;for(let k=0;k<i;k++)r=r*3%929;const ng=new Array(g.length+1).fill(0);for(let j=0;j<g.length;j++){ng[j]=(ng[j]+g[j])%929;ng[j+1]=(ng[j+1]+929-(g[j]*r)%929)%929;}g=ng;}
  const coef=g.slice(1).reverse(),e=new Array(nEcc).fill(0);
  for(const d of cw){const t1=(d+e[nEcc-1])%929;for(let j=nEcc-1;j>=1;j--)e[j]=(e[j-1]+929-(t1*coef[j])%929)%929;e[0]=(929-(t1*coef[0])%929)%929;}
  for(let j=nEcc-1;j>=0;j--)cw.push(e[j]?929-e[j]:0);
  const W=17*cols+69,G=[];const put=(row,pat,len)=>{for(let k=len-1;k>=0;k--)row.push(((pat>>k)&1)===1);};
  for(let r=0;r<rows;r++){const cl=r%3,base=30*Math.floor(r/3);
    const li=cl===0?base+Math.floor((rows-1)/3):cl===1?base+lvl*3+(rows-1)%3:base+cols-1,ri=cl===0?base+cols-1:cl===1?base+Math.floor((rows-1)/3):base+lvl*3+(rows-1)%3;
    const row=[];put(row,0x1fea8,17);put(row,p417(cl,li),17);for(let c=0;c<cols;c++)put(row,p417(cl,cw[r*cols+c]),17);put(row,p417(cl,ri),17);put(row,0x3fa29,18);
    for(let k=0;k<3;k++)G.push(row.slice());}
  return {grid:G,rows:G.length,cols:W,info:`${cols} columns × ${rows} rows · security level ${lvl}`,lin:true};}

// ---- Aztec (digit or binary encodation, compact and full-range, 23% + 3 words error correction)
function encAztec(v,eccPct){
  if(!v.length)return {error:'Enter a value to encode'};
  const bits=[];const ap=(val,n)=>{for(let i=n-1;i>=0;i--)bits.push((val>>i)&1);};
  if(/^[0-9 ,.]+$/.test(v)){ap(30,5);for(const ch of v)ap(ch===' '?1:ch===','?12:ch==='.'?13:+ch+2,4);}
  else{if(/[^\x00-\x7f]/.test(v)){ap(0,5);ap(0,5);ap(2,3);ap(4,4);ap(8,4);}const b=[...new TextEncoder().encode(v)];for(let i=0;i<b.length;i+=2078){const chunk=b.slice(i,i+2078);ap(31,5);if(chunk.length<=31)ap(chunk.length,5);else ap(chunk.length-31,16);chunk.forEach(x=>ap(x,8));}}
  const eccBits=Math.floor(bits.length*(eccPct||23)/100)+11;
  const stuff=(ws)=>{const out=[],n=bits.length,mask=(1<<ws)-2;for(let i=0;i<n;i+=ws){let w=0;for(let j=0;j<ws;j++)if(i+j>=n||bits[i+j])w|=1<<(ws-1-j);
      if((w&mask)===mask){out.push(w&mask);i--;}else if((w&mask)===0){out.push(w|1);i--;}else out.push(w);}return out;};
  let pick=null;
  for(let i=0;i<=36;i++){const compact=i<=3,layers=compact?i+1:i;if(!compact&&layers<4)continue;if(layers>32)break;
    const ws=layers<=2?6:layers<=8?8:layers<=22?10:12,total=((compact?88:112)+16*layers)*layers,usable=total-total%ws,words=stuff(ws);
    if(compact&&words.length>64)continue;if(words.length*ws+eccBits<=usable){pick={compact,layers,ws,total,words};break;}}
  if(!pick)return {error:'Too much data for an Aztec code'};
  const {compact,layers,ws,total,words}=pick,F={6:gf(0x43,64),8:gf(0x12d,256),10:gf(0x409,1024),12:gf(0x1069,4096)}[ws],totalWords=Math.floor(total/ws);
  const msg=[...words,...rsEncode(F,words,totalWords-words.length)],mb=new Array(total%ws).fill(0);msg.forEach(w=>{for(let k=ws-1;k>=0;k--)mb.push((w>>k)&1);});
  const mmWords=compact?[((layers-1)<<2)|((words.length-1)>>4),(words.length-1)&15]:[((layers-1)<<1)|((words.length-1)>>10),((words.length-1)>>6)&15,((words.length-1)>>2)&15,(words.length-1)&3];
  if(!compact){const m=((layers-1)<<11)|(words.length-1);mmWords.splice(0,4,(m>>12)&15,(m>>8)&15,(m>>4)&15,m&15);}
  const mm=[...mmWords,...rsEncode(gf(0x13,16),mmWords,(compact?7:10)-mmWords.length)],mmb=[];mm.forEach(w=>{for(let k=3;k>=0;k--)mmb.push((w>>k)&1);});
  const base=(compact?11:14)+layers*4,map=[];let size=base;
  if(compact){for(let i=0;i<base;i++)map[i]=i;}else{size=base+1+2*Math.floor((Math.floor(base/2)-1)/15);const oc=Math.floor(base/2),c=Math.floor(size/2);for(let i=0;i<oc;i++){const no=i+Math.floor(i/15);map[oc-i-1]=c-no-1;map[oc+i]=c+no+1;}}
  const G=gridOf(size,size),set=(x,y)=>{G[y][x]=true;};
  for(let i=0,ro=0;i<layers;i++){const rs=(layers-i)*4+(compact?9:12);
    for(let j=0;j<rs;j++){const co=j*2;for(let k=0;k<2;k++){
      if(mb[ro+co+k])set(map[i*2+k],map[i*2+j]);
      if(mb[ro+rs*2+co+k])set(map[i*2+j],map[base-1-i*2-k]);
      if(mb[ro+rs*4+co+k])set(map[base-1-i*2-k],map[base-1-i*2-j]);
      if(mb[ro+rs*6+co+k])set(map[base-1-i*2-j],map[i*2+k]);}}
    ro+=rs*8;}
  const c=Math.floor(size/2);
  if(compact){for(let i=0;i<7;i++){const o=c-3+i;if(mmb[i])set(o,c-5);if(mmb[i+7])set(c+5,o);if(mmb[20-i])set(o,c+5);if(mmb[27-i])set(c-5,o);}}
  else{for(let i=0;i<10;i++){const o=c-5+i+Math.floor(i/5);if(mmb[i])set(o,c-7);if(mmb[i+10])set(c+7,o);if(mmb[29-i])set(o,c+7);if(mmb[39-i])set(c-7,o);}}
  const be=compact?5:7;
  for(let i=0;i<be;i+=2)for(let j=c-i;j<=c+i;j++){set(j,c-i);set(j,c+i);set(c-i,j);set(c+i,j);}
  set(c-be,c-be);set(c-be+1,c-be);set(c-be,c-be+1);set(c+be,c-be);set(c+be,c-be+1);set(c+be,c+be-1);
  if(!compact)for(let i=0,j=0;i<Math.floor(base/2)-1;i+=15,j+=16)for(let k=c&1;k<size;k+=2){set(c-j,k);set(c+j,k);set(k,c-j);set(k,c+j);}
  return {grid:G,rows:size,cols:size,info:`${compact?'Compact':'Full-range'} · ${layers} layer${layers>1?'s':''} · ${size} × ${size} modules`};}

// ---- catalogue and entry point
const SYMBOLOGIES=[
  ['code128','Code 128','1D','Letters, digits and symbols — the general-purpose choice'],
  ['gs1-128','GS1-128','1D','Shipping and supply chain: (01) GTIN, (17) expiry, (10) batch… in brackets'],
  ['code39','Code 39','1D','Upper-case letters, digits and - . $ / + % space'],
  ['ean13','EAN-13','1D','Retail products (12 digits + check digit)'],
  ['upca','UPC-A','1D','North American retail (11 digits + check digit)'],
  ['upce','UPC-E','1D','Small retail packs (6 digits; number system and check digit added)'],
  ['ean8','EAN-8','1D','Small retail packs (7 digits + check digit)'],
  ['itf14','ITF-14','1D','Shipping cartons (13 digits + check digit)'],
  ['i25','Interleaved 2 of 5','1D','Digits only, compact; warehouse and logistics'],
  ['codabar','Codabar','1D','Digits and - $ : / . + — libraries, blood banks, couriers'],
  ['databar','GS1 DataBar','1D','Omnidirectional — a GTIN in a short barcode (fresh food, coupons)'],
  ['qr','QR code','2D','Text, links, contact details — scanned by phones'],
  ['gs1qr','GS1 QR code','2D','GS1 data such as (01)…(21)… in a QR code'],
  ['datamatrix','Data Matrix','2D','Small square code for parts, electronics and healthcare'],
  ['gs1dm','GS1 Data Matrix','2D','GS1 data in Data Matrix — pharma and medical devices (UDI)'],
  ['pdf417','PDF417','2D','Stacked code that holds a lot of data — IDs, shipping documents'],
  ['aztec','Aztec','2D','Compact 2D code used on tickets and boarding passes']];
const is2D=sym=>(SYMBOLOGIES.find(s=>s[0]===sym)||[])[2]==='2D';
const encCache=new Map();
function encode(sym,value,opt){opt=opt||{};value=String(value??'');const k=[sym,opt.ecc,opt.shape,opt.aspect&&opt.aspect.toFixed(1),value].join('\u0000');if(encCache.has(k))return encCache.get(k);
  let r;try{switch(sym){
    case 'code128':r=enc128(value.replace(/\u00f1/g,''));break;case 'gs1-128':r=encGS1_128(value);break;case 'code39':r=enc39(value);break;
    case 'ean13':r=encEAN13(value);break;case 'upca':r=encEAN13(value,true);break;case 'upce':r=encUPCE(value);break;case 'ean8':r=encEAN8(value);break;
    case 'itf14':r=encITF14(value);break;case 'i25':r=encI25(value);break;case 'codabar':r=encCodabar(value);break;case 'databar':r=encDataBar(value);break;
    case 'qr':r=encQR(value,opt.ecc||'M');break;case 'gs1qr':r=encQR(value,opt.ecc||'M',true);break;
    case 'datamatrix':r=encDataMatrix(value,opt.shape||'square');break;case 'gs1dm':r=encDataMatrix(value,opt.shape||'square',true);break;
    case 'pdf417':r=encPDF417(value,opt.ecc,opt.aspect);break;case 'aztec':r=encAztec(value,+opt.ecc||23);break;
    default:r={error:'Unknown barcode type'};}}
  catch(e){console.error(e);r={error:'Could not encode this value'};}
  if(encCache.size>800)encCache.clear();encCache.set(k,r);return r;}
window.MosaicBarcodes={encode,SYMBOLOGIES,is2D,parseGS1,eanCheck};
})();
