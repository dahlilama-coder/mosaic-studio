// Mosaic Label: reads BarTender .btw label files (BarTender 2016 format, and others that share it).
// No BarTender code or documentation is used: the layout below was worked out from sample files.
//
// A .btw file is a short text header, then the BarTender preview picture (PNG), a mask picture (PNG)
// and a zlib stream holding the document. In the document, text is stored as FF FE FF <length> + UTF-16LE
// (length FF means a 16-bit length follows). Objects are named "Text 3", "Picture 1", "Barcode 1" ...
// Each object ends with a "Box Options" record (its border), which is the anchor for the fields below:
// positions and sizes are in thousandths of an inch, font sizes in twentieths of a point.
(function(root){
'use strict';
const MARK=[0xff,0xfe,0xff];
const OBJ_RE=/^(Text|Picture|Barcode|Word Processor Text|Line|Box|Ellipse|Rectangle|Circle) \d+$/;
const MASK='(???) ???-????'; // precedes the value of text and barcode objects
// The text block of a single-line or paragraph text object, counted back from its "Box Options" record.
const T={value:328,fixed:307,align:303,width:295,height:177,weight:161,italic:157,underline:156,strike:155,face:149,scale:76,x:20,y:16};
// BarTender draws objects this far (in inches) from where they are stored: the preview it saves agrees.
const ORIGIN=0.133;

const i32=(d,i)=>d[i]|d[i+1]<<8|d[i+2]<<16|d[i+3]<<24;
const u32=(d,i)=>i32(d,i)>>>0;
const isMark=(d,i)=>d[i]===0xff&&d[i+1]===0xfe&&d[i+2]===0xff;
function utf16(d,a,n){let s='';for(let i=0;i<n;i++){const c=d[a+2*i]|d[a+2*i+1]<<8;s+=String.fromCharCode(c);}return s;}
// A string at i, or null when the bytes there aren't one.
function strAt(d,i){if(!isMark(d,i))return null;let n=d[i+3],p=i+4;if(n===0xff){n=d[p]|d[p+1]<<8;p+=2;}
  if(p+2*n>d.length)return null;const s=utf16(d,p,n);if(/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s))return null;return {s,off:i,end:p+2*n};}
const ascii=s=>new TextEncoder().encode(s);
function indexOf(d,pat,from=0,to=d.length){const n=pat.length,f=pat[0];
  for(let i=from;i<=to-n;i++){if(d[i]!==f)continue;let k=1;while(k<n&&d[i+k]===pat[k])k++;if(k===n)return i;}return -1;}

// ------------------------------------------------------------------ outer file
// Returns {header, meta, preview (PNG bytes), body (zlib bytes)}. With head=true, only the header and preview
// (the start of the file is enough), for listing many files quickly.
function splitFile(bytes,headOnly=false){
  const d=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
  const head=new TextDecoder('latin1').decode(d.subarray(0,Math.min(d.length,4096)));
  if(!/Bar ?Tender Format File/i.test(head))throw new Error('This isn’t a BarTender label file (.btw).');
  const sub=d.indexOf(0x1a);if(sub<0)throw new Error('This BarTender file looks damaged: its header doesn’t end.');
  const header=new TextDecoder('latin1').decode(d.subarray(0,sub));
  const tag=t=>{const m=header.match(new RegExp(`<${t}>([^<]*)</${t}>`));return m?m[1]:'';};
  const line=k=>{const m=header.match(new RegExp(`^${k}:(.*)$`,'m'));return m?m[1].trim():'';};
  const meta={title:tag('Title'),size:tag('TemplateSize'),printer:tag('Printer'),templates:+tag('Templates')||1,
    forms:+tag('DataEntryForms')||0,application:tag('Application')||line('Application'),document:line('Document')};
  // PNG pictures follow, each after its 32-bit length; then the document as one zlib stream.
  const PNG=[0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a];let p=sub+1;const pngs=[];
  while(pngs.length<4){const i=indexOf(d,PNG,p,Math.min(d.length,p+256));if(i<0)break;const n=u32(d,i-4);if(n<8||i+n>d.length)break;pngs.push(d.subarray(i,i+n));p=i+n;}
  if(headOnly)return {header,meta,preview:pngs[0]||null,body:null};
  let z=-1;for(let i=p;i<Math.min(d.length-1,p+64);i++)if(d[i]===0x78&&[0x01,0x5e,0x9c,0xda].includes(d[i+1])&&((d[i]<<8|d[i+1])%31===0)){z=i;break;}
  if(z<0){if(/Version=(10|9|8|7)\./.test(header)||/ArchiveVersion=\d{1,4};/.test(header))throw new Error('This BarTender file is from an older version that isn’t supported yet. Open it in BarTender 2016 or newer, save it, and try again.');
    throw new Error('This BarTender file’s label design couldn’t be found. It may be from a BarTender version that isn’t supported yet.');}
  return {header,meta,preview:pngs[0]||null,body:d.subarray(z)};
}

async function inflate(z){
  if(typeof DecompressionStream!=='undefined'){
    const ds=new DecompressionStream('deflate');const w=ds.writable.getWriter();
    // BarTender's stream can carry bytes after its end; ignore that error once the data is out.
    w.write(z).catch(()=>{});w.close().catch(()=>{});
    const r=ds.readable.getReader(),parts=[];let n=0;
    try{for(;;){const {done,value}=await r.read();if(done)break;parts.push(value);n+=value.length;}}catch(e){if(!n)throw e;}
    const out=new Uint8Array(n);let o=0;for(const p of parts){out.set(p,o);o+=p.length;}return out;}
  if(typeof require==='function'){const zlib=require('zlib');return new Uint8Array(zlib.inflateSync(Buffer.from(z),{finishFlush:zlib.constants.Z_SYNC_FLUSH}));}
  throw new Error('This browser can’t unpack BarTender files. Use a current Chrome or Edge, or the Mosaic Label app.');
}

// ------------------------------------------------------------------ document strings
// Every string in the document, in order, skipping over embedded pictures.
function scanStrings(d){const list=[];let i=0;const n=d.length;
  while(i<n-3){
    if(d[i]!==0xff||d[i+1]!==0xfe||d[i+2]!==0xff){i++;continue;}
    const s=strAt(d,i);if(!s){i+=3;continue;}
    list.push(s);i=s.end;
    // A picture: its format name ("BMP", "PNG", "JPG" ...), then the file's length and bytes.
    if(/^(BMP|PNG|JPG|JPEG|GIF|TIF|TIFF|ICO|EMF|WMF|PCX)$/i.test(s.s)&&i+4<=n){const len=u32(d,i),b=i+4;
      if(len>8&&b+len<=n&&blobKind(d,b)){s.blob={off:b,len,kind:blobKind(d,b)};i=b+len;}}}
  return list;}
function blobKind(d,b){if(d[b]===0x42&&d[b+1]===0x4d)return 'bmp';if(d[b]===0x89&&d[b+1]===0x50&&d[b+2]===0x4e)return 'png';
  if(d[b]===0xff&&d[b+1]===0xd8)return 'jpeg';if(d[b]===0x47&&d[b+1]===0x49&&d[b+2]===0x46)return 'gif';return null;}

// ------------------------------------------------------------------ pictures
// Windows bitmap -> {w,h,rgba}. Handles 1/4/8/16/24/32-bit, uncompressed or bitfields, and RLE8/RLE4.
function decodeBMP(d,b){
  const dataOff=u32(d,b+10),hs=u32(d,b+14);let w,h,bpp,comp=0,clr=0;
  if(hs===12){w=d[b+18]|d[b+19]<<8;h=d[b+20]|d[b+21]<<8;bpp=d[b+24]|d[b+25]<<8;}
  else{w=i32(d,b+18);h=i32(d,b+22);bpp=d[b+28]|d[b+29]<<8;comp=u32(d,b+30);clr=u32(d,b+46);}
  const top=h<0;h=Math.abs(h);if(!(w>0&&h>0&&w*h<=64e6))throw new Error('picture size not readable');
  const pal=[];if(bpp<=8){const n=clr||1<<bpp,ps=b+14+hs,es=hs===12?3:4;for(let k=0;k<n;k++)pal.push([d[ps+k*es+2],d[ps+k*es+1],d[ps+k*es]]);}
  let masks=null;if(comp===3||comp===6){const mo=hs>=52?b+54:b+14+hs;masks=[u32(d,mo),u32(d,mo+4),u32(d,mo+8),hs>=56?u32(d,mo+12):0];}
  const out=new Uint8ClampedArray(w*h*4),px=b+dataOff;
  const put=(x,y,r,g,bl,a)=>{const row=top?y:h-1-y,o=(row*w+x)*4;out[o]=r;out[o+1]=g;out[o+2]=bl;out[o+3]=a;};
  if(comp===1||comp===2){// RLE: rows bottom-up
    out.fill(255);let x=0,y=0,p=px;const set=(i)=>{if(x<w&&y<h){const c=pal[i]||[0,0,0];const o=((h-1-y)*w+x)*4;out[o]=c[0];out[o+1]=c[1];out[o+2]=c[2];out[o+3]=255;}x++;};
    while(p<d.length&&y<h){const a=d[p++],c=d[p++];
      if(a){for(let k=0;k<a;k++)set(comp===1?c:(k&1?c&15:c>>4));continue;}
      if(c===0){x=0;y++;}else if(c===1)break;else if(c===2){x+=d[p++];y+=d[p++];}
      else{for(let k=0;k<c;k++)set(comp===1?d[p+k]:(k&1?d[p+(k>>1)]&15:d[p+(k>>1)]>>4));p+=comp===1?(c+1&~1):((c+1>>1)+1&~1);}}
    return {w,h,rgba:out};}
  if(comp!==0&&comp!==3&&comp!==6)throw new Error('compressed bitmap pictures aren’t supported');
  const stride=(w*bpp+31>>5)<<2;
  const fromMask=(v,m)=>{if(!m)return 255;let s=0;while(!((m>>>s)&1))s++;const bits=(m>>>s).toString(2).length;return Math.round(((v&m)>>>s)*255/((1<<bits)-1));};
  let alphaSeen=false;
  for(let y=0;y<h;y++){const r=px+y*stride,row=top?y:h-1-y;
    for(let x=0;x<w;x++){let R,G,B,A=255;
      if(bpp===32){const o=r+x*4;if(masks){const v=u32(d,o);R=fromMask(v,masks[0]);G=fromMask(v,masks[1]);B=fromMask(v,masks[2]);A=masks[3]?fromMask(v,masks[3]):255;}else{B=d[o];G=d[o+1];R=d[o+2];A=d[o+3];if(A)alphaSeen=true;}}
      else if(bpp===24){const o=r+x*3;B=d[o];G=d[o+1];R=d[o+2];}
      else if(bpp===16){const v=d[r+x*2]|d[r+x*2+1]<<8;const m=masks||[0x7c00,0x3e0,0x1f,0];R=fromMask(v,m[0]);G=fromMask(v,m[1]);B=fromMask(v,m[2]);}
      else{const bit=x*bpp,byte=d[r+(bit>>3)],i=(byte>>(8-bpp-(bit&7)))&((1<<bpp)-1),c=pal[i]||[0,0,0];[R,G,B]=c;}
      const o=(row*w+x)*4;out[o]=R;out[o+1]=G;out[o+2]=B;out[o+3]=A;}}
  // 32-bit bitmaps without bitfields usually leave the 4th byte at 0: then every pixel is solid.
  if(bpp===32&&!masks){let all=true;if(alphaSeen){for(let o=3;o<out.length;o+=4)if(out[o]!==255&&out[o]!==0){all=false;break;}
      if(all){let zero=0;for(let o=3;o<out.length;o+=4)if(!out[o])zero++;all=zero===0||zero===out.length/4;}}
    if(!alphaSeen||all&&!hasAlphaShape(out))for(let o=3;o<out.length;o+=4)out[o]=255;}
  return {w,h,rgba:out};}
// 0/255 alpha that only ever marks white pixels as see-through is a real cut-out; keep it.
function hasAlphaShape(out){for(let o=0;o<out.length;o+=4)if(out[o+3]===0&&(out[o]|out[o+1]|out[o+2]))return false;return true;}

// ------------------------------------------------------------------ rich text
function rtfToText(rtf){let out='',depth=0,skip=[],i=0;let bold=false,size=0;const n=rtf.length;
  const skipDest=/^(fonttbl|colortbl|stylesheet|info|pict|object|header|footer|\*)$/;
  while(i<n){const c=rtf[i];
    if(c==='{'){skip.push(skip.length?skip[skip.length-1]:false);i++;continue;}
    if(c==='}'){skip.pop();i++;continue;}
    if(c==='\\'){const m=/^\\([a-z]+)(-?\d+)? ?|^\\(['\\{}*~_-])([0-9a-f]{2})?/i.exec(rtf.slice(i,i+40));
      if(!m){i++;continue;}i+=m[0].length;const w=m[1];
      if(w){if(skipDest.test(w))skip[skip.length-1]=true;if(skip[skip.length-1])continue;
        if(w==='par'||w==='line')out+='\n';else if(w==='tab')out+='\t';else if(w==='b')bold=m[2]!=='0';else if(w==='fs'&&!size)size=+m[2]/2;else if(w==='u'){out+=String.fromCharCode((+m[2]+65536)%65536);}}
      else{if(skip[skip.length-1])continue;if(m[3]==='*'){skip[skip.length-1]=true;continue;}
        if(m[3]==="'"&&m[4])out+=String.fromCharCode(parseInt(m[4],16));else if('\\{}'.includes(m[3]))out+=m[3];else if(m[3]==='~')out+='\u00a0';}
      continue;}
    if(c==='\r'||c==='\n'){i++;continue;}
    if(!skip[skip.length-1])out+=c;i++;}
  return {text:out.replace(/\n+$/,''),bold,size};}

// ------------------------------------------------------------------ objects
function parseDoc(d){
  const S=scanStrings(d);
  const next=(k,pred,limit=Infinity)=>{for(let j=k+1;j<S.length&&S[j].off<limit;j++)if(pred(S[j]))return j;return -1;};
  const prevNonEmpty=k=>{for(let j=k-1;j>=0;j--)if(S[j].s)return S[j].s;return '';};
  const warnings=[];
  // Page size: right after the database setup, width and height in thousandths of an inch.
  let page=null;const db=S.findIndex(s=>s.s.startsWith('<?xml')&&s.s.includes('DatabaseSetup'));
  if(db>=0){const e=S[db].end;for(let o=e;o<e+24;o++){const w=i32(d,o),h=i32(d,o+4);if(w>=100&&w<=60000&&h>=100&&h<=60000&&i32(d,o+28)===w&&i32(d,o+32)===h){page={w,h};break;}}}
  // Corner radius of the label stock, when one is set.
  let radius=0;const us=S.findIndex(s=>s.s==='Use Printer Settings');
  if(us>=0){const ps=next(us,s=>s.s==='PredefinedStocksPage');const lim=ps>=0?S[ps].off:S[us].end+200;
    for(let o=S[us].end;o<lim-8;o++)if(u32(d,o)===0xffffffff&&u32(d,o+4)>0&&u32(d,o+4)<2000){radius=u32(d,o+4);break;}}
  // Objects: a name, then (before the next "Box Options") everything about it.
  const objs=[];
  for(let k=0;k<S.length;k++){const s=S[k];if(!OBJ_RE.test(s.s))continue;
    const type=s.s.replace(/ \d+$/,'');
    if(type==='Box'&&prevNonEmpty(k)==='Box Options')continue; // an object's border settings, not a box
    const bo=next(k,x=>x.s==='Box Options');if(bo<0)continue;
    objs.push({name:s.s,type,k,off:s.off,bo:S[bo].off,boK:bo});}
  // A barcode's human-readable text is stored inside the barcode, before the barcode's own end.
  for(const o of objs){const parent=objs.find(p=>p!==o&&p.off<o.off&&o.off<p.bo);if(parent)o.child=parent.name;}
  const out=[];
  for(const o of objs){if(o.child)continue;
    try{const r=readObject(d,S,o,next);if(r)out.push(r);}
    catch(e){warnings.push(`${o.name}: ${e.message}`);}}
  return {page,radius,objects:out,warnings};}

function readObject(d,S,o,next){
  const BO=o.bo,x=i32(d,BO-T.x),y=i32(d,BO-T.y),inRange=v=>v>-100000&&v<100000;
  if(o.type==='Text'||o.type==='Word Processor Text'){
    // The value is the string ending where the text block starts; fall back to the one after the mask.
    let vk=o.type==='Word Processor Text'?next(o.k,s=>s.s.startsWith('{\\rtf'),BO):S.findIndex(s=>s.end===BO-T.value&&s.off>o.off);
    if(vk<0){const m=next(o.k,s=>s.s===MASK,BO);if(m>=0)vk=m+2;}
    if(vk<0||vk>=S.length||S[vk].off>BO)throw new Error('its text couldn’t be read');
    let value=S[vk].s.replace(/\r\n?/g,'\n');
    const face=utf16(d,BO-T.face,32).replace(/\0[\s\S]*$/,'')||'Arial';
    let lf=i32(d,BO-T.height),weight=i32(d,BO-T.weight);
    const sane=lf!==0&&Math.abs(lf)<20000&&weight>=0&&weight<=1000&&/^[\w .&'()-]+$/.test(face)&&inRange(x)&&inRange(y);
    if(o.type==='Word Processor Text'){const r=value.startsWith('{\\rtf')?rtfToText(value):{text:value,bold:false,size:0};
      return {kind:'text',name:o.name,x,y,value:r.text,size:r.size||(sane?Math.abs(lf)/20:10),bold:r.bold,face:sane?face:'Arial',italic:false,underline:false,
        scale:1,fixed:false,align:'left',width:0,rich:true,exact:false};}
    if(!sane)throw new Error('its font and position couldn’t be read');
    const fixed=u32(d,BO-T.fixed)===1,al=u32(d,BO-T.align),width=i32(d,BO-T.width);
    const sc=u32(d,BO-T.scale);
    return {kind:'text',name:o.name,x,y,value,size:Math.abs(lf)/20,bold:weight>=600,italic:!!d[BO-T.italic],underline:!!d[BO-T.underline],face,
      scale:sc>=100&&sc<=5000?sc/1000:1,fixed:fixed&&width>0&&width<100000,align:['left','center','right','justify'][al]||'left',width,exact:true};}
  if(o.type==='Picture'){
    const tag=next(o.k,s=>/^(BMP|PNG|JPG|JPEG|GIF|TIF|TIFF|EMF|WMF)$/i.test(s.s),BO);
    if(tag<0)throw new Error('it has no picture inside');
    const blobK=next(tag,s=>!!s.blob,BO);if(blobK<0)throw new Error(`its ${S[tag].s} picture couldn’t be found`);
    // Shown size (height, then width) follows the format name and three empty strings.
    let p=S[tag].end;for(let n=0;n<3&&at3(S,d,p);n++)p+=4;
    const hgt=i32(d,p+20),wid=i32(d,p+24),nw=i32(d,S[tag].off-20),nh=i32(d,S[tag].off-16);
    const ok=v=>v>0&&v<100000;
    return {kind:'picture',name:o.name,x,y,w:ok(wid)?wid:nw,h:ok(hgt)?hgt:nh,nativeW:nw,nativeH:nh,blob:S[blobK].blob,format:S[tag].s.toUpperCase()};}
  if(o.type==='Barcode'){
    const m=next(o.k,s=>s.s===MASK,BO);const vk=m>=0?m+2:-1;
    const value=vk>0&&S[vk]?S[vk].s:'';
    // Where the barcode sits: after its value, eight FF bytes, two sizes, then x and y.
    let bx=null,by=null,bw=0,bh=0;
    if(vk>0){const lim=Math.min(BO,S[vk].end+200);for(let p=S[vk].end;p<lim-36;p++){if(u32(d,p)===0xffffffff&&u32(d,p+4)===0xffffffff){const q=p+8;
        const xx=i32(d,q+20),yy=i32(d,q+24);if(inRange(xx)&&inRange(yy)){bx=xx;by=yy;bw=u32(d,q);bh=u32(d,q+6);}break;}}}
    if(bx==null)throw new Error('its position couldn’t be read');
    return {kind:'barcode',name:o.name,x:bx,y:by,w:bw,h:bh,value,exact:false};}
  return {kind:'unsupported',name:o.name,type:o.type,x,y};
}
function at3(S,d,p){return d[p]===0xff&&d[p+1]===0xfe&&d[p+2]===0xff&&d[p+3]===0;}

// ------------------------------------------------------------------ printer settings
// The Windows printer settings (DEVMODE) saved with the label: orientation, paper size and resolution.
function readDevmode(d){const lim=Math.min(d.length-100,16384);const u16=i=>d[i]|d[i+1]<<8,s16=i=>(u16(i)<<16)>>16;
  for(let o=0;o<lim;o++){if(u16(o+64)!==0x0401&&u16(o+64)!==0x0400)continue;const size=u16(o+68);if(size<148||size>400)continue;
    let ok=true;for(let k=0;k<8;k+=2)if(d[o+k+1]!==0||d[o+k]<32){ok=false;break;}if(!ok)continue;
    const fields=u32(d,o+72);return {name:utf16(d,o,32).replace(/\0[\s\S]*$/,''),landscape:(fields&1)!==0&&s16(o+76)===2,
      paperH:(fields&4)?s16(o+80)/254:0,paperW:(fields&8)?s16(o+82)/254:0,dpi:(fields&0x400)&&s16(o+90)>0?s16(o+90):0};}
  return null;}

// ------------------------------------------------------------------ public
// Reads a .btw file. Returns the label size, objects and pictures in inches, plus BarTender's own preview.
async function read(bytes){
  const f=splitFile(bytes);
  const doc=await inflate(f.body);
  const r=parseDoc(doc);
  let w=r.page?r.page.w/1000:0,h=r.page?r.page.h/1000:0;
  const m=/([\d.]+)\s*(mm|cm|"|in)?\s*x\s*([\d.]+)\s*(mm|cm|"|in)?/i.exec(f.meta.size||'');
  if(m){const k=u=>u==='mm'?1/25.4:u==='cm'?1/2.54:1;const mw=+m[1]*k(m[2]||m[4]),mh=+m[3]*k(m[4]||m[2]);if(!w||Math.abs(mw-w)>0.02||Math.abs(mh-h)>0.02){if(!w){w=mw;h=mh;}}}
  if(!w||!h)throw new Error('The label size in this BarTender file couldn’t be read.');
  const objects=[],skipped=[],pictures={};
  for(const o of r.objects){
    if(o.kind==='unsupported'){r.warnings.push(`${o.name} (${o.type.toLowerCase()}) isn’t supported yet and was left out.`);continue;}
    const X=o.x/1000+ORIGIN,Y=o.y/1000+ORIGIN;
    let W=0,H=0;
    if(o.kind==='picture'){W=o.w/1000;H=o.h/1000;}
    else if(o.kind==='barcode'){W=Math.max(o.w/1000,0.3);H=Math.max(o.h/1000,0.3);}
    else{const lines=o.value.split('\n').length,em=o.size/72;H=em*1.15*lines;W=o.fixed?o.width/1000:Math.max(0.2,o.value.split('\n').reduce((a,l)=>Math.max(a,l.length),0)*em*0.55*o.scale);}
    const off=X>=w||Y>=h||X+W<=0||Y+H<=0;
    const item={...o,x:X,y:Y,w:W,h:H};
    if(o.kind==='picture'){try{
        if(o.blob.kind==='bmp'){const bm=decodeBMP(doc,o.blob.off);item.image={kind:'rgba',w:bm.w,h:bm.h,rgba:bm.rgba};}
        else item.image={kind:o.blob.kind,bytes:doc.slice(o.blob.off,o.blob.off+o.blob.len)};}
      catch(e){r.warnings.push(`${o.name}: the picture couldn’t be read (${e.message}).`);continue;}
      delete item.blob;}
    (off?skipped:objects).push(item);}
  return {title:f.meta.title,meta:f.meta,w,h,radius:r.radius/1000,objects,skipped,warnings:r.warnings,preview:f.preview,printer:readDevmode(doc)};
}

// Title, size (inches) and BarTender's preview picture, from the first part of a file.
function peek(bytes){const f=splitFile(bytes,true);const m=/([\d.]+)\s*(mm|cm|"|in)?\s*x\s*([\d.]+)\s*(mm|cm|"|in)?/i.exec(f.meta.size||'');
  const k=u=>u==='mm'?1/25.4:u==='cm'?1/2.54:1;return {title:f.meta.title,meta:f.meta,w:m?+m[1]*k(m[2]||m[4]):0,h:m?+m[3]*k(m[4]||m[2]):0,preview:f.preview};}
const api={read,peek,splitFile,inflate,parseDoc,decodeBMP,rtfToText,ORIGIN};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.MosaicBTW=api;
})(typeof window!=='undefined'?window:globalThis);
